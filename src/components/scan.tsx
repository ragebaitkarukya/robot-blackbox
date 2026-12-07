"use client"
// Dataset scan: run the rules over every episode of a dataset and sort them into clean and flagged.
// The clean list is what you'd hand to a training script.
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"
import AppBar from "./app-bar"
import { SAMPLES, type Sample } from "@/lib/samples"
import { RULES, THRESHOLDS, type Thresholds } from "@/lib/rules"
import { useBox } from "@/lib/store"
import { give } from "@/lib/handoff"
import type { RuleId } from "@/lib/types"
import type { ScanReply, ScanRequest, ScanRow } from "@/workers/scan.worker"

type Source = { kind: "sample"; sample: Sample } | { kind: "file"; file: File }
type Result = { robot: string; name: string; rows: ScanRow[]; source: Source; custom: boolean }
type Filter = "all" | "flagged" | "clean"

const DATASETS = SAMPLES.filter((s) => s.kind === "lerobot")
const RULE_IDS = Object.keys(RULES) as RuleId[]

export default function Scan() {
    const router = useRouter()
    const worker = useRef<Worker | null>(null)
    const seq = useRef(0)
    const [busy, setBusy] = useState<{ label: string; done: number; total: number } | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [result, setResult] = useState<Result | null>(null)
    const [filter, setFilter] = useState<Filter>("all")
    const [sort, setSort] = useState<"episode" | "incidents">("episode")
    const [drag, setDrag] = useState(false)
    const fileInput = useRef<HTMLInputElement>(null)

    useEffect(() => () => worker.current?.terminate(), [])

    function run(source: Source) {
        if (!worker.current) worker.current = new Worker(new URL("../workers/scan.worker.ts", import.meta.url))
        const id = ++seq.current
        const { th, on } = useBox.getState()
        const custom = on.length !== RULE_IDS.length || (Object.keys(THRESHOLDS) as (keyof Thresholds)[]).some((k) => th[k] !== THRESHOLDS[k])
        setError(null)
        setResult(null)
        setFilter("all")
        setBusy({ label: "Reading the dataset", done: 0, total: 1 })
        worker.current.onmessage = (e: MessageEvent<ScanReply>) => {
            const m = e.data
            if (m.id !== seq.current) return
            if (m.type === "progress") setBusy({ label: m.stage === "read" ? "Reading the dataset" : `Checking episode ${m.done} of ${m.total}`, done: m.done, total: m.total })
            else if (m.type === "error") {
                setBusy(null)
                setError(m.message)
            } else {
                setBusy(null)
                setResult({ robot: m.robot, name: m.name, rows: m.rows, source, custom })
            }
        }
        const req: ScanRequest =
            source.kind === "sample"
                ? { id, url: source.sample.url, info: source.sample.info, tasks: source.sample.tasks, name: source.sample.file + ".parquet" }
                : { id, file: source.file, name: source.file.name }
        if (custom) Object.assign(req, { th, on })
        worker.current.postMessage(req)
    }

    function pick(files: FileList | null) {
        const f = files?.[0]
        if (!f) return
        if (!/\.(parquet|mcap)$/i.test(f.name)) {
            setError("That isn't a .parquet or .mcap file.")
            return
        }
        run({ kind: "file", file: f })
    }

    function openEpisode(ep: number) {
        if (!result) return
        const s = result.source
        if (s.kind === "sample") router.push(`/replay?sample=${s.sample.id}&ep=${ep}`)
        else {
            give({ file: s.file, episode: ep })
            router.push("/replay?from=handoff")
        }
    }

    return (
        <div className="min-h-svh">
            <AppBar />
            <main className="mx-auto max-w-[1120px] px-4 pb-24 pt-10 sm:px-6 sm:pt-14">
                <p className="font-mono text-[12px] text-muted">Dataset scan</p>
                <h1 className="mt-3 max-w-[18ch] text-balance text-[34px] font-medium leading-[1.05] tracking-[-0.025em] sm:text-[44px]">
                    Check every episode before you train on it.
                </h1>
                <p className="mt-4 max-w-[58ch] text-[15px] leading-relaxed text-ink-2">
                    A policy learns from a bad demonstration as readily as from a good one. This runs the same six rules over every episode of a LeRobot dataset,
                    in your browser, and splits them into clean and flagged. Then you train on the clean ones.
                </p>

                <section aria-label="Pick a dataset" className="mt-10 grid gap-3 sm:grid-cols-3">
                    {DATASETS.map((s) => {
                        const on = result?.source.kind === "sample" && result.source.sample.id === s.id
                        return (
                            <button
                                key={s.id}
                                onClick={() => run({ kind: "sample", sample: s })}
                                disabled={!!busy}
                                className={`press group flex flex-col items-start rounded-xl border p-4 text-left disabled:opacity-60 ${on ? "border-ink bg-raised" : "border-[var(--line)] bg-raised/60 row-hover"}`}
                            >
                                <span className="text-[14px] font-medium">{s.name}</span>
                                <span className="mt-1.5 text-[13px] leading-snug text-ink-2">{s.blurb}</span>
                                <span className="mt-4 font-mono text-[11.5px] text-muted">{s.licence} · bundled</span>
                            </button>
                        )
                    })}
                    <div
                        onDragOver={(e) => {
                            e.preventDefault()
                            setDrag(true)
                        }}
                        onDragLeave={() => setDrag(false)}
                        onDrop={(e) => {
                            e.preventDefault()
                            setDrag(false)
                            pick(e.dataTransfer.files)
                        }}
                        className={`flex flex-col items-start justify-between rounded-xl border border-dashed p-4 transition-colors ${drag ? "border-accent bg-accent/5" : "border-[var(--line-2)]"}`}
                    >
                        <span className="text-[14px] font-medium">Your own dataset</span>
                        <span className="mt-1.5 text-[13px] leading-snug text-ink-2">
                            Drop a LeRobot <span className="font-mono text-[12px]">.parquet</span> or an <span className="font-mono text-[12px]">.mcap</span>. It stays on your machine.
                        </span>
                        <button onClick={() => fileInput.current?.click()} disabled={!!busy} className="press mt-4 rounded-md border border-[var(--line-2)] bg-raised px-3 py-1.5 text-[13px] disabled:opacity-60">
                            Choose a file
                        </button>
                        <input ref={fileInput} type="file" accept=".parquet,.mcap" className="hidden" onChange={(e) => pick(e.target.files)} />
                    </div>
                </section>

                {busy && <Progress {...busy} />}
                {error && (
                    <p role="alert" className="mt-8 rounded-lg border border-[var(--line)] bg-raised p-4 text-[14px] text-ink-2">
                        Couldn&rsquo;t scan that: {error}
                    </p>
                )}
                {!busy && !result && !error && (
                    <p className="mt-10 font-mono text-[12px] text-muted">Pick a dataset to start. ALOHA takes about two seconds.</p>
                )}
                {result && <Results r={result} filter={filter} setFilter={setFilter} sort={sort} setSort={setSort} open={openEpisode} />}
            </main>
        </div>
    )
}

