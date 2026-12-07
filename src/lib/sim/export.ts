// Writes a planned motion as a ROS 2 style MCAP, in the browser: the same layout the staged sample
// uses, so the replay (or Foxglove) can open it.
import { McapWriter } from "@mcap/core"
import { writeJointState } from "../cdr"
import type { Recording } from "../types"

const JOINT_STATE =
    "std_msgs/Header header\nstring[] name\nfloat64[] position\nfloat64[] velocity\nfloat64[] effort\n================================================================================\nMSG: std_msgs/Header\nbuiltin_interfaces/Time stamp\nstring frame_id\n================================================================================\nMSG: builtin_interfaces/Time\nint32 sec\nuint32 nanosec\n"

export async function toMcap(rec: Recording): Promise<Uint8Array> {
    const parts: Uint8Array[] = []
    let pos = 0n
    const writer = new McapWriter({
        writable: { write: async (b) => void (parts.push(b.slice()), (pos += BigInt(b.byteLength))), position: () => pos },
        chunkSize: 64 * 1024,
    })
    const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o))
    const T0 = BigInt(Math.floor(Date.now() / 1000)) * 1_000_000_000n
    const ns = (s: number) => T0 + BigInt(Math.round(s * 1e9))
    await writer.start({ profile: "ros2", library: "black box motion lab" })
    const js = await writer.registerSchema({ name: "sensor_msgs/msg/JointState", encoding: "ros2msg", data: new TextEncoder().encode(JOINT_STATE) })
    const sceneSchema = await writer.registerSchema({ name: "blackbox.Scene", encoding: "jsonschema", data: enc({ type: "object", properties: { boxes: { type: "array" } } }) })
    const jc = await writer.registerChannel({ topic: "/joint_states", messageEncoding: "cdr", schemaId: js, metadata: new Map() })
    const sc = await writer.registerChannel({ topic: "/scene", messageEncoding: "json", schemaId: sceneSchema, metadata: new Map() })
    await writer.addMessage({ channelId: sc, sequence: 0, logTime: ns(0), publishTime: ns(0), data: enc({ boxes: rec.scene }) })
    const n = rec.joints.length
    for (let f = 0; f < rec.t.length; f++) {
        const time = ns(rec.t[f])
        const position = Array.from(rec.q.subarray(f * n, f * n + n))
        await writer.addMessage({
            channelId: jc,
            sequence: f,
            logTime: time,
            publishTime: time,
            data: writeJointState({ sec: Number(time / 1_000_000_000n), nsec: Number(time % 1_000_000_000n), name: rec.joints, position }),
        })
    }
    await writer.addMetadata({ name: "blackbox", metadata: new Map([["robot", rec.robot], ["title", rec.title], ["task", rec.task ?? ""]]) })
    await writer.end()
    const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0))
    let o = 0
    for (const p of parts) (out.set(p, o), (o += p.length))
    return out
}
