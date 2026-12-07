"use client"
// One store for the replay: what's loaded, where the playhead is, and what the camera is looking at.
import { create } from "zustand"
import type { LoadReply, LoadRequest } from "../workers/load.worker"
import { ROBOTS } from "./robots"
import { retune } from "./analyze"
import { THRESHOLDS, RULES, type Thresholds } from "./rules"
import type { Sample } from "./samples"
import type { Analysis, Incident, RuleId, Vec3 } from "./types"

type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never
type Load = { step: "fetch" | "parse" | "analyze"; frac: number; label: string }

type State = {
    status: "idle" | "loading" | "ready" | "error"
    load: Load | null
    error: string | null
    analysis: Analysis | null
    sampleId: string | null
    time: number
    playing: boolean
    speed: number
    /** Set while an incident is being replayed in slow motion. */
    replay: { id: string; until: number; resume: number } | null
    selected: string | null
    hoverJoint: string | null
    /** Bumped whenever the camera should fly somewhere new. */
    shot: { focus: Vec3; close: boolean; n: number }
    follow: boolean
    /** The thresholds in use, and which rules are switched on. Tuning re-runs the rules in place. */
    th: Thresholds
    on: RuleId[]
}

type Actions = {
    open: (s: Sample, episode?: number) => void
    openFile: (file: File, urdf?: File) => void
    episode: (n: number) => void
    seek: (t: number) => void
    play: (on?: boolean) => void
    setSpeed: (s: number) => void
    tick: (dt: number) => void
    select: (inc: Incident | null) => void
    hover: (j: string | null) => void
    frame: () => void
    setFollow: (on: boolean) => void
    tune: (patch: Partial<Thresholds>, on?: RuleId[]) => void
    resetRules: () => void
}

const ALL_RULES = Object.keys(RULES) as RuleId[]

function rerun(a: Analysis, th: Thresholds, on: RuleId[]) {
    return { ...a, incidents: retune(a, th, new Set(on)) }
}

let worker: Worker | null = null
let seq = 0

function send(req: DistributiveOmit<LoadRequest, "id">, set: (p: Partial<State>) => void, get: () => State & Actions) {
    if (!worker) worker = new Worker(new URL("../workers/load.worker.ts", import.meta.url))
    const id = ++seq
    set({ status: "loading", error: null, load: { step: "fetch", frac: 0, label: "Opening the recording" } })
    worker.onmessage = (e: MessageEvent<LoadReply>) => {
        const m = e.data
        if (m.id !== seq) return
        if (m.type === "progress") {
            const frac = m.step === "fetch" ? (m.total ? (m.done ?? 0) / m.total : 0.3) * 0.7 : m.step === "parse" ? 0.75 : 0.9
            const label = m.step === "fetch" ? "Reading the recording" : m.step === "parse" ? "Decoding joint states" : "Checking every frame"
            set({ load: { step: m.step, frac, label } })
        } else if (m.type === "error") {
            set({ status: "error", error: m.message, load: null })
        } else {
            const s = get()
            const custom = s.on.length !== ALL_RULES.length || (Object.keys(THRESHOLDS) as (keyof Thresholds)[]).some((k) => s.th[k] !== THRESHOLDS[k])
            const a = custom ? rerun(m.analysis, s.th, s.on) : m.analysis
            set({
                status: "ready",
                analysis: a,
                load: { step: "analyze", frac: 1, label: "Ready" },
                time: 0,
                playing: false,
                replay: null,
                selected: null,
                shot: { focus: home(a), close: false, n: get().shot.n + 1 },
            })
        }
    }
    worker.postMessage({ ...req, id } as LoadRequest)
}

export const useBox = create<State & Actions>((set, get) => ({
    status: "idle",
    load: null,
    error: null,
    analysis: null,
    sampleId: null,
    time: 0,
    playing: false,
    speed: 1,
    replay: null,
    selected: null,
    hoverJoint: null,
    shot: { focus: [0, 0, 0.2], close: false, n: 0 },
    follow: false,
    th: { ...THRESHOLDS },
    on: ALL_RULES,

    open(s, episode) {
        set({ sampleId: s.id })
        send({ type: "url", kind: s.kind, url: s.url, info: s.info, tasks: s.tasks, episode: episode ?? s.episode, name: s.file }, set, get)
    },
    openFile(file, urdf) {
        set({ sampleId: null })
        send({ type: "file", file, urdf }, set, get)
    },
    episode(n) {
        send({ type: "episode", episode: n }, set, get)
    },
    seek(t) {
        const a = get().analysis
        if (!a) return
        const end = a.rec.t[a.rec.t.length - 1]
        set({ time: Math.max(0, Math.min(end, t)), replay: null })
    },
    play(on) {
        const a = get().analysis
        if (!a) return
        const next = on ?? !get().playing
        const end = a.rec.t[a.rec.t.length - 1]
        set({ playing: next, replay: null, ...(next && get().time >= end - 1e-3 ? { time: 0 } : {}) })
    },
    setSpeed(s) {
        set({ speed: s, replay: null })
    },
    tick(dt) {
        const s = get()
        if (!s.playing || !s.analysis) return
        const end = s.analysis.rec.t[s.analysis.rec.t.length - 1]
        const rate = s.replay ? 0.25 : s.speed
        const t = s.time + dt * rate
        if (s.replay && t >= s.replay.until) {
            set({ time: s.replay.until, playing: false, replay: null, speed: s.replay.resume })
            return
        }
        if (t >= end) set({ time: end, playing: false })
        else set({ time: t })
    },
    select(inc) {
        if (!inc) {
            set({ selected: null, replay: null })
            return
        }
        // Rewind a little, then play the moment at quarter speed and stop just after it.
        const start = Math.max(0, inc.t0 - 0.8)
        set({
            selected: inc.id,
            time: start,
            playing: true,
            follow: false,
            replay: { id: inc.id, until: Math.max(inc.t1, inc.t) + 0.5, resume: get().speed },
            shot: { focus: inc.focus, close: true, n: get().shot.n + 1 },
        })
    },
    hover(j) {
        set({ hoverJoint: j })
    },
    frame() {
        const a = get().analysis
        if (!a) return
        set({ selected: null, replay: null, shot: { focus: home(a), close: false, n: get().shot.n + 1 } })
    },
    setFollow(on) {
        set({ follow: on })
    },
    tune(patch, on) {
        const s = get()
        const th = { ...s.th, ...patch }
        const rules = on ?? s.on
        const a = s.analysis ? rerun(s.analysis, th, rules) : null
        set({ th, on: rules, analysis: a, ...(a && s.selected && !a.incidents.some((i) => i.id === s.selected) ? { selected: null, replay: null } : {}) })
    },
    resetRules() {
        get().tune({ ...THRESHOLDS }, ALL_RULES)
    },
}))

/** The wide shot: the robot's usual centre, or the middle of where its grippers went. */
export function home(a: Analysis): Vec3 {
    const spec = ROBOTS[a.rec.robot]
    if (spec) return spec.view.target
    let x = 0, y = 0, z = 0, n = 0
    for (const e of a.ee)
        for (let i = 0; i < e.pos.length; i += 3) {
            x += e.pos[i]
            y += e.pos[i + 1]
            z += e.pos[i + 2]
            n++
        }
    return n ? [x / n, y / n, z / n] : [0, 0, 0.2]
}

/** Index of the frame at or just before time t. */
export function frameAt(t: Float64Array, time: number) {
    let lo = 0
    let hi = t.length - 1
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (t[mid] <= time) lo = mid
        else hi = mid - 1
    }
    return lo
}
