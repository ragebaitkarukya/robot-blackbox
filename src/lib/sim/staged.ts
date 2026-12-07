// A scripted SO-101 session with four failures staged on purpose, so the incident rules can be
// checked against moments we know. The arm picks up a cube, carries it past a fixture, sets it
// down, then is driven into trouble:
//
//   ~3.0 s  the gripper fires while the cube is still 5 cm below it            (early_close)
//   ~7 s    the carry passes 1.5 cm from the fixture                            (near_collision)
//   ~9.8 s  the wrist is curled to within a degree of its hard stop and held    (joint_limit)
//   12.0 s  a fast sweep freezes mid-move, like an e-stop                       (sudden_stop)
import { Vector3 } from "three"
import { linkPose, parseUrdf } from "../kin"
import type { Box, Recording, RuleId } from "../types"

const JOINTS = ["shoulder_pan", "shoulder_lift", "elbow_flex", "wrist_flex", "wrist_roll", "gripper"]
type Pose = [number, number, number, number, number]

const HOME: Pose = [0, -1.6, 0.6, 0.6, 0]
const ABOVE: Pose = [0.35, -0.29, 0.35, 1.2, 0]
const GRASP: Pose = [0.35, 0.19, 0.17, 1.2, 0]
const LIFT: Pose = [0.35, -0.96, 0.57, 1.2, 0]
const CARRY: Pose = [-0.55, -0.96, 0.57, 1.2, 0]
const DROP: Pose = [-0.55, 0.12, 0.25, 1.2, 0]
const CURL: Pose = [-0.3, -1.25, 1.05, 1.645, 0]
const SWEEP_A: Pose = [-0.8, -1.55, 0.65, 0.7, 0]
const SWEEP_B: Pose = [1.1, -1.55, 0.65, 0.7, 0]

/** Arm keyframes: [time, pose]. Motion between keys follows a minimum-jerk curve. */
const ARM: [number, Pose][] = [
    [0, HOME],
    [0.8, HOME],
    [2.6, ABOVE],
    [4.4, GRASP],
    [4.9, GRASP],
    [6.0, LIFT],
    [8.0, CARRY],
    [8.9, DROP],
    [9.2, DROP],
    [9.9, CURL],
    [10.5, CURL],
    [11.3, SWEEP_A],
    [12.9, SWEEP_B],
]
/** Gripper keyframes in radians (0 shut, 1.2 wide open). */
const GRIP: [number, number][] = [
    [0, 0.1],
    [0.9, 0.1],
    [2.2, 1.0],
    [3.0, 1.0],
    [3.25, 0.05], // fires early, on nothing
    [3.5, 0.05],
    [3.8, 1.0],
    [4.4, 1.0],
    [4.75, 0.28], // the real grasp, closing on the cube
    [8.9, 0.28],
    [9.2, 1.0],
    [14, 1.0],
]
export const STOP_AT = 12.0
export const DURATION = 14
export const HZ = 50
const CUBE = 0.03

const minJerk = (s: number) => s * s * s * (10 - 15 * s + 6 * s * s)

function at<T extends number[] | number>(keys: [number, T][], t: number): T {
    if (t <= keys[0][0]) return keys[0][1]
    for (let i = 1; i < keys.length; i++) {
        const [t1, b] = keys[i]
        if (t <= t1) {
            const [t0, a] = keys[i - 1]
            const s = minJerk((t - t0) / (t1 - t0))
            if (typeof a === "number") return (a + ((b as number) - a) * s) as T
            return (a as number[]).map((v, k) => v + ((b as number[])[k] - v) * s) as T
        }
    }
    return keys[keys.length - 1][1]
}

function rng(seed: number) {
    return () => {
        seed |= 0
        seed = (seed + 0x6d2b79f5) | 0
        let r = Math.imul(seed ^ (seed >>> 15), 1 | seed)
        r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
        return ((r ^ (r >>> 14)) >>> 0) / 4294967296
    }
}

