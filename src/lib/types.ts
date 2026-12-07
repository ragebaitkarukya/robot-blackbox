// Everything the app knows about a recording, in one flat, time-indexed shape.
// Positions are in the robot's own frame (URDF, Z up, metres).

export type Vec3 = [number, number, number]

export type Box = {
    name: string
    /** Axis-aligned, in the robot frame. */
    center: Vec3
    size: Vec3
    kind: "obstacle" | "target" | "table"
}

export type Recording = {
    id: string
    title: string
    /** Where it came from, written for people: "LeRobot · aloha_sim_transfer_cube_human · episode 3". */
    source: string
    task?: string
    /** Known robot id, or "urdf" when the model came from the file itself. */
    robot: string
    /** URDF text, when the recording carried its own robot description. */
    urdf?: string
    hz: number
    /** Seconds from the first frame. */
    t: Float64Array
    /** URDF joint names, one per column of q. */
    joints: string[]
    /** Measured joint positions, frame-major: q[frame * joints.length + j]. */
    q: Float32Array
    /** Commanded joint positions, same layout, when the recording has them. */
    cmd?: Float32Array
    scene: Box[]
    /** Position of the object being handled, frame-major xyz, when known. */
    target?: Float32Array
    /** For multi-episode files: which episodes exist and which one this is. */
    episodes?: { index: number; frames: number; task?: string }[]
    episode?: number
    /** Ground truth for the staged recording: what was broken on purpose, and when. */
    truth?: { rule: RuleId; t: number }[]
}

export type RuleId = "joint_limit" | "speed_spike" | "sudden_stop" | "near_collision" | "early_close" | "tracking_error"

export type Incident = {
    id: string
    rule: RuleId
    /** The moment to look at. */
    t: number
    t0: number
    t1: number
    severity: "high" | "medium" | "low"
    title: string
    /** One or two plain sentences: what happened, with the numbers. */
    detail: string
    /** Where the camera should look, robot frame. */
    focus: Vec3
    joint?: string
}

/** What the worker sends back: the recording plus everything derived from it. */
export type Analysis = {
    rec: Recording
    /** One track per end effector: frame-major xyz in the robot frame. */
    ee: { name: string; link: string; pos: Float32Array }[]
    /** Extra points checked for clearance (wrists), same layout as ee. */
    probes: { name: string; link: string; pos: Float32Array }[]
    incidents: Incident[]
    limits: Record<string, [number, number]>
}
