// The motion lab's planner: a list of SO-101 poses, each with the time it takes to get there,
// joined by minimum-jerk moves (the same curve the staged recording uses). Optional fixture and
// e-stop let you set up the failures on purpose and watch the rules catch them.
import type { Box, Recording } from "../types"

export const LAB_JOINTS = ["shoulder_pan", "shoulder_lift", "elbow_flex", "wrist_flex", "wrist_roll", "gripper"]
export const LAB_HZ = 50

/** One pose: six joint values in radians, and how many seconds the move into it takes. */
export type Key = { id: number; move: number; q: number[] }
export type Fixture = { on: boolean; x: number; y: number; h: number }
export type LabSetup = { keys: Key[]; fixture: Fixture; estop: number | null }

const minJerk = (s: number) => s * s * s * (10 - 15 * s + 6 * s * s)

/** When each key is reached. */
export function keyTimes(keys: Key[]) {
    const out: number[] = []
    let t = 0
    keys.forEach((k, i) => {
        t += i === 0 ? 0 : k.move
        out.push(t)
    })
    return out
}

export function poseAt(keys: Key[], times: number[], t: number) {
    if (t <= 0 || keys.length === 1) return keys[0].q
    for (let i = 1; i < keys.length; i++) {
        if (t <= times[i]) {
            const s = minJerk((t - times[i - 1]) / Math.max(1e-6, times[i] - times[i - 1]))
            return keys[i - 1].q.map((a, j) => a + (keys[i].q[j] - a) * s)
        }
    }
    return keys[keys.length - 1].q
}

export function plan(setup: LabSetup): Recording {
    const { keys, fixture, estop } = setup
    const times = keyTimes(keys)
    const end = times[times.length - 1] + 0.8 // settle at the last pose
    const frames = Math.max(2, Math.round(end * LAB_HZ))
    const n = LAB_JOINTS.length
    const t = new Float64Array(frames)
    const q = new Float32Array(frames * n)
    for (let f = 0; f < frames; f++) {
        t[f] = f / LAB_HZ
        const pose = poseAt(keys, times, estop !== null ? Math.min(t[f], estop) : t[f])
        q.set(pose, f * n)
    }
    const scene: Box[] = [{ name: "Table", kind: "table", center: [0.15, 0, -0.01], size: [0.9, 0.9, 0.02] }]
    if (fixture.on) scene.push({ name: "Fixture", kind: "obstacle", center: [fixture.x, fixture.y, fixture.h / 2], size: [0.05, 0.05, fixture.h] })
    return {
        id: "lab",
        title: "Motion lab",
        source: "Planned in the motion lab · SO-101",
        task: "A motion you planned.",
        robot: "so101",
        hz: LAB_HZ,
        t,
        joints: LAB_JOINTS,
        q,
        scene,
    }
}

const HOME = [0, -1.6, 0.6, 0.6, 0, 0.1]
const ABOVE = [0.35, -0.29, 0.35, 1.2, 0, 1.0]
const GRASP = [0.35, 0.19, 0.17, 1.2, 0, 1.0]
const SHUT = [0.35, 0.19, 0.17, 1.2, 0, 0.28]
const LIFT = [0.35, -0.96, 0.57, 1.2, 0, 0.28]
const CARRY = [-0.55, -0.96, 0.57, 1.2, 0, 0.28]
const DROP = [-0.55, 0.12, 0.25, 1.2, 0, 0.28]
const OPEN = [-0.55, 0.12, 0.25, 1.2, 0, 1.0]
const BACK = [0, -1.6, 0.6, 0.6, 0, 1.0]

const keys = (list: [number, number[]][]): Key[] => list.map(([move, q], id) => ({ id, move, q: [...q] }))
const noFixture: Fixture = { on: false, x: -0.05, y: 0.2, h: 0.16 }

export const PRESETS: { id: string; name: string; note: string; setup: LabSetup }[] = [
    {
        id: "clean",
        name: "Pick and place",
        note: "A calm pick and place. Nothing should flag.",
        setup: {
            keys: keys([[0, HOME], [1.8, ABOVE], [1.4, GRASP], [0.5, SHUT], [1.1, LIFT], [2.0, CARRY], [1.0, DROP], [0.4, OPEN], [1.6, BACK], [0.5, HOME]]),
            fixture: noFixture,
            estop: null,
        },
    },
    {
        id: "rushed",
        name: "Rushed carry",
        note: "Same task, but the carry takes 0.35 s. Watch the shoulder.",
        setup: {
            keys: keys([[0, HOME], [1.8, ABOVE], [1.4, GRASP], [0.5, SHUT], [1.1, LIFT], [0.35, CARRY], [1.0, DROP], [0.4, OPEN], [1.6, BACK], [0.5, HOME]]),
            fixture: noFixture,
            estop: null,
        },
    },
    {
        id: "fixture",
        name: "Post in the way",
        note: "A fixture sits next to the carry path. Drag it closer and see when it trips.",
        setup: {
            keys: keys([[0, HOME], [1.8, ABOVE], [1.4, GRASP], [0.5, SHUT], [1.1, LIFT], [2.0, CARRY], [1.0, DROP], [0.4, OPEN], [1.6, BACK], [0.5, HOME]]),
            fixture: { on: true, x: 0.262, y: 0.058, h: 0.16 },
            estop: null,
        },
    },
    {
        id: "estop",
        name: "E-stop mid-move",
        note: "Power cut halfway through a fast sweep.",
        setup: {
            keys: keys([[0, HOME], [1.2, [-0.8, -1.55, 0.65, 0.7, 0, 0.1]], [1.4, [1.1, -1.55, 0.65, 0.7, 0, 0.1]], [1.5, HOME]]),
            fixture: noFixture,
            estop: 1.9,
        },
    },
]
