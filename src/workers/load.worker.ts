/// <reference lib="webworker" />
// Parses recordings off the main thread. Files dropped by the user are read here and never sent anywhere.
import { analyze } from "../lib/analyze"
import { lerobotEpisode, readLeRobot, type LeRobotFile } from "../lib/parse-lerobot"
import { readMcap } from "../lib/parse-mcap"
import { ROBOTS } from "../lib/robots"
import type { Analysis, Recording } from "../lib/types"

export type LoadRequest =
    | { type: "url"; id: number; kind: "mcap" | "lerobot"; url: string; info?: string; tasks?: Record<number, string>; episode?: number; name: string }
    | { type: "file"; id: number; file: File; urdf?: File }
    | { type: "episode"; id: number; episode: number }

export type LoadReply =
    | { type: "progress"; id: number; step: "fetch" | "parse" | "analyze"; done?: number; total?: number }
    | { type: "done"; id: number; analysis: Analysis }
    | { type: "error"; id: number; message: string }

const post = (m: LoadReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer)
let lastLeRobot: LeRobotFile | null = null
let lastUrdf: string | null = null

async function fetchBytes(id: number, url: string) {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Couldn't load ${url} (${res.status}).`)
    const total = Number(res.headers.get("content-length")) || 0
    if (!res.body) return new Uint8Array(await res.arrayBuffer())
    const reader = res.body.getReader()
    const parts: Uint8Array[] = []
    let done = 0
    for (;;) {
        const r = await reader.read()
        if (r.done) break
        parts.push(r.value)
        done += r.value.byteLength
        post({ type: "progress", id, step: "fetch", done, total })
    }
    const out = new Uint8Array(done)
    let o = 0
    for (const p of parts) {
        out.set(p, o)
        o += p.byteLength
    }
    return out
}

async function urdfFor(rec: Recording, dropped?: string) {
    if (dropped) return dropped
    if (rec.urdf) return rec.urdf
    const spec = ROBOTS[rec.robot]
    if (!spec) throw new Error("No robot model for this recording.")
    const res = await fetch(spec.urdf)
    return res.text()
}

function finish(id: number, rec: Recording, urdf: string) {
    post({ type: "progress", id, step: "analyze" })
    const analysis = analyze(rec, urdf)
    if (rec.robot === "urdf") analysis.rec.urdf = urdf
    const transfer: Transferable[] = [analysis.rec.t.buffer, analysis.rec.q.buffer, ...analysis.ee.map((e) => e.pos.buffer), ...analysis.probes.map((e) => e.pos.buffer)]
    if (analysis.rec.cmd) transfer.push(analysis.rec.cmd.buffer)
    if (analysis.rec.target) transfer.push(analysis.rec.target.buffer)
    post({ type: "done", id, analysis }, transfer)
}

self.onmessage = async (e: MessageEvent<LoadRequest>) => {
    const m = e.data
    try {
        if (m.type === "url") {
            const bytes = await fetchBytes(m.id, m.url)
            post({ type: "progress", id: m.id, step: "parse" })
            let rec: Recording
            if (m.kind === "mcap") {
                rec = readMcap(bytes, m.url.split("/").pop()!)
                lastLeRobot = null
            } else {
                const info = m.info ? await (await fetch(m.info)).json() : undefined
                lastLeRobot = await readLeRobot(bytes.buffer as ArrayBuffer, m.name, info, m.tasks)
                rec = lerobotEpisode(lastLeRobot, m.episode)
            }
            lastUrdf = null
            finish(m.id, rec, await urdfFor(rec))
        } else if (m.type === "file") {
            const bytes = new Uint8Array(await m.file.arrayBuffer())
            post({ type: "progress", id: m.id, step: "parse" })
            const dropped = m.urdf ? await m.urdf.text() : undefined
            let rec: Recording
            if (/\.parquet$/i.test(m.file.name)) {
                lastLeRobot = await readLeRobot(bytes.buffer as ArrayBuffer, m.file.name.replace(/\.parquet$/i, ""))
                rec = lerobotEpisode(lastLeRobot)
            } else {
                rec = readMcap(bytes, m.file.name)
                if (dropped && !ROBOTS[rec.robot]) rec.robot = "urdf"
                lastLeRobot = null
            }
            lastUrdf = dropped ?? null
            finish(m.id, rec, await urdfFor(rec, dropped))
        } else if (m.type === "episode") {
            if (!lastLeRobot) throw new Error("This recording has only one episode.")
            const rec = lerobotEpisode(lastLeRobot, m.episode)
            finish(m.id, rec, await urdfFor(rec, lastUrdf ?? undefined))
        }
    } catch (err) {
        post({ type: "error", id: m.id, message: err instanceof Error ? err.message : String(err) })
    }
}
