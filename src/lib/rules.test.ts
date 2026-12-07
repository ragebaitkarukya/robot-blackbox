import fs from "node:fs"
import { describe, expect, it } from "vitest"
import { analyze } from "./analyze"
import { readJointState, writeJointState } from "./cdr"
import { lerobotEpisode, readLeRobot } from "./parse-lerobot"
import { readMcap } from "./parse-mcap"
import { detect, THRESHOLDS } from "./rules"
import { staged } from "./sim/staged"
import { PRESETS, plan } from "./sim/plan"
import { toMcap } from "./sim/export"
import type { Recording } from "./types"

const SO101 = fs.readFileSync("public/robots/so101/so101.urdf", "utf8")
const ALOHA = fs.readFileSync("public/robots/vx300s/aloha.urdf", "utf8")
const buf = (p: string) => {
    const b = fs.readFileSync(p)
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}

describe("staged failures", () => {
    const rec = staged(SO101)
    const { incidents } = analyze(rec, SO101)

    it.each(rec.truth!.map((x) => [x.rule, x.t] as const))("finds the %s at %ss", (rule, t) => {
        const hit = incidents.find((i) => i.rule === rule && Math.abs(i.t - t) < 0.35)
        expect(hit, `no ${rule} near ${t}s; got ${incidents.map((i) => `${i.rule}@${i.t.toFixed(2)}`).join(", ")}`).toBeTruthy()
    })

    it("flags nothing else", () => {
        expect(incidents.map((i) => i.rule)).toEqual(rec.truth!.map((x) => x.rule))
    })

    it("puts the numbers in the explanation", () => {
        const near = incidents.find((i) => i.rule === "near_collision")!
        expect(near.detail).toMatch(/1\.5 cm/)
        const stop = incidents.find((i) => i.rule === "sudden_stop")!
        expect(stop.detail).toMatch(/m\/s/)
        const early = incidents.find((i) => i.rule === "early_close")!
        expect(early.detail).toMatch(/before the object arrived/)
    })
})

describe("the bundled MCAP sample", () => {
    const rec = readMcap(new Uint8Array(fs.readFileSync("public/samples/staged-so101.mcap")), "staged-so101.mcap")

    it("reads CDR joint states, the scene and the target", () => {
        expect(rec.robot).toBe("so101")
        expect(rec.hz).toBe(50)
        expect(rec.joints).toContain("wrist_flex")
        expect(rec.scene.some((b) => b.kind === "obstacle")).toBe(true)
        expect(rec.target).toBeDefined()
    })

    it("gives the same incidents as the generator", () => {
        const got = analyze(rec, SO101).incidents.map((i) => i.rule)
        expect(got).toEqual(rec.truth!.map((x) => x.rule))
    })
})

