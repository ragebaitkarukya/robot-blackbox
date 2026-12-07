// Writes the staged-failure session as a ROS 2 style MCAP file: CDR JointState on /joint_states,
// plus the scene and the cube's position as JSON. The answers (what was broken, when) go in metadata.
// usage: npx tsx scripts/make-staged.mts
import fs from "node:fs"
import { McapWriter } from "@mcap/core"
import { staged } from "../src/lib/sim/staged"
import { writeJointState } from "../src/lib/cdr"

const urdf = fs.readFileSync("public/robots/so101/so101.urdf", "utf8")
const rec = staged(urdf)
const parts: Uint8Array[] = []
let pos = 0n
const writer = new McapWriter({
    writable: { write: async (b) => void (parts.push(b.slice()), (pos += BigInt(b.byteLength))), position: () => pos },
    chunkSize: 64 * 1024,
})
const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o))
const T0 = 1_765_000_000n * 1_000_000_000n
const ns = (s: number) => T0 + BigInt(Math.round(s * 1e9))

await writer.start({ profile: "ros2", library: "robot-blackbox staged" })
const js = await writer.registerSchema({
    name: "sensor_msgs/msg/JointState",
    encoding: "ros2msg",
    data: new TextEncoder().encode("std_msgs/Header header\nstring[] name\nfloat64[] position\nfloat64[] velocity\nfloat64[] effort\n================================================================================\nMSG: std_msgs/Header\nbuiltin_interfaces/Time stamp\nstring frame_id\n================================================================================\nMSG: builtin_interfaces/Time\nint32 sec\nuint32 nanosec\n"),
})
const sceneSchema = await writer.registerSchema({ name: "blackbox.Scene", encoding: "jsonschema", data: enc({ type: "object", properties: { boxes: { type: "array" } } }) })
const pointSchema = await writer.registerSchema({ name: "geometry_msgs/msg/Point", encoding: "jsonschema", data: enc({ type: "object", properties: { x: { type: "number" }, y: { type: "number" }, z: { type: "number" } } }) })
const jc = await writer.registerChannel({ topic: "/joint_states", messageEncoding: "cdr", schemaId: js, metadata: new Map() })
const sc = await writer.registerChannel({ topic: "/scene", messageEncoding: "json", schemaId: sceneSchema, metadata: new Map() })
const tc = await writer.registerChannel({ topic: "/target", messageEncoding: "json", schemaId: pointSchema, metadata: new Map() })

await writer.addMessage({ channelId: sc, sequence: 0, logTime: ns(0), publishTime: ns(0), data: enc({ boxes: rec.scene }) })
const n = rec.joints.length
for (let f = 0; f < rec.t.length; f++) {
    const time = ns(rec.t[f])
    const sec = Number(time / 1_000_000_000n)
    const nsec = Number(time % 1_000_000_000n)
    const position = Array.from(rec.q.subarray(f * n, f * n + n))
    await writer.addMessage({ channelId: jc, sequence: f, logTime: time, publishTime: time, data: writeJointState({ sec, nsec, name: rec.joints, position }) })
    if (f % 5 === 0) {
        const p = rec.target!.subarray(f * 3, f * 3 + 3)
        await writer.addMessage({ channelId: tc, sequence: f, logTime: time, publishTime: time, data: enc({ x: p[0], y: p[1], z: p[2] }) })
    }
}
await writer.addMetadata({
    name: "blackbox",
    metadata: new Map([
        ["robot", "so101"],
        ["title", rec.title],
        ["task", rec.task!],
        ["truth", JSON.stringify(rec.truth)],
    ]),
})
await writer.end()
const out = Buffer.concat(parts)
fs.writeFileSync("public/samples/staged-so101.mcap", out)
console.log("wrote public/samples/staged-so101.mcap", (out.length / 1024).toFixed(0), "KB", rec.truth)
