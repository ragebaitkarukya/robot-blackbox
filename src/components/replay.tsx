"use client"
// The instrument: the 3D replay in the middle, incidents on the left, the selected moment explained
// on the right, and the timeline along the bottom.
import dynamic from "next/dynamic"
import Link from "next/link"
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useBox, frameAt } from "@/lib/store"
import { SAMPLES } from "@/lib/samples"
import { RULES, THRESHOLDS, pointSpeed, type Thresholds } from "@/lib/rules"
import { ROBOTS, jointLabel } from "@/lib/robots"
import { clock, report } from "@/lib/format"
import { take } from "@/lib/handoff"
import type { Incident, RuleId } from "@/lib/types"
import { Logo, Mark } from "./logo"
import { ToolNav } from "./app-bar"

const Stage = dynamic(() => import("./scene"), { ssr: false })
const SPEEDS = [0.25, 0.5, 1, 2]

export default function Replay() {
    const status = useBox((s) => s.status)
    const analysis = useBox((s) => s.analysis)
    const selected = useBox((s) => s.selected)
    const hoverJoint = useBox((s) => s.hoverJoint)
    const [drag, setDrag] = useState(false)
    const pending = useRef<{ at?: number } | null>(null)
    const wantEp = useRef<number | null>(null)

    // Open whatever the link asks for, or the staged sample.
    useEffect(() => {
        const p = new URLSearchParams(window.location.search)
        if (p.get("from") === "handoff") {
            const h = take()
            if (h) {
                useBox.getState().openFile(h.file)
                if (h.episode !== undefined) wantEp.current = h.episode
                return
            }
            // Dev mode mounts twice; the first mount already took the file.
            if (useBox.getState().status === "loading") return
        }
        const s = SAMPLES.find((x) => x.id === p.get("sample")) ?? SAMPLES[0]
        const ep = p.get("ep")
        const at = p.get("at")
        pending.current = at !== null ? { at: Number(at) } : null
        useBox.getState().open(s, ep !== null ? Number(ep) : undefined)
    }, [])

    // A file handed over from the scan opens on its first episode; then switch to the one asked for.
    useEffect(() => {
        if (status !== "ready" || wantEp.current === null) return
        const ep = wantEp.current
        wantEp.current = null
        if (useBox.getState().analysis?.rec.episode !== ep) useBox.getState().episode(ep)
    }, [status])

    // A shared link can point at one incident: fly there once the recording is in.
    useEffect(() => {
        if (status !== "ready" || !analysis || !pending.current) return
        const i = analysis.incidents[pending.current.at ?? -1]
        pending.current = null
        if (i) setTimeout(() => useBox.getState().select(i), 600)
    }, [status, analysis])

    // The clock.
    useEffect(() => {
        let last = performance.now()
        let raf = 0
        const loop = (now: number) => {
            useBox.getState().tick(Math.min(0.1, (now - last) / 1000))
            last = now
            raf = requestAnimationFrame(loop)
        }
        raf = requestAnimationFrame(loop)
        return () => cancelAnimationFrame(raf)
    }, [])

    // Keys: space plays, arrows step, J and K jump between incidents.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
            const s = useBox.getState()
            const a = s.analysis
            if (!a) return
            const dt = 1 / a.rec.hz
            if (e.key === " ") {
                e.preventDefault()
                s.play()
            } else if (e.key === "ArrowRight") s.seek(s.time + (e.shiftKey ? 1 : dt))
            else if (e.key === "ArrowLeft") s.seek(s.time - (e.shiftKey ? 1 : dt))
            else if (e.key === "j" || e.key === "k") {
                const list = a.incidents
                if (!list.length) return
                const cur = list.findIndex((i) => i.id === s.selected)
                const next = e.key === "j" ? (cur + 1) % list.length : (cur - 1 + list.length) % list.length
                s.select(list[cur < 0 && e.key === "k" ? list.length - 1 : next])
            } else if (e.key === "f") s.frame()
            else if (e.key === "Escape") s.select(null)
        }
        window.addEventListener("keydown", onKey)
        return () => window.removeEventListener("keydown", onKey)
    }, [])

    // Drop a file anywhere.
    useEffect(() => {
        let depth = 0
        const enter = (e: DragEvent) => {
            if (!e.dataTransfer?.types.includes("Files")) return
            depth++
            setDrag(true)
        }
        const leave = () => {
            depth = Math.max(0, depth - 1)
            if (!depth) setDrag(false)
        }
        const over = (e: DragEvent) => e.preventDefault()
        const drop = (e: DragEvent) => {
            e.preventDefault()
            depth = 0
            setDrag(false)
            openFiles(Array.from(e.dataTransfer?.files ?? []))
        }
        window.addEventListener("dragenter", enter)
        window.addEventListener("dragleave", leave)
        window.addEventListener("dragover", over)
        window.addEventListener("drop", drop)
        return () => {
            window.removeEventListener("dragenter", enter)
            window.removeEventListener("dragleave", leave)
            window.removeEventListener("dragover", over)
            window.removeEventListener("drop", drop)
        }
    }, [])

    const getTime = useCallback(() => useBox.getState().time, [])
    const getShot = useCallback(() => useBox.getState().shot, [])
    const follow = useCallback(() => useBox.getState().follow, [])
    const sel = analysis?.incidents.find((i) => i.id === selected) ?? null

    return (
        <main className="fixed inset-0 overflow-hidden bg-bg text-ink">
            <div className="absolute inset-0 lg:bottom-[80px] max-lg:bottom-[48svh]">
                <Stage
                    className="!absolute inset-0"
                    analysis={analysis}
                    getTime={getTime}
                    getShot={getShot}
                    follow={follow}
                    selected={selected}
                    hoverJoint={hoverJoint}
                    onHoverJoint={useBox.getState().hover}
                    onPickIncident={useBox.getState().select}
                    interactive
                />
            </div>

            <TopBar />
            <div className="pointer-events-none absolute inset-x-0 top-[64px] bottom-[112px] hidden gap-3 px-3 lg:flex lg:justify-between">
                <aside className="pointer-events-auto flex w-[284px] flex-col gap-3">
                    <Incidents />
                </aside>
                <aside className="pointer-events-auto flex w-[284px] flex-col gap-3">{sel ? <Card inc={sel} key={sel.id} /> : <Side />}</aside>
            </div>

            {/* Phone: the scene on top, everything else in a sheet below it. */}
            <div className="absolute inset-x-0 bottom-0 flex h-[48svh] flex-col border-t border-[var(--line)] bg-bg lg:hidden">
                <Timeline compact />
                <div className="scroll-thin flex-1 overflow-y-auto px-3 pb-[max(12px,env(safe-area-inset-bottom))]" data-lenis-prevent>
                    {analysis && (
                        <div className="border-b border-[var(--line)] py-3 sm:hidden">
                            <p className="text-[14px] font-medium leading-snug tracking-[-0.01em]">{analysis.rec.task ?? analysis.rec.title}</p>
                            <p className="mt-0.5 truncate font-mono text-[11px] text-muted">{analysis.rec.source}</p>
                        </div>
                    )}
                    {sel ? <Card inc={sel} key={sel.id} flat /> : null}
                    <Incidents flat />
                </div>
            </div>

            <div className="absolute inset-x-3 bottom-3 hidden lg:block">
                <Timeline />
            </div>

            {status === "loading" && <Veil />}
            {status === "error" && <ErrorNote />}
            {drag && (
                <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-bg/80">
                    <div className="rounded-2xl border border-dashed border-ink/40 px-10 py-9 text-center">
                        <p className="text-[22px] font-medium tracking-[-0.02em]">Drop to replay</p>
                        <p className="mt-2 max-w-[34ch] text-[14px] text-ink-2">An .mcap file or a LeRobot .parquet file, plus a .urdf if the robot is new to us. It's read in your browser and never uploaded.</p>
                    </div>
                </div>
            )}
        </main>
    )
}

