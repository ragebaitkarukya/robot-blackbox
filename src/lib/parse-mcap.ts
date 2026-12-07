// Reads MCAP files (ROS 2 bags, Foxglove recordings) into a Recording.
// Joint states come from sensor_msgs/JointState in CDR or JSON. A /robot_description topic, if present,
// supplies the robot model; so does a known set of joint names.
import { McapStreamReader, type DecompressHandlers } from "@mcap/core"
import { decompress as zstd } from "fzstd"
// @ts-expect-error lz4js ships without types
import lz4 from "lz4js"
import { readJointState, readString, type JointState } from "./cdr"
import { guessRobot } from "./robots"
import type { Box, Recording, RuleId } from "./types"

const handlers: DecompressHandlers = {
    zstd: (data, size) => zstd(data, new Uint8Array(Number(size))),
    // MCAP uses the LZ4 frame format, which is what lz4js.decompress reads.
    lz4: (data, size) => new Uint8Array(lz4.decompress(data, Number(size))),
}

type Chan = { topic: string; encoding: string; schema: string }
type Msg = { t: number; js: JointState }

const json = (b: Uint8Array) => JSON.parse(new TextDecoder().decode(b))

export function readMcap(buf: Uint8Array, fileName: string): Recording {
    const reader = new McapStreamReader({ decompressHandlers: handlers, validateCrcs: false })
    reader.append(buf)
    const schemas = new Map<number, string>()
    const chans = new Map<number, Chan>()
    const joints = new Map<string, Msg[]>()
    let urdf: string | undefined
    let scene: Box[] = []
    const target: { t: number; p: [number, number, number] }[] = []
    let meta: { robot?: string; title?: string; task?: string; truth?: { rule: RuleId; t: number }[] } = {}

    for (let rec; (rec = reader.nextRecord()); ) {
        if (rec.type === "Schema") schemas.set(rec.id, rec.name)
        else if (rec.type === "Channel") chans.set(rec.id, { topic: rec.topic, encoding: rec.messageEncoding, schema: schemas.get(rec.schemaId) ?? "" })
        else if (rec.type === "Metadata" && rec.name === "blackbox") {
            const m = Object.fromEntries(rec.metadata)
            meta = { robot: m.robot, title: m.title, task: m.task, truth: m.truth ? JSON.parse(m.truth) : undefined }
        } else if (rec.type === "Message") {
            const c = chans.get(rec.channelId)
            if (!c) continue
            const t = Number(rec.logTime) / 1e9
            const cdr = c.encoding === "cdr"
            if (/JointState$/.test(c.schema)) {
                let js: JointState
                if (cdr) js = readJointState(rec.data)
                else {
                    const o = json(rec.data)
                    js = { sec: o.header?.stamp?.sec ?? 0, nsec: o.header?.stamp?.nanosec ?? 0, name: o.name, position: o.position }
                }
                const list = joints.get(c.topic) ?? []
                list.push({ t, js })
                joints.set(c.topic, list)
            } else if (c.topic.endsWith("robot_description")) {
                urdf = cdr ? readString(rec.data) : (json(rec.data).data ?? new TextDecoder().decode(rec.data))
            } else if (c.topic === "/scene" && !cdr) {
                scene = json(rec.data).boxes ?? []
            } else if (c.topic === "/target" && !cdr) {
                const o = json(rec.data)
                const p = o.point ?? o
                target.push({ t, p: [p.x, p.y, p.z] })
            }
        }
    }

    if (!joints.size) throw new Error("No joint states in this file. We look for sensor_msgs/JointState messages (CDR or JSON).")
    // The busiest joint topic is the measured state; one that sounds like a command is the command.
    const topics = [...joints.entries()].sort((a, b) => b[1].length - a[1].length)
    const isCmd = (s: string) => /command|cmd|desired|target|goal|leader/i.test(s)
    const main = topics.find(([s]) => !isCmd(s)) ?? topics[0]
    const cmdTopic = topics.find(([s]) => s !== main[0] && isCmd(s))
    const msgs = main[1].sort((a, b) => a.t - b.t)

    const names: string[] = []
    for (const [s, list] of topics) {
        if (s === cmdTopic?.[0]) continue
        for (const m of list.slice(0, 5)) for (const n of m.js.name) if (!names.includes(n)) names.push(n)
    }
    const known = meta.robot ?? guessRobot(names)
    const robot = known ?? (urdf ? "urdf" : null)
    if (!robot) {
        throw new Error(`We couldn't tell which robot this is (joints: ${names.slice(0, 6).join(", ")}…). Record /robot_description with the bag, or drop the URDF in along with the file.`)
    }

    const n = names.length
    const frames = msgs.length
    const t0 = msgs[0].t
    const t = new Float64Array(frames)
    const q = new Float32Array(frames * n)
    const col = new Map(names.map((x, i) => [x, i]))
    // Other state topics (a separate gripper, say) are held at their last value between messages.
    const extra = topics.filter(([s]) => s !== main[0] && s !== cmdTopic?.[0]).map(([, l]) => l.sort((a, b) => a.t - b.t))
    const cursor = extra.map(() => 0)
    const last = new Float32Array(n)
    const fill = (js: JointState) => js.name.forEach((x, i) => last.set([js.position[i]], col.get(x)!))
    msgs.forEach((m, f) => {
        extra.forEach((l, k) => {
            while (cursor[k] < l.length && l[cursor[k]].t <= m.t) fill(l[cursor[k]++].js)
        })
        fill(m.js)
        t[f] = m.t - t0
        q.set(last, f * n)
    })

    let cmd: Float32Array | undefined
    if (cmdTopic) {
        cmd = new Float32Array(frames * n)
        const l = cmdTopic[1].sort((a, b) => a.t - b.t)
        const held = new Float32Array(q.subarray(0, n))
        let k = 0
        msgs.forEach((m, f) => {
            while (k < l.length && l[k].t <= m.t) {
                l[k].js.name.forEach((x, i) => col.has(x) && held.set([l[k].js.position[i]], col.get(x)!))
                k++
            }
            cmd!.set(held, f * n)
        })
    }

    let tgt: Float32Array | undefined
    if (target.length) {
        tgt = new Float32Array(frames * 3)
        let k = 0
        msgs.forEach((m, f) => {
            while (k + 1 < target.length && target[k + 1].t <= m.t) k++
            tgt!.set(target[k].p, f * 3)
        })
    }

    const gaps = [...t.slice(1)].map((x, i) => x - t[i]).sort((a, b) => a - b)
    const hz = gaps.length ? Math.round(1 / gaps[Math.floor(gaps.length / 2)]) : 30
    const title = meta.title ?? fileName.replace(/\.mcap$/i, "")

    return {
        id: `mcap:${fileName}`,
        title,
        source: `MCAP · ${fileName} · ${main[0]}`,
        task: meta.task,
        robot,
        urdf: robot === "urdf" ? urdf : undefined,
        hz,
        t,
        joints: names,
        q,
        cmd,
        scene,
        target: tgt,
        truth: meta.truth,
    }
}