describe("rules on hand-made motion", () => {
    const make = (q: number[][], hz = 50, cmd?: number[][]): Recording => ({
        id: "x",
        title: "x",
        source: "x",
        robot: "so101",
        hz,
        t: Float64Array.from(q.map((_, i) => i / hz)),
        joints: ["shoulder_pan", "shoulder_lift", "elbow_flex", "wrist_flex", "wrist_roll", "gripper"],
        q: Float32Array.from(q.flat()),
        cmd: cmd ? Float32Array.from(cmd.flat()) : undefined,
        scene: [],
    })
    const run = (rec: Recording) => analyze(rec, SO101).incidents

    it("a smooth stop is not a sudden stop", () => {
        const q = Array.from({ length: 150 }, (_, f) => {
            const s = Math.min(1, f / 100)
            const m = s * s * s * (10 - 15 * s + 6 * s * s)
            return [-0.8 + 1.6 * m, -0.9, 0.6, 1.0, 0, 0.5]
        })
        expect(run(make(q)).filter((i) => i.rule === "sudden_stop")).toHaveLength(0)
    })

    it("catches a joint that jumps", () => {
        const q = Array.from({ length: 100 }, (_, f) => [f > 50 ? 0.4 : 0, -0.9, 0.6, 1.0, 0, 0.5])
        const hits = run(make(q)).filter((i) => i.rule === "speed_spike")
        expect(hits).toHaveLength(1)
        expect(hits[0].joint).toBe("shoulder_pan")
        expect(hits[0].t).toBeCloseTo(50 / 50, 1)
    })

    it("catches a joint that falls behind its command", () => {
        const q = Array.from({ length: 100 }, () => [0, -0.9, 0.6, 1.0, 0, 0.5])
        const cmd = q.map((row, f) => (f >= 30 && f < 70 ? [0, -0.9, 0.6 + THRESHOLDS.trackingError + 0.1, 1.0, 0, 0.5] : row))
        const hits = run(make(q, 50, cmd)).filter((i) => i.rule === "tracking_error")
        expect(hits).toHaveLength(1)
        expect(hits[0].joint).toBe("elbow_flex")
    })

    it("ignores an arm parked against its stops", () => {
        const q = Array.from({ length: 100 }, () => [0, -1.74, 1.68, 1.0, 0, 0])
        expect(run(make(q)).filter((i) => i.rule === "joint_limit")).toHaveLength(0)
    })

    it("does not flag the grippers for hitting their stops", () => {
        const q = Array.from({ length: 100 }, (_, f) => [0, -0.9, 0.6, 1.0, 0, f > 20 && f < 80 ? 1.745 : 0.5])
        expect(detect({ rec: make(q), ee: [], probes: [], limits: { gripper: [-0.17, 1.745] }, grippers: [] })).toHaveLength(0)
    })
})

describe("LeRobot parquet", () => {
    it("reads the ALOHA sample into two arms of seven joints", async () => {
        const info = JSON.parse(fs.readFileSync("public/samples/aloha_sim_transfer_cube_human/info.json", "utf8"))
        const file = await readLeRobot(buf("public/samples/aloha_sim_transfer_cube_human/data.parquet"), "aloha", info)
        const rec = lerobotEpisode(file, 3)
        expect(rec.robot).toBe("aloha")
        expect(rec.joints).toHaveLength(14)
        expect(rec.t.length).toBe(400)
        expect(rec.episodes!.length).toBeGreaterThan(10)
        const a = analyze(rec, ALOHA)
        expect(a.ee).toHaveLength(2)
        // The arms stand on the table: grippers stay above it and inside reach.
        for (const e of a.ee) for (let f = 0; f < 400; f++) expect(Math.abs(e.pos[f * 3])).toBeLessThan(1)
    })
})

describe("CDR", () => {
    it("round-trips a JointState", () => {
        const m = { sec: 12, nsec: 345, name: ["a", "bb", "ccc"], position: [1.5, -2.25, 3] }
        const back = readJointState(writeJointState(m))
        expect(back.sec).toBe(12)
        expect(back.nsec).toBe(345)
        expect(back.name).toEqual(m.name)
        expect(Array.from(back.position)).toEqual(m.position)
    })
})

describe("motion lab presets", () => {
    const rules = (id: string) => {
        const p = PRESETS.find((x) => x.id === id)!
        return new Set(analyze(plan(p.setup), SO101).incidents.map((i) => i.rule))
    }
    it("the calm pick and place passes every rule", () => expect(rules("clean").size).toBe(0))
    it("the rushed carry trips the speed check", () => expect(rules("rushed").has("speed_spike")).toBe(true))
    it("the post in the way is a near collision", () => expect([...rules("fixture")]).toEqual(["near_collision"]))
    it("the e-stop is a sudden stop", () => expect([...rules("estop")]).toEqual(["sudden_stop"]))
    it("a planned motion survives the trip through MCAP", async () => {
        const rec = plan(PRESETS[2].setup)
        const back = readMcap(await toMcap(rec), "lab.mcap")
        expect(back.robot).toBe("so101")
        expect(back.t.length).toBe(rec.t.length)
        expect(back.scene.some((b) => b.kind === "obstacle")).toBe(true)
    })
})
