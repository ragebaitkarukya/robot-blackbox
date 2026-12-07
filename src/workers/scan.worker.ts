/// <reference lib="webworker" />
// Runs the rules over every episode in a dataset, off the main thread. Used by the dataset scan,
// which is how you'd pick the clean episodes before training on them. Nothing leaves the browser.
import { analyze, retune } from "../lib/analyze"
import type { Thresholds } from "../lib/rules"
import { lerobotEpisode, readLeRobot } from "../lib/parse-lerobot"
import { readMcap } from "../lib/parse-mcap"
import { ROBOTS } from "../lib/robots"
import type { Recording, RuleId } from "../lib/types"

export type ScanRequest = {
    id: number
    url?: string
    file?: File
    info?: string
    tasks?: Record<number, string>
    name: string
    /** The thresholds tuned in the replay, if any. */
    th?: Thresholds
    on?: RuleId[]
}

export type ScanRow = {
    episode: number
    frames: number
    seconds: number
    task?: string
    incidents: { t: number; rule: RuleId; title: string; severity: "high" | "medium" | "low" }[]
}

export type ScanReply =
    | { type: "progress"; id: number; done: number; total: number; stage: "read" | "check" }
    | { type: "done"; id: number; robot: string; name: string; rows: ScanRow[] }
    | { type: "error"; id: number; message: string }

const post = (m: ScanReply) => (self as unknown as Worker).postMessage(m)
const urdfs = new Map<string, string>()

async function urdfFor(rec: Recording) {
    if (rec.urdf) return rec.urdf
    const spec = ROBOTS[rec.robot]
    if (!spec) throw new Error("No robot model for this recording.")
    if (!urdfs.has(spec.id)) urdfs.set(spec.id, await (await fetch(spec.urdf)).text())
    return urdfs.get(spec.id)!
}

function row(rec: Recording, urdf: string, episode: number, m: ScanRequest): ScanRow {
    const a = analyze(rec, urdf)
    if (m.th) a.incidents = retune(a, m.th, new Set(m.on))
    return {
        episode,
        frames: rec.t.length,
        seconds: rec.t[rec.t.length - 1] ?? 0,
        task: rec.task,
        incidents: a.incidents.map((i) => ({ t: i.t, rule: i.rule, title: i.title, severity: i.severity })),
    }
}

self.onmessage = async (e: MessageEvent<ScanRequest>) => {
    const m = e.data
    try {
        post({ type: "progress", id: m.id, done: 0, total: 1, stage: "read" })
        const bytes = m.file ? new Uint8Array(await m.file.arrayBuffer()) : new Uint8Array(await (await fetch(m.url!)).arrayBuffer())
        const name = m.name
        if (/\.mcap$/i.test(name)) {
            const rec = readMcap(bytes, name)
            const r = row(rec, await urdfFor(rec), 0, m)
            post({ type: "done", id: m.id, robot: rec.robot, name, rows: [r] })
            return
        }
        const info = m.info ? await (await fetch(m.info)).json() : undefined
        const file = await readLeRobot(bytes.buffer as ArrayBuffer, name.replace(/\.parquet$/i, ""), info, m.tasks)
        const first = lerobotEpisode(file)
        const urdf = await urdfFor(first)
        const eps = first.episodes ?? [{ index: 0, frames: first.t.length }]
        const rows: ScanRow[] = []
        for (let i = 0; i < eps.length; i++) {
            const rec = i === 0 ? first : lerobotEpisode(file, eps[i].index)
            rows.push(row(rec, urdf, eps[i].index, m))
            post({ type: "progress", id: m.id, done: i + 1, total: eps.length, stage: "check" })
        }
        post({ type: "done", id: m.id, robot: first.robot, name, rows })
    } catch (err) {
        post({ type: "error", id: m.id, message: err instanceof Error ? err.message : String(err) })
    }
}