export function staged(urdf: string): Recording {
    const kin = parseUrdf(urdf)
    const frames = DURATION * HZ
    const n = JOINTS.length
    const t = new Float64Array(frames)
    const q = new Float32Array(frames * n)
    const rand = rng(7)
    const ee = new Float32Array(frames * 3)
    const v = new Vector3()

    for (let f = 0; f < frames; f++) {
        const time = f / HZ
        t[f] = time
        const tt = Math.min(time, STOP_AT) // everything freezes at the stop
        const arm = at(ARM, tt) as number[]
        const g = at(GRIP, tt) as number
        const row = [...arm, g]
        for (let j = 0; j < n; j++) q[f * n + j] = row[j] + (rand() - 0.5) * 0.002 // encoder noise
        const values = Object.fromEntries(JOINTS.map((name, j) => [name, q[f * n + j]]))
        v.set(0, 0, 0).applyMatrix4(linkPose(kin, "gripper_frame_link", values))
        ee.set([v.x, v.y, v.z], f * 3)
    }

    // The cube sits where the gripper closes at 4.75 s, rides along until it opens at ~8.8 s, then drops to the table.
    const grasp = Math.round(4.6 * HZ)
    const release = Math.round(8.95 * HZ)
    const cube0: [number, number, number] = [ee[grasp * 3], ee[grasp * 3 + 1], CUBE / 2]
    const target = new Float32Array(frames * 3)
    for (let f = 0; f < frames; f++) {
        if (f < grasp) target.set(cube0, f * 3)
        else if (f < release) target.set([ee[f * 3], ee[f * 3 + 1], Math.max(CUBE / 2, ee[f * 3 + 2])], f * 3)
        else target.set([ee[release * 3], ee[release * 3 + 1], CUBE / 2], f * 3)
    }

    // The fixture: a post placed just outside the carry arc, so the closest pass is 1.5 cm.
    const carry0 = Math.round(6.0 * HZ)
    const carry1 = Math.round(8.0 * HZ)
    const mid = Math.round((carry0 + carry1) / 2)
    const px = ee[mid * 3], py = ee[mid * 3 + 1]
    const r = Math.hypot(px, py)
    const ux = px / r, uy = py / r
    const half = 0.025
    const height = 0.16
    const place = (gap: number): Box => ({
        name: "Fixture",
        kind: "obstacle",
        center: [ux * (r + gap + half), uy * (r + gap + half), height / 2],
        size: [half * 2, half * 2, height],
    })
    // The post is axis-aligned, so nudge it until the closest approach is exactly what we want.
    let gap = 0.015
    for (let i = 0; i < 20; i++) {
        const d = closest(place(gap), ee, carry0, carry1)
        gap += 0.015 - d
    }
    const fixture = place(gap)

    const scene: Box[] = [
        { name: "Table", kind: "table", center: [0.15, 0, -0.01], size: [0.9, 0.9, 0.02] },
        fixture,
        { name: "Cube", kind: "target", center: cube0, size: [CUBE, CUBE, CUBE] },
    ]

    const nearT = closestTime(fixture, ee, carry0, carry1) / HZ
    const truth: { rule: RuleId; t: number }[] = [
        { rule: "early_close", t: 3.0 },
        { rule: "near_collision", t: nearT },
        { rule: "joint_limit", t: 9.8 },
        { rule: "sudden_stop", t: STOP_AT },
    ]

    return {
        id: "staged-so101",
        title: "Staged failures",
        source: "Scripted SO-101 session · four failures on purpose",
        task: "Pick up the cube, carry it past the fixture, put it down.",
        robot: "so101",
        hz: HZ,
        t,
        joints: JOINTS,
        q,
        scene,
        target,
        truth,
    }
}

export function boxDistance(b: Box, x: number, y: number, z: number) {
    const dx = Math.max(Math.abs(x - b.center[0]) - b.size[0] / 2, 0)
    const dy = Math.max(Math.abs(y - b.center[1]) - b.size[1] / 2, 0)
    const dz = Math.max(Math.abs(z - b.center[2]) - b.size[2] / 2, 0)
    return Math.hypot(dx, dy, dz)
}

function closest(b: Box, p: Float32Array, f0: number, f1: number) {
    let d = Infinity
    for (let f = f0; f <= f1; f++) d = Math.min(d, boxDistance(b, p[f * 3], p[f * 3 + 1], p[f * 3 + 2]))
    return d
}
function closestTime(b: Box, p: Float32Array, f0: number, f1: number) {
    let d = Infinity
    let best = f0
    for (let f = f0; f <= f1; f++) {
        const x = boxDistance(b, p[f * 3], p[f * 3 + 1], p[f * 3 + 2])
        if (x < d) {
            d = x
            best = f
        }
    }
    return best
}
