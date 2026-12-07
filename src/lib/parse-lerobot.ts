// Reads LeRobot datasets (v3 parquet: one row per frame, joint vectors in observation.state / action).
// Units differ by robot, so each known robot gets a small mapping into URDF joint values.
import { parquetReadObjects } from "hyparquet"
import { guessRobot } from "./robots"
import type { Recording } from "./types"

type Info = {
    robot_type?: string
    fps?: number
    features?: Record<string, { names?: string[] | { motors?: string[] } | null }>
}

type Row = Record<string, unknown>

type Mapping = { robot: string; joints: string[]; convert: (v: ArrayLike<number>, out: Float32Array, at: number) => void }

const ALOHA_ARM = ["waist", "shoulder", "elbow", "forearm_roll", "wrist_angle", "wrist_rotate"]
// SO-101 joints in URDF order, with their limits from so101_new_calib.urdf.
const SO101: [string, number, number][] = [
    ["shoulder_pan", -1.91986, 1.91986],
    ["shoulder_lift", -1.74533, 1.74533],
    ["elbow_flex", -1.69, 1.69],
    ["wrist_flex", -1.65806, 1.65806],
    ["wrist_roll", -2.74385, 2.84121],
    ["gripper", -0.174533, 1.74533],
]

function mapping(robot: string): Mapping {
    if (robot === "aloha") {
        const joints = [...ALOHA_ARM.map((j) => `left__${j}`), "left__left_finger", ...ALOHA_ARM.map((j) => `right__${j}`), "right__left_finger"]
        return {
            robot,
            joints,
            // Arm joints are already radians. Grippers are 0 (shut) to 1 (open); the model's fingers slide 2 to 37 mm.
            convert(v, out, at) {
                for (let i = 0; i < 14; i++) {
                    const x = v[i]
                    out[at + i] = i === 6 || i === 13 ? 0.002 + Math.min(1, Math.max(0, x)) * 0.035 : x
                }
            },
        }
    }
    // LeRobot calibrates SO-100/101 joints to -100..100 across their range (gripper 0..100).
    return {
        robot: "so101",
        joints: SO101.map((j) => j[0]),
        convert(v, out, at) {
            for (let i = 0; i < 6; i++) {
                const [, lo, hi] = SO101[i]
                const x = i === 5 ? v[i] / 100 : (v[i] + 100) / 200
                out[at + i] = lo + Math.min(1, Math.max(0, x)) * (hi - lo)
            }
        },
    }
}

function names(info: Info | undefined) {
    const f = info?.features?.["observation.state"]?.names
    if (!f) return []
    return Array.isArray(f) ? f : (f.motors ?? [])
}

export type LeRobotFile = { rows: Row[]; info?: Info; name: string; tasks?: Record<number, string> }

export async function readLeRobot(data: ArrayBuffer, name: string, info?: Info, tasks?: Record<number, string>): Promise<LeRobotFile> {
    const rows = (await parquetReadObjects({ file: data, columns: ["observation.state", "action", "episode_index", "frame_index", "timestamp", "task_index"] })) as Row[]
    if (!rows.length) throw new Error("The parquet file has no rows.")
    if (!rows[0]["observation.state"]) throw new Error("This parquet file has no observation.state column, so it isn't a LeRobot recording we can replay.")
    return { rows, info, name, tasks }
}

export function lerobotEpisode(file: LeRobotFile, episode?: number): Recording {
    const { rows, info } = file
    const width = (rows[0]["observation.state"] as number[]).length
    const robot = guessRobot(names(info)) ?? (info?.robot_type?.includes("aloha") || width === 14 ? "aloha" : width === 6 ? "so101" : null)
    if (!robot) throw new Error(`We don't know this robot yet (${info?.robot_type ?? `${width} joints`}). Supported LeRobot robots: ALOHA and SO-100/101.`)
    const map = mapping(robot)

    const counts = new Map<number, number>()
    const taskOf = new Map<number, number>()
    for (const r of rows) {
        const e = Number(r.episode_index ?? 0)
        counts.set(e, (counts.get(e) ?? 0) + 1)
        if (!taskOf.has(e)) taskOf.set(e, Number(r.task_index ?? 0))
    }
    const episodes = [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([index, frames]) => ({ index, frames, task: file.tasks?.[taskOf.get(index) ?? 0] }))
    const ep = episode ?? episodes[0].index
    const mine = rows.filter((r) => Number(r.episode_index ?? 0) === ep).sort((a, b) => Number(a.frame_index) - Number(b.frame_index))
    const hz = info?.fps ?? 30
    const n = map.joints.length
    const t = new Float64Array(mine.length)
    const q = new Float32Array(mine.length * n)
    const hasCmd = Array.isArray(mine[0]?.action) || ArrayBuffer.isView(mine[0]?.action)
    const cmd = hasCmd ? new Float32Array(mine.length * n) : undefined
    const t0 = Number(mine[0].timestamp ?? 0)
    mine.forEach((r, f) => {
        t[f] = r.timestamp !== undefined ? Number(r.timestamp) - t0 : f / hz
        map.convert(r["observation.state"] as number[], q, f * n)
        if (cmd) map.convert(r.action as number[], cmd, f * n)
    })
    const task = file.tasks?.[taskOf.get(ep) ?? 0]
    return {
        id: `${file.name}#${ep}`,
        title: file.name,
        source: `LeRobot · ${file.name} · episode ${ep}`,
        task,
        robot: map.robot,
        hz,
        t,
        joints: map.joints,
        q,
        cmd,
        scene: [{ name: "Table", kind: "table", center: robot === "aloha" ? [0, 0, -0.01] : [0.15, 0, -0.01], size: robot === "aloha" ? [1.4, 0.9, 0.02] : [0.9, 0.9, 0.02] }],
        episodes,
        episode: ep,
    }
}