function openFiles(files: File[]) {
    const data = files.find((f) => /\.(mcap|parquet)$/i.test(f.name))
    const urdf = files.find((f) => /\.urdf$/i.test(f.name))
    if (!data) {
        useBox.setState({ status: "error", error: "That isn't a file we can read. Try an .mcap (ROS 2 or Foxglove) or a LeRobot .parquet file." })
        return
    }
    useBox.getState().openFile(data, urdf)
}

function TopBar() {
    const a = useBox((s) => s.analysis)
    const sampleId = useBox((s) => s.sampleId)
    const input = useRef<HTMLInputElement>(null)
    const rec = a?.rec
    return (
        <header className="absolute inset-x-0 top-0 z-20 flex h-[60px] items-center gap-3 border-b border-[var(--line)] bg-bg/80 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-xl sm:px-4">
            <Link href="/" className="press shrink-0 rounded-md py-1 pr-1" aria-label="Black Box, home">
                <span className="max-sm:hidden">
                    <Logo />
                </span>
                <span className="sm:hidden">
                    <Mark size={24} />
                </span>
            </Link>
            <ToolNav className="max-xl:hidden" />
            <div className="mx-1 h-5 w-px bg-ink/10 max-sm:hidden" />
            <div className="min-w-0 flex-1 max-sm:invisible">
                <p className="truncate text-[14px] font-medium tracking-[-0.01em]">{rec ? (rec.task ?? rec.title) : "Loading"}</p>
                <p className="truncate font-mono text-[11px] text-muted">{rec?.source ?? " "}</p>
            </div>
            {rec?.episodes && rec.episodes.length > 1 && (
                <label className="panel press flex h-9 items-center gap-2 rounded-lg pl-3 pr-2 text-[13px] max-sm:hidden">
                    <span className="text-muted">Episode</span>
                    <select
                        className="num bg-transparent pr-1 outline-none"
                        value={rec.episode}
                        onChange={(e) => useBox.getState().episode(Number(e.target.value))}
                    >
                        {rec.episodes.map((e) => (
                            <option key={e.index} value={e.index} className="bg-raised">
                                {e.index}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            <label className="panel press flex h-9 items-center rounded-lg pl-3 pr-2 text-[13px]">
                <span className="sr-only">Recording</span>
                <select
                    className="max-w-[46vw] bg-transparent pr-1 outline-none sm:max-w-none"
                    value={sampleId ?? "file"}
                    onChange={(e) => {
                        const s = SAMPLES.find((x) => x.id === e.target.value)
                        if (s) useBox.getState().open(s)
                    }}
                >
                    {SAMPLES.map((s) => (
                        <option key={s.id} value={s.id} className="bg-raised">
                            {s.name}
                        </option>
                    ))}
                    {!sampleId && (
                        <option value="file" className="bg-raised">
                            Your file
                        </option>
                    )}
                </select>
            </label>
            <button onClick={() => input.current?.click()} className="press h-9 shrink-0 rounded-lg bg-ink px-3.5 text-[13px] font-medium text-raised max-sm:px-3">
                Open file
            </button>
            <input ref={input} type="file" accept=".mcap,.parquet,.urdf" multiple className="hidden" onChange={(e) => openFiles(Array.from(e.target.files ?? []))} />
        </header>
    )
}

function Incidents({ flat = false }: { flat?: boolean }) {
    const a = useBox((s) => s.analysis)
    const selected = useBox((s) => s.selected)
    const [how, setHow] = useState(false)
    if (!a) return null
    const list = a.incidents
    return (
        <section className={flat ? "pt-3" : "panel scroll-thin flex min-h-0 flex-col overflow-y-auto rounded-2xl"} data-lenis-prevent>
            <div className={flat ? "mb-2 flex items-baseline justify-between" : "flex items-baseline justify-between px-4 pt-4 pb-2"}>
                <h2 className="text-[13px] font-medium">
                    {list.length ? (
                        <>
                            <span className="num text-accent-deep">{list.length}</span> {list.length === 1 ? "incident" : "incidents"}
                        </>
                    ) : (
                        "Nothing flagged"
                    )}
                </h2>
                <span className="flex items-center gap-3">
                    {!!list.length && (
                        <button onClick={() => downloadCsv(a)} className="press link-hover text-[12px] text-muted">
                            CSV
                        </button>
                    )}
                    <button onClick={() => setHow((v) => !v)} className={`press link-hover text-[12px] ${how ? "text-ink" : "text-muted"}`} aria-expanded={how}>
                        {how ? "Done" : "Tune rules"}
                    </button>
                </span>
            </div>
            {!list.length && <p className={`${flat ? "" : "px-4"} pb-3 text-[13px] leading-relaxed text-ink-2`}>Every frame passed all six checks. Open the rules to see what was checked.</p>}
            <ol className={flat ? "-mx-1" : "px-1.5 pb-1.5"}>
                {list.map((inc) => {
                    const on = inc.id === selected
                    return (
                        <li key={inc.id}>
                            <button
                                onClick={() => useBox.getState().select(on ? null : inc)}
                                className={`press-row row-hover grid w-full grid-cols-[52px_1fr] gap-x-2 rounded-xl px-2.5 py-2.5 text-left ${on ? "bg-ink/[0.06]" : ""}`}
                                aria-pressed={on}
                            >
                                <span className="num pt-px font-mono text-[12px] text-muted">{clock(inc.t).slice(1)}</span>
                                <span className="min-w-0">
                                    <span className="flex items-center gap-1.5 text-[11px] text-muted">
                                        <span className={`size-1.5 rounded-full ${inc.severity === "high" ? "bg-accent" : inc.severity === "medium" ? "bg-accent/55" : "bg-ink/30"}`} />
                                        {RULES[inc.rule].name}
                                    </span>
                                    <span className="mt-0.5 block text-[13.5px] leading-snug tracking-[-0.01em]">{inc.title}</span>
                                </span>
                            </button>
                        </li>
                    )
                })}
            </ol>
            {how && <Tune flat={flat} hasCmd={!!a.rec.cmd} />}
        </section>
    )
}

function downloadCsv(a: NonNullable<ReturnType<typeof useBox.getState>["analysis"]>) {
    const rows = [["time_s", "start_s", "end_s", "rule", "severity", "joint", "title", "detail"]]
    for (const i of a.incidents) rows.push([i.t.toFixed(3), i.t0.toFixed(3), i.t1.toFixed(3), i.rule, i.severity, i.joint ?? "", i.title, i.detail])
    const csv = rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n")
    const u = URL.createObjectURL(new Blob([csv], { type: "text/csv" }))
    const el = document.createElement("a")
    el.href = u
    el.download = `black-box-incidents-${a.rec.title.replace(/[^\w-]+/g, "-").toLowerCase()}.csv`
    el.click()
    URL.revokeObjectURL(u)
}

const DEG = 180 / Math.PI
/** Each rule's main knob, in the unit people think in. */
const KNOBS: Record<RuleId, { key: keyof Thresholds; label: string; unit: string; min: number; max: number; step: number; to: (v: number) => number; from: (v: number) => number }> = {
    joint_limit: { key: "jointLimitMargin", label: "Closer than", unit: "°", min: 0.5, max: 10, step: 0.5, to: (v) => v * DEG, from: (v) => v / DEG },
    speed_spike: { key: "speedSpike", label: "Faster than", unit: "°/s", min: 60, max: 600, step: 10, to: (v) => v * DEG, from: (v) => v / DEG },
    sudden_stop: { key: "stopDecel", label: "Braking over", unit: "m/s²", min: 1, max: 15, step: 0.5, to: (v) => v, from: (v) => v },
    near_collision: { key: "clearance", label: "Closer than", unit: "cm", min: 0.5, max: 10, step: 0.5, to: (v) => v * 100, from: (v) => v / 100 },
    early_close: { key: "closeFar", label: "Object further than", unit: "cm", min: 0.5, max: 10, step: 0.5, to: (v) => v * 100, from: (v) => v / 100 },
    tracking_error: { key: "trackingError", label: "Off by more than", unit: "°", min: 3, max: 45, step: 1, to: (v) => v * DEG, from: (v) => v / DEG },
}

/** Live tuning: every change re-runs the rules on this recording straight away. */
function Tune({ flat, hasCmd }: { flat: boolean; hasCmd: boolean }) {
    const th = useBox((s) => s.th)
    const on = useBox((s) => s.on)
    const changed = on.length !== Object.keys(RULES).length || (Object.keys(THRESHOLDS) as (keyof Thresholds)[]).some((k) => th[k] !== THRESHOLDS[k])
    return (
        <div className={`${flat ? "" : "mx-4"} rise mb-4 mt-2 border-t border-[var(--line)] pt-3`}>
            <div className="mb-3 flex items-baseline justify-between gap-3">
                <p className="text-[12px] leading-relaxed text-muted">Six plain checks on every frame. Move a threshold and the list updates.</p>
                {changed && (
                    <button onClick={() => useBox.getState().resetRules()} className="press link-hover shrink-0 text-[12px] text-accent-deep">
                        Reset
                    </button>
                )}
            </div>
            <ul className="space-y-4">
                {(Object.keys(RULES) as RuleId[]).map((id) => {
                    const k = KNOBS[id]
                    const active = on.includes(id)
                    const value = k.to(th[k.key])
                    const idle = id === "tracking_error" && !hasCmd
                    return (
                        <li key={id}>
                            <div className="flex items-center justify-between gap-3">
                                <span className={`text-[12.5px] font-medium ${active ? "" : "text-muted"}`}>{RULES[id].name}</span>
                                <button
                                    role="switch"
                                    aria-checked={active}
                                    aria-label={`${RULES[id].name} on`}
                                    onClick={() => useBox.getState().tune({}, active ? on.filter((x) => x !== id) : [...on, id])}
                                    className={`relative h-[18px] w-[30px] shrink-0 rounded-full transition-colors duration-200 ${active ? "bg-accent" : "bg-ink/15"}`}
                                >
                                    <span className={`absolute top-[2px] size-[14px] rounded-full bg-raised shadow-sm transition-transform duration-200 ease-[var(--ease-out)] ${active ? "translate-x-[14px]" : "translate-x-[2px]"}`} />
                                </button>
                            </div>
                            <label className={`mt-1.5 block ${active ? "" : "opacity-40"}`}>
                                <span className="flex items-baseline justify-between text-[11.5px] text-muted">
                                    <span>{idle ? "Needs a command topic in the file" : k.label}</span>
                                    <span className="num font-mono text-ink">
                                        {value.toFixed(k.step < 1 ? 1 : 0)} {k.unit}
                                    </span>
                                </span>
                                <input
                                    type="range"
                                    className="tune mt-1 w-full"
                                    min={k.min}
                                    max={k.max}
                                    step={k.step}
                                    value={Math.min(k.max, Math.max(k.min, value))}
                                    disabled={!active}
                                    onChange={(e) => useBox.getState().tune({ [k.key]: k.from(Number(e.target.value)) })}
                                    aria-label={`${RULES[id].name}: ${k.label}`}
                                />
                            </label>
                        </li>
                    )
                })}
            </ul>
        </div>
    )
}

function Card({ inc, flat = false }: { inc: Incident; flat?: boolean }) {
    const a = useBox((s) => s.analysis)!
    const replaying = useBox((s) => s.replay?.id === inc.id)
    const [copied, setCopied] = useState("")
    const list = a.incidents
    const at = list.findIndex((i) => i.id === inc.id)
    const sampleId = useBox((s) => s.sampleId)
    const link = () => {
        const u = new URL("/replay", window.location.origin)
        if (sampleId) u.searchParams.set("sample", sampleId)
        if (a.rec.episode !== undefined) u.searchParams.set("ep", String(a.rec.episode))
        u.searchParams.set("at", String(at))
        return u.toString()
    }
    const share = async () => {
        await navigator.clipboard?.writeText(link()).catch(() => {})
        setCopied("Link copied")
        setTimeout(() => setCopied(""), 1600)
    }
    const download = () => {
        const blob = new Blob([report(a, sampleId ? link() : undefined)], { type: "text/markdown" })
        const u = URL.createObjectURL(blob)
        const el = document.createElement("a")
        el.href = u
        el.download = `black-box-${a.rec.title.replace(/[^\w-]+/g, "-").toLowerCase()}.md`
        el.click()
        URL.revokeObjectURL(u)
    }
    return (
        <article className={`${flat ? "mb-2 border-b border-[var(--line)] pb-4 pt-3" : "panel rounded-2xl p-4"} rise`}>
            <div className="flex items-center justify-between">
                <p className="flex items-center gap-2 text-[12px] text-muted">
                    <span className={`size-1.5 rounded-full ${inc.severity === "low" ? "bg-ink/30" : "bg-accent"}`} />
                    {RULES[inc.rule].name}
                </p>
                <button onClick={() => useBox.getState().select(null)} className="press link-hover -mr-1 rounded-md px-1.5 text-[12px] text-muted" aria-label="Close">
                    Close
                </button>
            </div>
            <h3 className="mt-3 text-[21px] font-medium leading-[1.15] tracking-[-0.025em]">{inc.title}</h3>
            <p className="mt-3 text-[14px] leading-[1.55] text-ink-2">{inc.detail}</p>
            <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--line)] text-[12px]">
                <div className="bg-bg/70 px-3 py-2">
                    <dt className="text-muted">At</dt>
                    <dd className="num mt-0.5 font-mono">{clock(inc.t)}</dd>
                </div>
                <div className="bg-bg/70 px-3 py-2">
                    <dt className="text-muted">Lasted</dt>
                    <dd className="num mt-0.5 font-mono">{Math.max(0.02, inc.t1 - inc.t0).toFixed(2)} s</dd>
                </div>
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
                <button onClick={() => useBox.getState().select(inc)} className="press h-9 rounded-lg bg-ink px-3.5 text-[13px] font-medium text-raised">
                    {replaying ? "Replaying at ¼ speed" : "Replay slowly"}
                </button>
                <button onClick={share} className="press h-9 rounded-lg border border-[var(--line-2)] px-3 text-[13px]">
                    {copied || "Copy link"}
                </button>
                <button onClick={download} className="press h-9 rounded-lg border border-[var(--line-2)] px-3 text-[13px]">
                    Report
                </button>
            </div>
            <div className="mt-4 flex items-center justify-between text-[12px] text-muted">
                <button disabled={at <= 0} onClick={() => useBox.getState().select(list[at - 1])} className="press link-hover disabled:opacity-30">
                    ← Previous
                </button>
                <span className="num font-mono">
                    {at + 1} / {list.length}
                </span>
                <button disabled={at >= list.length - 1} onClick={() => useBox.getState().select(list[at + 1])} className="press link-hover disabled:opacity-30">
                    Next →
                </button>
            </div>
        </article>
    )
}

/** The right-hand panel: joints now, or every joint over the whole run. */
function Side() {
    const [tab, setTab] = useState<"joints" | "plots">("joints")
    return (
        <section className="panel scroll-thin flex min-h-0 flex-col overflow-y-auto rounded-2xl" data-lenis-prevent>
            <div className="sticky top-0 z-10 flex gap-1 border-b border-[var(--line)] bg-raised/90 p-1.5 backdrop-blur" role="tablist">
                {(["joints", "plots"] as const).map((t) => (
                    <button
                        key={t}
                        role="tab"
                        aria-selected={tab === t}
                        onClick={() => setTab(t)}
                        className={`press h-8 flex-1 rounded-lg text-[12.5px] ${tab === t ? "bg-ink/[0.07] font-medium text-ink" : "text-muted"}`}
                    >
                        {t === "joints" ? "Joints" : "Plots"}
                    </button>
                ))}
            </div>
            {tab === "joints" ? <Joints /> : <Plots />}
        </section>
    )
}

/** Small multiples: each joint's angle across the run, its travel limits, the flagged spans and the playhead. */
function Plots() {
    const a = useBox((s) => s.analysis)
    const hoverJoint = useBox((s) => s.hoverJoint)
    const wrap = useRef<HTMLDivElement>(null)
    const head = useRef<HTMLDivElement>(null)
    const end = a ? a.rec.t[a.rec.t.length - 1] : 1
    useEffect(
        () =>
            useBox.subscribe((s) => {
                if (head.current) head.current.style.transform = `translateX(${(s.time / end) * 100}cqw)`
            }),
        [end],
    )
    if (!a) return null
    const { rec, limits, incidents } = a
    const n = rec.joints.length
    return (
        <div className="p-4">
            <div ref={wrap} className="relative [container-type:inline-size]">
                <ul className="space-y-3" onMouseLeave={() => useBox.getState().hover(null)}>
                    {rec.joints.map((j, ji) => (
                        <li key={j} onMouseEnter={() => useBox.getState().hover(j)}>
                            <p className={`mb-1 text-[11.5px] ${hoverJoint === j ? "text-accent-deep" : "text-ink-2"}`}>{jointLabel(j)}</p>
                            <Spark rec={rec} ji={ji} n={n} lim={limits[j]} spans={incidents.filter((i) => !i.joint || i.joint === j).map((i) => [i.t0, i.t1] as [number, number])} end={end} />
                        </li>
                    ))}
                </ul>
                <div ref={head} className="pointer-events-none absolute inset-y-0 left-0 w-0">
                    <span className="absolute inset-y-0 left-0 w-px bg-accent/70" />
                </div>
            </div>
            <p className="mt-4 text-[12px] leading-relaxed text-muted">Shaded bands are the ends of each joint&apos;s travel. Blue spans are flagged moments. Click a plot to jump there.</p>
        </div>
    )
}

const Spark = memo(function Spark({ rec, ji, n, lim, spans, end }: { rec: NonNullable<ReturnType<typeof useBox.getState>["analysis"]>["rec"]; ji: number; n: number; lim?: [number, number]; spans: [number, number][]; end: number }) {
    const canvas = useRef<HTMLCanvasElement>(null)
    useEffect(() => {
        const c = canvas.current!
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        const w = c.clientWidth
        const h = c.clientHeight
        c.width = w * dpr
        c.height = h * dpr
        const g = c.getContext("2d")!
        g.scale(dpr, dpr)
        const frames = rec.t.length
        let lo = Infinity, hi = -Infinity
        for (let f = 0; f < frames; f++) {
            const v = rec.q[f * n + ji]
            lo = Math.min(lo, v)
            hi = Math.max(hi, v)
        }
        if (lim) {
            lo = Math.min(lo, lim[0])
            hi = Math.max(hi, lim[1])
        }
        const pad = (hi - lo) * 0.08 || 0.1
        lo -= pad
        hi += pad
        const y = (v: number) => h - ((v - lo) / (hi - lo)) * h
        const x = (t: number) => (t / end) * w
        // Flagged spans.
        g.fillStyle = "rgba(49,87,255,0.12)"
        for (const [a, b] of spans) g.fillRect(x(a), 0, Math.max(2, x(b) - x(a)), h)
        // The last 3% of travel at each end.
        if (lim) {
            const m = (lim[1] - lim[0]) * 0.03
            g.fillStyle = "rgba(21,22,25,0.07)"
            g.fillRect(0, 0, w, y(lim[1] - m))
            g.fillRect(0, y(lim[0] + m), w, h - y(lim[0] + m))
        }
        g.strokeStyle = "rgba(21,22,25,0.85)"
        g.lineWidth = 1.25
        g.lineJoin = "round"
        g.beginPath()
        const step = Math.max(1, Math.floor(frames / (w * 2)))
        for (let f = 0; f < frames; f += step) {
            const px = x(rec.t[f])
            const py = y(rec.q[f * n + ji])
            if (f === 0) g.moveTo(px, py)
            else g.lineTo(px, py)
        }
        g.stroke()
    }, [rec, ji, n, lim, spans, end])
    return (
        <canvas
            ref={canvas}
            className="block h-9 w-full cursor-pointer rounded-md bg-ink/[0.025]"
            onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                useBox.getState().seek(((e.clientX - r.left) / r.width) * end)
            }}
            aria-hidden
        />
    )
})

/** Each joint as a bar across its travel. Hover one to light up the part it moves. */
function Joints() {
    const a = useBox((s) => s.analysis)
    const hoverJoint = useBox((s) => s.hoverJoint)
    const time = useBox((s) => s.time)
    if (!a) return null
    const { rec, limits } = a
    const f = frameAt(rec.t, time)
    const n = rec.joints.length
    const spec = ROBOTS[rec.robot]
    return (
        <div className="p-4">
            <div className="flex items-baseline justify-between">
                <h2 className="text-[13px] font-medium">Now</h2>
                <span className="text-[12px] text-muted">{spec?.name ?? "From the file's URDF"}</span>
            </div>
            <ul className="mt-3 space-y-0.5" onMouseLeave={() => useBox.getState().hover(null)}>
                {rec.joints.map((j, i) => {
                    const v = rec.q[f * n + i]
                    const lim = limits[j]
                    const frac = lim ? (v - lim[0]) / (lim[1] - lim[0]) : 0.5
                    const near = lim && (frac < 0.03 || frac > 0.97) && !/grip|finger/.test(j)
                    const prismatic = /finger/.test(j)
                    return (
                        <li key={j}>
                            <button
                                onMouseEnter={() => useBox.getState().hover(j)}
                                onFocus={() => useBox.getState().hover(j)}
                                className={`row-hover -mx-2 block w-[calc(100%+16px)] rounded-lg px-2 py-1.5 text-left ${hoverJoint === j ? "bg-ink/[0.05]" : ""}`}
                            >
                                <span className="flex items-baseline justify-between text-[12.5px]">
                                    <span className={hoverJoint === j ? "text-accent-deep" : ""}>{jointLabel(j)}</span>
                                    <span className={`num font-mono text-[11.5px] ${near ? "text-accent-deep" : "text-muted"}`}>
                                        {prismatic ? `${(v * 1000).toFixed(0)} mm` : `${Math.round((v * 180) / Math.PI) || 0}°`}
                                    </span>
                                </span>
                                <span className="relative mt-1.5 block h-[3px] rounded-full bg-ink/[0.08]">
                                    <span className={`absolute top-1/2 size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full ${near ? "bg-accent" : "bg-ink"}`} style={{ left: `${Math.min(1, Math.max(0, frac)) * 100}%` }} />
                                </span>
                            </button>
                        </li>
                    )
                })}
            </ul>
            <p className="mt-4 text-[12px] leading-relaxed text-muted">Hover a joint, or the robot, to see which part it moves. Drag to orbit, scroll to zoom.</p>
        </div>
    )
}

function Timeline({ compact = false }: { compact?: boolean }) {
    const a = useBox((s) => s.analysis)
    const playing = useBox((s) => s.playing)
    const speed = useBox((s) => s.speed)
    const replay = useBox((s) => s.replay)
    const follow = useBox((s) => s.follow)
    const selected = useBox((s) => s.selected)
    const end = a ? a.rec.t[a.rec.t.length - 1] : 1
    return (
        <div className={compact ? "px-3 pt-2.5" : "panel rounded-2xl px-4 pb-3 pt-3"}>
            <div className="flex items-center gap-2 sm:gap-3">
                <button
                    onClick={() => useBox.getState().play()}
                    className="press grid size-9 shrink-0 place-items-center rounded-full bg-ink text-raised"
                    aria-label={playing ? "Pause" : "Play"}
                    disabled={!a}
                >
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
                <Readout end={end} />
                <div className="ml-auto flex items-center gap-1 rounded-lg border border-[var(--line)] p-0.5">
                    {SPEEDS.map((s) => {
                        const on = replay ? s === 0.25 : s === speed
                        return (
                            <button
                                key={s}
                                onClick={() => useBox.getState().setSpeed(s)}
                                className={`press num h-7 rounded-md px-2 font-mono text-[11.5px] ${on ? "bg-ink/10 text-ink" : "text-muted"} ${s === 0.5 && compact ? "max-[380px]:hidden" : ""}`}
                                aria-pressed={on}
                            >
                                {s === 0.25 ? "¼" : s === 0.5 ? "½" : s}×
                            </button>
                        )
                    })}
                </div>
                <button
                    onClick={() => useBox.getState().setFollow(!follow)}
                    className={`press h-8 rounded-lg border px-2.5 text-[12px] max-sm:hidden ${follow ? "border-ink/40 text-ink" : "border-[var(--line)] text-muted"}`}
                    aria-pressed={follow}
                >
                    Follow
                </button>
                <button onClick={() => useBox.getState().frame()} className="press h-8 rounded-lg border border-[var(--line)] px-2.5 text-[12px] text-muted max-sm:hidden">
                    Reset view
                </button>
            </div>
            <Track end={end} selected={selected} compact={compact} />
        </div>
    )
}

function Readout({ end }: { end: number }) {
    const time = useBox((s) => s.time)
    const replay = useBox((s) => s.replay)
    return (
        <p className="num font-mono text-[12px] text-muted">
            <span className="text-ink">{clock(time)}</span> / {clock(end)}
            {replay && <span className="ml-2 text-accent-deep max-sm:hidden">slow replay</span>}
        </p>
    )
}

const Track = memo(function Track({ end, selected, compact }: { end: number; selected: string | null; compact: boolean }) {
    const a = useBox((s) => s.analysis)
    const canvas = useRef<HTMLCanvasElement>(null)
    const wrap = useRef<HTMLDivElement>(null)
    const head = useRef<HTMLDivElement>(null)
    const fill = useRef<HTMLDivElement>(null)
    const range = useRef<HTMLInputElement>(null)

    // How fast the gripper was moving, as a strip along the track, so busy stretches are easy to see.
    const speed = useMemo(() => {
        if (!a) return null
        const s = new Float32Array(a.rec.t.length)
        for (const e of a.ee) {
            const v = pointSpeed(e.pos, a.rec.t, 2)
            for (let i = 0; i < s.length; i++) s[i] = Math.max(s[i], v[i])
        }
        return s
    }, [a])

    useEffect(() => {
        const c = canvas.current
        if (!c || !a || !speed) return
        const draw = () => {
            const w = c.clientWidth
            const h = c.clientHeight
            const dpr = Math.min(2, window.devicePixelRatio || 1)
            c.width = w * dpr
            c.height = h * dpr
            const g = c.getContext("2d")!
            g.scale(dpr, dpr)
            g.clearRect(0, 0, w, h)
            let max = 0.05
            for (const v of speed) max = Math.max(max, v)
            g.beginPath()
            const n = speed.length
            for (let x = 0; x <= w; x++) {
                const i = Math.min(n - 1, Math.floor((x / w) * n))
                const y = h - (speed[i] / max) * (h - 2)
                if (x === 0) g.moveTo(x, y)
                else g.lineTo(x, y)
            }
            g.lineTo(w, h)
            g.lineTo(0, h)
            g.closePath()
            g.fillStyle = "rgba(21,22,25,0.08)"
            g.fill()
        }
        draw()
        const ro = new ResizeObserver(draw)
        ro.observe(c)
        return () => ro.disconnect()
    }, [a, speed])

    // The playhead moves without re-rendering the track.
    useEffect(
        () =>
            useBox.subscribe((s) => {
                const p = `${(s.time / Math.max(1e-6, end)) * 100}%`
                if (head.current) head.current.style.left = p
                if (fill.current) fill.current.style.width = p
                if (range.current && document.activeElement !== range.current) range.current.value = String(s.time)
            }),
        [end],
    )

    return (
        <div ref={wrap} className={`relative ${compact ? "mt-2.5 h-11" : "mt-3 h-12"}`}>
            <canvas ref={canvas} className="absolute inset-x-0 bottom-[14px] h-[26px] w-full" aria-hidden />
            <div className="ticks pointer-events-none absolute inset-x-0 bottom-[7px] h-[6px]" aria-hidden />
            <div className="absolute inset-x-0 bottom-[13px] h-px bg-ink/15" />
            <div ref={fill} className="absolute bottom-[13px] left-0 h-px bg-ink/80" />
            {a?.incidents.map((inc) => (
                <button
                    key={inc.id}
                    onClick={() => useBox.getState().select(inc)}
                    className="group absolute bottom-0 z-10 -translate-x-1/2 px-1.5 pb-0.5"
                    style={{ left: `${(inc.t / end) * 100}%` }}
                    aria-label={`${clock(inc.t)}: ${inc.title}`}
                    title={`${clock(inc.t)} · ${inc.title}`}
                >
                    <span className={`block h-[10px] w-[3px] rounded-full transition-transform duration-150 group-hover:scale-y-150 ${selected === inc.id ? "scale-y-150 bg-accent" : "bg-accent/80"}`} />
                </button>
            ))}
            <div ref={head} className="pointer-events-none absolute bottom-[6px] top-0 -translate-x-1/2" style={{ left: 0 }}>
                <div className="mx-auto h-full w-px bg-ink" />
                <div className="absolute -bottom-[3px] left-1/2 size-[9px] -translate-x-1/2 rounded-full border-2 border-bg bg-ink" />
            </div>
            <input
                ref={range}
                type="range"
                className="scrub absolute inset-x-0 bottom-[16px] top-0"
                min={0}
                max={end}
                step={0.001}
                defaultValue={0}
                aria-label="Timeline"
                onChange={(e) => useBox.getState().seek(Number(e.target.value))}
                onPointerDown={() => useBox.getState().play(false)}
            />
        </div>
    )
})

function Veil() {
    const load = useBox((s) => s.load)
    const has = useBox((s) => !!s.analysis)
    return (
        <div className={`pointer-events-none fixed inset-0 z-40 grid place-items-center ${has ? "bg-bg/50" : "bg-bg"}`}>
            <div className="w-[min(320px,70vw)]">
                <div className="flex items-baseline justify-between font-mono text-[12px]">
                    <span className="text-muted">{load?.label ?? "Opening"}</span>
                    <span className="num">{Math.round((load?.frac ?? 0) * 100)}%</span>
                </div>
                <div className="ticks relative mt-3 h-1.5 w-full">
                    <div className="absolute inset-x-0 bottom-0 h-px origin-left bg-ink transition-transform duration-300 ease-[var(--ease-out)]" style={{ transform: `scaleX(${load?.frac ?? 0})` }} />
                </div>
            </div>
        </div>
    )
}

function ErrorNote() {
    const error = useBox((s) => s.error)
    return (
        <div className="fixed inset-x-3 top-[72px] z-40 mx-auto max-w-[460px]">
            <div className="panel rise rounded-2xl p-4">
                <p className="text-[14px] font-medium">That recording didn't open</p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{error}</p>
                <button onClick={() => useBox.getState().open(SAMPLES[0])} className="press mt-3 h-8 rounded-lg border border-[var(--line-2)] px-3 text-[12.5px]">
                    Open the staged sample instead
                </button>
            </div>
        </div>
    )
}
