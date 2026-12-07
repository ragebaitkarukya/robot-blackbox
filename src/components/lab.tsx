"use client"
// Motion lab: plan an SO-101 motion pose by pose, and the rules check it while you drag.
// Same rules as the replay, so you can try a fix here before you try it on the arm.
import dynamic from "next/dynamic"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"
import AppBar from "./app-bar"
import { analyze } from "@/lib/analyze"
import { parseUrdf, movable } from "@/lib/kin"
import { ROBOTS, jointLabel } from "@/lib/robots"
import { RULES } from "@/lib/rules"
import { give } from "@/lib/handoff"
import { LAB_JOINTS, PRESETS, keyTimes, plan, type Key, type LabSetup } from "@/lib/sim/plan"
import { toMcap } from "@/lib/sim/export"
import type { Shot } from "./scene"
import type { Incident } from "@/lib/types"

const Stage = dynamic(() => import("./scene"), { ssr: false })
const deg = (r: number) => Math.round((r * 180) / Math.PI)
const SHOT: Shot = { focus: [0.08, 0, 0.1], close: false, n: 1, distance: 1.3, azimuth: 0.7, elevation: 0.42 }

export default function Lab() {
    const router = useRouter()
    const [urdf, setUrdf] = useState<string | null>(null)
    const [preset, setPreset] = useState(PRESETS[0].id)
    const [setup, setSetup] = useState<LabSetup>(() => structuredClone(PRESETS[0].setup))
    const [sel, setSel] = useState(1)
    const [playing, setPlaying] = useState(true)
    const [picked, setPicked] = useState<string | null>(null)
    const time = useRef(0)

    useEffect(() => {
        fetch(ROBOTS.so101.urdf)
            .then((r) => r.text())
            .then(setUrdf)
    }, [])

    const limits = useMemo(() => {
        if (!urdf) return null
        const m: Record<string, [number, number]> = {}
        for (const j of movable(parseUrdf(urdf))) m[j.name] = [j.lower, j.upper]
        return m
    }, [urdf])
    const rec = useMemo(() => plan(setup), [setup])
    const analysis = useMemo(() => (urdf ? analyze(rec, urdf) : null), [rec, urdf])
    const times = useMemo(() => keyTimes(setup.keys), [setup.keys])
    const end = rec.t[rec.t.length - 1]

    // The clock: loops the motion while playing.
    useEffect(() => {
        if (!playing) return
        let last = performance.now()
        let raf = 0
        const loop = (now: number) => {
            time.current += Math.min(0.1, (now - last) / 1000)
            last = now
            if (time.current > end + 0.6) time.current = 0
            raf = requestAnimationFrame(loop)
        }
        raf = requestAnimationFrame(loop)
        return () => cancelAnimationFrame(raf)
    }, [playing, end])

    const seek = (t: number) => {
        time.current = Math.max(0, Math.min(end, t))
        setPlaying(false)
    }

    function load(id: string) {
        const p = PRESETS.find((x) => x.id === id)!
        setPreset(id)
        setSetup(structuredClone(p.setup))
        setSel(1)
        setPicked(null)
        time.current = 0
        setPlaying(true)
    }

    function editKey(i: number, patch: Partial<Key>) {
        setSetup((s) => ({ ...s, keys: s.keys.map((k, j) => (j === i ? { ...k, ...patch } : k)) }))
        setPreset("")
        setPlaying(false)
        // Show the pose being edited.
        time.current = keyTimes(setup.keys.map((k, j) => (j === i ? { ...k, ...patch } : k)))[i]
    }

    function addKey() {
        setSetup((s) => {
            const at = Math.min(sel, s.keys.length - 1)
            const id = Math.max(...s.keys.map((k) => k.id)) + 1
            const copy: Key = { id, move: 1, q: [...s.keys[at].q] }
            const keys = [...s.keys.slice(0, at + 1), copy, ...s.keys.slice(at + 1)]
            return { ...s, keys }
        })
        setSel((x) => x + 1)
        setPreset("")
    }

    function removeKey() {
        if (setup.keys.length <= 2) return
        setSetup((s) => ({ ...s, keys: s.keys.filter((_, j) => j !== sel) }))
        setSel((x) => Math.max(0, Math.min(x, setup.keys.length - 2)))
        setPreset("")
    }

    async function download() {
        const bytes = await toMcap(rec)
        const a = document.createElement("a")
        a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/octet-stream" }))
        a.download = "motion-lab.mcap"
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    }

    async function openInReplay() {
        const bytes = await toMcap(rec)
        give({ file: new File([bytes as BlobPart], "motion-lab.mcap") })
        router.push("/replay?from=handoff")
    }

    const pickIncident = (i: Incident) => {
        setPicked(i.id)
        seek(Math.max(0, i.t0 - 0.3))
        setPlaying(true)
    }

    const key = setup.keys[sel]
    const incidents = analysis?.incidents ?? []

    return (
        <div className="flex min-h-svh flex-col lg:h-svh lg:overflow-hidden">
            <AppBar>
                <button onClick={download} className="press h-8 rounded-lg border border-[var(--line-2)] px-3 text-[12.5px] max-sm:hidden">
                    Download .mcap
                </button>
                <button onClick={openInReplay} className="press h-8 rounded-lg bg-ink px-3 text-[12.5px] text-raised">
                    Open in replay
                </button>
            </AppBar>

            <div className="grid flex-1 lg:min-h-0 lg:grid-cols-[320px_1fr_300px]">
                {/* The plan */}
                <aside className="scroll-thin order-2 border-[var(--line)] p-4 lg:order-1 lg:overflow-y-auto lg:border-r">
                    <p className="font-mono text-[12px] text-muted">Start from</p>
                    <div className="mt-2 grid grid-cols-2 gap-1.5">
                        {PRESETS.map((p) => (
                            <button
                                key={p.id}
                                onClick={() => load(p.id)}
                                className={`press rounded-lg border px-2.5 py-2 text-left text-[12.5px] ${preset === p.id ? "border-ink bg-raised" : "border-[var(--line)] row-hover"}`}
                            >
                                {p.name}
                            </button>
                        ))}
                    </div>
                    <p className="mt-2 min-h-[2.6em] text-[12.5px] leading-snug text-ink-2">{PRESETS.find((p) => p.id === preset)?.note ?? "Your own motion. Every change is checked as you make it."}</p>

                    <div className="mt-5 flex items-center justify-between">
                        <p className="font-mono text-[12px] text-muted">Poses</p>
                        <div className="flex gap-1">
                            <button onClick={addKey} className="press rounded-md border border-[var(--line)] px-2 py-1 text-[12px]" aria-label="Add a pose after the selected one">
                                + Add
                            </button>
                            <button onClick={removeKey} disabled={setup.keys.length <= 2} className="press rounded-md border border-[var(--line)] px-2 py-1 text-[12px] disabled:opacity-40" aria-label="Delete the selected pose">
                                Delete
                            </button>
                        </div>
                    </div>
                    <ol className="mt-2 flex flex-wrap gap-1">
                        {setup.keys.map((k, i) => (
                            <li key={k.id}>
                                <button
                                    onClick={() => {
                                        setSel(i)
                                        seek(times[i])
                                    }}
                                    className={`press num h-8 min-w-8 rounded-md px-2 font-mono text-[12px] ${i === sel ? "bg-ink text-raised" : "border border-[var(--line)] text-ink-2 row-hover"}`}
                                    aria-label={`Pose ${i + 1} at ${times[i].toFixed(1)} seconds`}
                                    aria-pressed={i === sel}
                                >
                                    {i + 1}
                                </button>
                            </li>
                        ))}
                    </ol>

                    {key && limits && (
                        <div className="mt-4 rounded-xl border border-[var(--line)] bg-raised p-3.5">
                            <div className="flex items-baseline justify-between">
                                <p className="text-[13px] font-medium">Pose {sel + 1}</p>
                                <p className="num font-mono text-[11.5px] text-muted">at {times[sel].toFixed(2)} s</p>
                            </div>
                            {sel > 0 && (
                                <Slider label="Move takes" value={key.move} min={0.15} max={4} step={0.05} show={(v) => `${v.toFixed(2)} s`} onChange={(v) => editKey(sel, { move: v })} />
                            )}
                            {LAB_JOINTS.map((j, n) => {
                                const [lo, hi] = limits[j] ?? [-Math.PI, Math.PI]
                                const near = Math.min(key.q[n] - lo, hi - key.q[n]) < 0.04 && j !== "gripper"
                                return (
                                    <Slider
                                        key={j}
                                        label={jointLabel(j)}
                                        value={key.q[n]}
                                        min={lo}
                                        max={hi}
                                        step={0.005}
                                        warn={near}
                                        show={(v) => `${deg(v)}°`}
                                        onChange={(v) => editKey(sel, { q: key.q.map((x, m) => (m === n ? v : x)) })}
                                    />
                                )
                            })}
                        </div>
                    )}
                </aside>

                {/* The arm */}
                <div className="relative order-1 h-[52svh] min-h-[320px] lg:order-2 lg:h-auto">
                    <Stage
                        className="!absolute inset-0"
                        analysis={analysis}
                        getTime={() => time.current}
                        getShot={() => SHOT}
                        selected={picked}
                        onPickIncident={pickIncident}
                        trail="all"
                        interactive
                    />
                    <div className="absolute inset-x-3 bottom-3">
                        <Scrubber time={time} end={end} times={times} incidents={incidents} playing={playing} setPlaying={setPlaying} seek={seek} />
                    </div>
                </div>

                {/* What the rules say, and the scene */}
                <aside className="scroll-thin order-3 border-[var(--line)] p-4 lg:overflow-y-auto lg:border-l">
                    <div className="flex items-baseline justify-between">
                        <p className="text-[13px] font-medium">Checks</p>
                        <p className="num font-mono text-[11.5px] text-muted">
                            {rec.t.length} frames · {end.toFixed(1)} s
                        </p>
                    </div>
                    {incidents.length === 0 ? (
                        <div className="mt-3 rounded-xl border border-[var(--line)] bg-raised p-3.5">
                            <p className="text-[13px]">All six rules pass.</p>
                            <p className="mt-1 text-[12.5px] leading-snug text-ink-2">Try shortening a move, or turn on the fixture and drag it into the path.</p>
                        </div>
                    ) : (
                        <ul className="mt-3 space-y-1.5">
                            {incidents.map((i) => (
                                <li key={i.id}>
                                    <button
                                        onClick={() => pickIncident(i)}
                                        className={`press-row w-full rounded-xl border p-3 text-left ${picked === i.id ? "border-ink bg-raised" : "border-[var(--line)] bg-raised/60 row-hover"}`}
                                    >
                                        <span className="flex items-center justify-between gap-2">
                                            <span className="flex items-center gap-2 text-[13px]">
                                                <span className={`size-[7px] rounded-full ${i.severity === "high" ? "bg-accent" : i.severity === "medium" ? "bg-ink" : "bg-muted"}`} />
                                                {i.title}
                                            </span>
                                            <span className="num shrink-0 whitespace-nowrap font-mono text-[11.5px] text-muted">{i.t.toFixed(2)} s</span>
                                        </span>
                                        <span className="mt-1 block text-[12px] leading-snug text-ink-2">{RULES[i.rule].name}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}

                    <p className="mt-6 font-mono text-[12px] text-muted">Scene</p>
                    <div className="mt-2 rounded-xl border border-[var(--line)] bg-raised p-3.5">
                        <Toggle
                            label="Fixture post"
                            on={setup.fixture.on}
                            set={(on) => {
                                setSetup((s) => ({ ...s, fixture: { ...s.fixture, on } }))
                                setPreset("")
                            }}
                        />
                        {setup.fixture.on && (
                            <>
                                <Slider label="Across" value={setup.fixture.x} min={-0.2} max={0.4} step={0.005} show={(v) => `${Math.round(v * 100)} cm`} onChange={(x) => setSetup((s) => ({ ...s, fixture: { ...s.fixture, x } }))} />
                                <Slider label="Along" value={setup.fixture.y} min={-0.35} max={0.35} step={0.005} show={(v) => `${Math.round(v * 100)} cm`} onChange={(y) => setSetup((s) => ({ ...s, fixture: { ...s.fixture, y } }))} />
                                <Slider label="Height" value={setup.fixture.h} min={0.03} max={0.3} step={0.005} show={(v) => `${Math.round(v * 100)} cm`} onChange={(h) => setSetup((s) => ({ ...s, fixture: { ...s.fixture, h } }))} />
                            </>
                        )}
                        <div className="mt-3 border-t border-[var(--line)] pt-3">
                            <Toggle
                                label="E-stop"
                                on={setup.estop !== null}
                                set={(on) => {
                                    setSetup((s) => ({ ...s, estop: on ? Math.min(end * 0.5, 2) : null }))
                                    setPreset("")
                                }}
                            />
                            {setup.estop !== null && (
                                <Slider label="Cut power at" value={setup.estop} min={0} max={Math.max(0.5, times[times.length - 1])} step={0.05} show={(v) => `${v.toFixed(2)} s`} onChange={(v) => setSetup((s) => ({ ...s, estop: v }))} />
                            )}
                        </div>
                    </div>

                    <p className="mt-6 text-[12px] leading-snug text-muted">
                        The plan is joint positions at 50 Hz, joined by minimum-jerk moves. A real arm lags a little behind its plan, so a pass here doesn't promise a clean run on the hardware.
                    </p>
                </aside>
            </div>
        </div>
    )
}

function Slider({
    label,
    value,
    min,
    max,
    step,
    show,
    onChange,
    warn,
}: {
    label: string
    value: number
    min: number
    max: number
    step: number
    show: (v: number) => string
    onChange: (v: number) => void
    warn?: boolean
}) {
    return (
        <label className="mt-3 block">
            <span className="flex justify-between text-[12.5px]">
                <span className="text-ink-2">{label[0].toUpperCase() + label.slice(1)}</span>
                <span className={`num font-mono text-[11.5px] ${warn ? "text-accent-deep" : "text-muted"}`}>
                    {warn ? "at stop · " : ""}
                    {show(value)}
                </span>
            </span>
            <input type="range" className="tune mt-1 w-full" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
        </label>
    )
}

function Toggle({ label, on, set }: { label: string; on: boolean; set: (on: boolean) => void }) {
    return (
        <button role="switch" aria-checked={on} onClick={() => set(!on)} className="flex w-full items-center justify-between text-[13px]">
            {label}
            <span className={`relative h-[18px] w-[30px] rounded-full transition-colors duration-150 ${on ? "bg-accent" : "bg-ink/15"}`}>
                <span className={`absolute left-0 top-[2px] size-[14px] rounded-full bg-raised shadow-sm transition-transform duration-150 ease-[var(--ease-out)] ${on ? "translate-x-[14px]" : "translate-x-[2px]"}`} />
            </span>
        </button>
    )
}

function Scrubber({
    time,
    end,
    times,
    incidents,
    playing,
    setPlaying,
    seek,
}: {
    time: React.RefObject<number>
    end: number
    times: number[]
    incidents: Incident[]
    playing: boolean
    setPlaying: (p: boolean) => void
    seek: (t: number) => void
}) {
    const head = useRef<HTMLDivElement>(null)
    const clock = useRef<HTMLSpanElement>(null)
    const bar = useRef<HTMLDivElement>(null)

    useEffect(() => {
        let raf = 0
        const loop = () => {
            const t = Math.min(time.current ?? 0, end)
            if (head.current) head.current.style.transform = `translateX(${(t / end) * (bar.current?.clientWidth ?? 0)}px)`
            if (clock.current) clock.current.textContent = `${t.toFixed(2)} s`
            raf = requestAnimationFrame(loop)
        }
        raf = requestAnimationFrame(loop)
        return () => cancelAnimationFrame(raf)
    }, [time, end])

    const scrub = (e: React.PointerEvent) => {
        const r = bar.current!.getBoundingClientRect()
        seek(((e.clientX - r.left) / r.width) * end)
    }

    return (
        <div className="panel flex items-center gap-3 rounded-2xl px-3 py-2.5">
            <button onClick={() => setPlaying(!playing)} className="press grid size-9 shrink-0 place-items-center rounded-full bg-ink text-raised" aria-label={playing ? "Pause" : "Play"}>
                {playing ? (
                    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                        <rect x="2" y="1.5" width="2.6" height="9" rx="0.6" fill="currentColor" />
                        <rect x="7.4" y="1.5" width="2.6" height="9" rx="0.6" fill="currentColor" />
                    </svg>
                ) : (
                    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                        <path d="M3 1.8v8.4c0 .5.5.8.9.5l6.4-4.2a.6.6 0 0 0 0-1L3.9 1.3c-.4-.3-.9 0-.9.5Z" fill="currentColor" />
                    </svg>
                )}
            </button>
            <span ref={clock} className="num w-[52px] shrink-0 font-mono text-[12px] text-ink-2" />
            <div
                ref={bar}
                className="relative h-8 flex-1 cursor-pointer touch-none"
                onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId)
                    scrub(e)
                }}
                onPointerMove={(e) => e.buttons && scrub(e)}
                role="slider"
                aria-label="Time"
                aria-valuemin={0}
                aria-valuemax={end}
                tabIndex={0}
                onKeyDown={(e) => {
                    if (e.key === "ArrowRight") seek((time.current ?? 0) + 0.1)
                    if (e.key === "ArrowLeft") seek((time.current ?? 0) - 0.1)
                }}
            >
                <div className="ticks absolute inset-x-0 top-1/2 h-3 -translate-y-1/2" />
                {times.map((t, i) => (
                    <span key={i} className="absolute top-1/2 h-4 w-px -translate-y-1/2 bg-ink/50" style={{ left: `${(t / end) * 100}%` }} />
                ))}
                {incidents.map((i) => (
                    <span
                        key={i.id}
                        className={`absolute top-[3px] size-[7px] -translate-x-1/2 rounded-full ${i.severity === "high" ? "bg-accent" : "bg-ink"}`}
                        style={{ left: `${(i.t / end) * 100}%` }}
                    />
                ))}
                <div ref={head} className="pointer-events-none absolute inset-y-0 left-0 w-px bg-accent" />
            </div>
        </div>
    )
}
