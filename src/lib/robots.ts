// The robots the black box knows by sight. Anything else still works if the recording carries a URDF:
// it's drawn as a skeleton instead of with meshes.

export type Gripper = { joint: string; open: number; closed: number; ee: string }
export type Effector = { name: string; link: string; offset: [number, number, number] }

export type RobotSpec = {
    id: string
    name: string
    urdf: string
    effectors: Effector[]
    grippers: Gripper[]
    /** Links worth checking for clearance, besides the effectors. */
    probes: Effector[]
    /** Where the camera starts, robot frame (Z up). */
    view: { target: [number, number, number]; distance: number; azimuth: number }
    colour: string
}

export const ROBOTS: Record<string, RobotSpec> = {
    so101: {
        id: "so101",
        name: "SO-101 arm",
        urdf: "/robots/so101/so101.urdf",
        effectors: [{ name: "Gripper", link: "gripper_frame_link", offset: [0, 0, 0] }],
        grippers: [{ joint: "gripper", open: 1.2, closed: 0, ee: "Gripper" }],
        probes: [{ name: "Wrist", link: "wrist_link", offset: [0, 0, 0] }],
        view: { target: [0.12, 0, 0.12], distance: 0.95, azimuth: 0.5 },
        colour: "#d9d6cf",
    },
    aloha: {
        id: "aloha",
        name: "ALOHA, two ViperX 300 S arms",
        urdf: "/robots/vx300s/aloha.urdf",
        effectors: [
            { name: "Left gripper", link: "left__gripper_link", offset: [0.13, 0, -0.003] },
            { name: "Right gripper", link: "right__gripper_link", offset: [0.13, 0, -0.003] },
        ],
        grippers: [
            { joint: "left__left_finger", open: 0.037, closed: 0.002, ee: "Left gripper" },
            { joint: "right__left_finger", open: 0.037, closed: 0.002, ee: "Right gripper" },
        ],
        probes: [
            { name: "Left wrist", link: "left__wrist_link", offset: [0, 0, 0] },
            { name: "Right wrist", link: "right__wrist_link", offset: [0, 0, 0] },
        ],
        view: { target: [0, 0, 0.2], distance: 2.1, azimuth: 0.0 },
        colour: "#d9d6cf",
    },
}

/** Human names for joints, so explanations don't read like code. */
export function jointLabel(j: string) {
    const side = j.startsWith("left__") ? "left " : j.startsWith("right__") ? "right " : ""
    const base = j.replace(/^(left|right)__/, "")
    const names: Record<string, string> = {
        shoulder_pan: "shoulder pan",
        shoulder_lift: "shoulder lift",
        elbow_flex: "elbow",
        wrist_flex: "wrist pitch",
        wrist_roll: "wrist roll",
        gripper: "gripper",
        waist: "waist",
        shoulder: "shoulder",
        elbow: "elbow",
        forearm_roll: "forearm roll",
        wrist_angle: "wrist pitch",
        wrist_rotate: "wrist roll",
        left_finger: "gripper",
    }
    return side + (names[base] ?? base.replace(/_/g, " "))
}

/** Guess which known robot a set of joint names belongs to. */
export function guessRobot(names: string[]): string | null {
    const s = new Set(names.map((n) => n.replace(/\.pos$/, "")))
    if (["shoulder_pan", "shoulder_lift", "elbow_flex", "wrist_flex"].every((n) => s.has(n))) return "so101"
    if (["left_waist", "right_waist"].every((n) => s.has(n)) || ["left__waist", "right__waist"].every((n) => s.has(n))) return "aloha"
    return null
}