function Progress({ label, done, total }: { label: string; done: number; total: number }) {
    const frac = total ? done / total : 0
    return (
        <div className="mt-10" role="status" aria-live="polite">
            <div className="flex justify-between font-mono text-[12px] text-muted">
                <span>{label}</span>
                <span className="num">{Math.round(frac * 100)}%</span>
            </div>
            <div className="relative mt-2 h-3 overflow-hidden">
                <div className="ticks absolute inset-0" />
                <div className="ticks absolute inset-0 transition-[clip-path] duration-200" style={{ ["--tick" as string]: "var(--color-accent)", clipPath: `inset(0 ${100 - frac * 100}% 0 0)` }} />
            </div>
        </div>
    )
}

function Results({
    r,
    filter,
    setFilter,
    sort,
    setSort,
    open,
}: {
    r: Result
    filter: Filter
    setFilter: (f: Filter) => void
    sort: "episode" | "incidents"
    setSort: (s: "episode" | "incidents") => void
    open: (ep: number) => void
}) {
    const clean = r.rows.filter((x) => x.incidents.length === 0)
    const flagged = r.rows.length - clean.length
    const seconds = r.rows.reduce((a, x) => a + x.seconds, 0)
    const byRule = useMemo(() => {
        const m = new Map<RuleId, number>()
        for (const row of r.rows) for (const i of row.incidents) m.set(i.rule, (m.get(i.rule) ?? 0) + 1)
        return RULE_IDS.map((id) => ({ id, n: m.get(id) ?? 0 }))
    }, [r])
    const most = Math.max(1, ...byRule.map((x) => x.n))
    const rows = useMemo(() => {
        const list = r.rows.filter((x) => (filter === "all" ? true : filter === "clean" ? x.incidents.length === 0 : x.incidents.length > 0))
        return sort === "episode" ? list : [...list].sort((a, b) => b.incidents.length - a.incidents.length || a.episode - b.episode)
    }, [r, filter, sort])
    const longest = Math.max(...r.rows.map((x) => x.seconds), 1)
    const base = r.name.replace(/\.(parquet|mcap)$/i, "")

    function exportJson() {
        const body = {
            dataset: base,
            robot: r.robot,
            rules: r.custom ? "tuned" : "default",
            clean: clean.map((x) => x.episode),
            flagged: r.rows.filter((x) => x.incidents.length).map((x) => ({ episode: x.episode, incidents: x.incidents.map((i) => ({ t: +i.t.toFixed(2), rule: i.rule, severity: i.severity })) })),
        }
        save(new Blob([JSON.stringify(body, null, 2)], { type: "application/json" }), `${base}-scan.json`)
    }
    function exportCsv() {
        const lines = ["episode,seconds,frames,incidents,rules"]
        for (const x of r.rows) lines.push([x.episode, x.seconds.toFixed(2), x.frames, x.incidents.length, [...new Set(x.incidents.map((i) => i.rule))].join(" ")].join(","))
        save(new Blob([lines.join("\n")], { type: "text/csv" }), `${base}-scan.csv`)
    }

    return (
        <section className="mt-12" aria-label="Scan results">
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--line)] sm:grid-cols-4">
                <Stat label="Episodes" value={String(r.rows.length)} sub={`${(seconds / 60).toFixed(1)} min of data`} />
                <Stat label="Clean" value={String(clean.length)} sub={`${Math.round((clean.length / r.rows.length) * 100)}% of the set`} />
                <Stat label="Flagged" value={String(flagged)} sub={flagged ? "worth a look first" : "nothing to look at"} accent={flagged > 0} />
                <Stat label="Incidents" value={String(r.rows.reduce((a, x) => a + x.incidents.length, 0))} sub={r.custom ? "with your tuned rules" : "with the default rules"} />
            </div>

            <div className="mt-8 grid gap-8 lg:grid-cols-[280px_1fr]">
                <div>
                    <h2 className="text-[13px] font-medium">By rule</h2>
                    <ul className="mt-3 space-y-3">
                        {byRule.map((x) => (
                            <li key={x.id}>
                                <div className="flex justify-between text-[13px]">
                                    <span className={x.n ? "text-ink" : "text-muted"}>{RULES[x.id].name}</span>
                                    <span className="num font-mono text-[12px] text-muted">{x.n}</span>
                                </div>
                                <div className="mt-1.5 h-[3px] rounded-full bg-ink/[0.07]">
                                    <div className="h-full rounded-full bg-ink" style={{ width: `${(x.n / most) * 100}%` }} />
                                </div>
                            </li>
                        ))}
                    </ul>
                    <div className="mt-8 rounded-xl border border-[var(--line)] bg-raised p-4">
                        <h2 className="text-[13px] font-medium">Train on the clean ones</h2>
                        <p className="mt-1.5 text-[13px] leading-snug text-ink-2">The JSON has the clean episode list. With LeRobot it&rsquo;s one argument:</p>
                        <pre className="scroll-thin mt-3 overflow-x-auto rounded-md bg-bg p-3 font-mono text-[11.5px] leading-relaxed text-ink-2">
                            {`clean = json.load(open("${base}-scan.json"))["clean"]\nds = LeRobotDataset(repo_id, episodes=clean)`}
                        </pre>
                        <div className="mt-3 flex gap-2">
                            <button onClick={exportJson} className="press rounded-md bg-ink px-3 py-1.5 text-[13px] text-raised">
                                Download JSON
                            </button>
                            <button onClick={exportCsv} className="press rounded-md border border-[var(--line-2)] px-3 py-1.5 text-[13px]">
                                CSV
                            </button>
                        </div>
                    </div>
                </div>

                <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex gap-0.5 rounded-lg border border-[var(--line)] bg-raised/70 p-0.5 text-[12.5px]" role="tablist" aria-label="Filter episodes">
                            {(["all", "flagged", "clean"] as Filter[]).map((f) => (
                                <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)} className={`press rounded-md px-2.5 py-1 capitalize ${filter === f ? "bg-ink text-raised" : "link-hover text-ink-2"}`}>
                                    {f}
                                </button>
                            ))}
                        </div>
                        <button onClick={() => setSort(sort === "episode" ? "incidents" : "episode")} className="press link-hover font-mono text-[12px] text-muted">
                            Sorted by {sort === "episode" ? "episode" : "most incidents"} ↕
                        </button>
                    </div>
                    <div className="mt-3 overflow-hidden rounded-xl border border-[var(--line)] bg-raised">
                        <div className="grid grid-cols-[64px_1fr_72px] gap-3 border-b border-[var(--line)] px-4 py-2 font-mono text-[11.5px] text-muted sm:grid-cols-[72px_64px_1fr_96px]">
                            <span>Episode</span>
                            <span className="max-sm:hidden">Length</span>
                            <span>Timeline</span>
                            <span className="text-right">Incidents</span>
                        </div>
                        <ul className="scroll-thin max-h-[560px] overflow-y-auto">
                            {rows.map((x) => (
                                <li key={x.episode}>
                                    <button
                                        onClick={() => open(x.episode)}
                                        className="press-row row-hover grid w-full grid-cols-[64px_1fr_72px] items-center gap-3 border-b border-[var(--line)] px-4 py-2.5 text-left last:border-0 sm:grid-cols-[72px_64px_1fr_96px]"
                                        aria-label={`Open episode ${x.episode} in the replay, ${x.incidents.length} incidents`}
                                    >
                                        <span className="num font-mono text-[13px]">{x.episode}</span>
                                        <span className="num font-mono text-[12px] text-muted max-sm:hidden">{x.seconds.toFixed(1)} s</span>
                                        <span className="relative h-4">
                                            <span className="absolute inset-y-[7px] left-0 rounded-full bg-ink/10" style={{ width: `${(x.seconds / longest) * 100}%` }} />
                                            {x.incidents.map((i, k) => (
                                                <span
                                                    key={k}
                                                    title={`${clockS(i.t)} · ${i.title}`}
                                                    className={`absolute top-1/2 size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-raised ${i.severity === "high" ? "bg-accent" : i.severity === "medium" ? "bg-ink" : "bg-muted"}`}
                                                    style={{ left: `${(i.t / longest) * 100}%` }}
                                                />
                                            ))}
                                        </span>
                                        <span className={`num text-right font-mono text-[12.5px] ${x.incidents.length ? "text-ink" : "text-muted"}`}>
                                            {x.incidents.length || "clean"} <span className="text-muted">→</span>
                                        </span>
                                    </button>
                                </li>
                            ))}
                            {!rows.length && <li className="px-4 py-6 text-[13px] text-muted">No episodes here.</li>}
                        </ul>
                    </div>
                    <p className="mt-3 font-mono text-[11.5px] text-muted">
                        Click an episode to open it in the replay. Want other thresholds? <Link href="/replay" className="underline decoration-ink/20 underline-offset-2">Tune the rules</Link> there, then scan again.
                    </p>
                </div>
            </div>
        </section>
    )
}

function Stat({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
    return (
        <div className="bg-raised p-4 sm:p-5">
            <p className="font-mono text-[11.5px] text-muted">{label}</p>
            <p className={`num mt-2 text-[30px] font-medium leading-none tracking-[-0.02em] ${accent ? "text-accent-deep" : ""}`}>{value}</p>
            <p className="mt-2 text-[12.5px] text-ink-2">{sub}</p>
        </div>
    )
}

const clockS = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`

function save(blob: Blob, name: string) {
    const a = document.createElement("a")
    a.href = URL.createObjectURL(blob)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
