// A small URDF reader and forward kinematics, with no DOM, so it runs in the worker and in tests.
// The 3D view uses urdf-loader for meshes; this is only the skeleton the rules need.
import { XMLParser } from "fast-xml-parser"
import { Euler, Matrix4, Quaternion, Vector3 } from "three"

export type KinJoint = {
    name: string
    type: string
    parent: string
    child: string
    origin: Matrix4
    axis: Vector3
    lower: number
    upper: number
    mimic?: { joint: string; multiplier: number; offset: number }
}

export type Kin = {
    root: string
    joints: Map<string, KinJoint>
    /** child link -> the joint that moves it */
    jointOf: Map<string, KinJoint>
    children: Map<string, KinJoint[]>
    links: string[]
}

const num = (s: string | undefined, d = 0) => (s === undefined || s === "" ? d : Number(s))
const vec = (s: string | undefined, d: [number, number, number]) => (s ? (s.trim().split(/\s+/).map(Number) as [number, number, number]) : d)

export function parseUrdf(text: string): Kin {
    const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "", isArray: (_n, path) => path === "robot.joint" || path === "robot.link" }).parse(text)
    const robot = xml.robot
    if (!robot) throw new Error("This doesn't look like a URDF: there is no <robot> element.")
    const joints = new Map<string, KinJoint>()
    const jointOf = new Map<string, KinJoint>()
    const children = new Map<string, KinJoint[]>()
    for (const j of robot.joint ?? []) {
        if (!j.parent || !j.child) continue
        const xyz = vec(j.origin?.xyz, [0, 0, 0])
        const rpy = vec(j.origin?.rpy, [0, 0, 0])
        const origin = new Matrix4().compose(new Vector3(...xyz), new Quaternion().setFromEuler(new Euler(rpy[0], rpy[1], rpy[2], "ZYX")), new Vector3(1, 1, 1))
        const kj: KinJoint = {
            name: j.name,
            type: j.type,
            parent: j.parent.link,
            child: j.child.link,
            origin,
            axis: new Vector3(...vec(j.axis?.xyz, [1, 0, 0])).normalize(),
            lower: num(j.limit?.lower, j.type === "continuous" ? -Math.PI : 0),
            upper: num(j.limit?.upper, j.type === "continuous" ? Math.PI : 0),
            mimic: j.mimic ? { joint: j.mimic.joint, multiplier: num(j.mimic.multiplier, 1), offset: num(j.mimic.offset, 0) } : undefined,
        }
        joints.set(kj.name, kj)
        jointOf.set(kj.child, kj)
        const c = children.get(kj.parent) ?? []
        c.push(kj)
        children.set(kj.parent, c)
    }
    const links: string[] = (robot.link ?? []).map((l: { name: string }) => l.name)
    const root = links.find((l) => !jointOf.has(l)) ?? links[0]
    return { root, joints, jointOf, children, links }
}

/** Joints that actually move (not fixed, not mimics). */
export function movable(k: Kin) {
    return [...k.joints.values()].filter((j) => j.type !== "fixed" && !j.mimic)
}

/** Links with nothing attached below them: the tips of the robot. */
export function leaves(k: Kin) {
    return k.links.filter((l) => !(k.children.get(l)?.length))
}

const _m = new Matrix4()
const _q = new Quaternion()

/** World transform of one link for a given set of joint values. */
export function linkPose(k: Kin, link: string, values: Record<string, number>, out = new Matrix4()) {
    const chain: KinJoint[] = []
    let l = link
    for (let guard = 0; guard < 256; guard++) {
        const j = k.jointOf.get(l)
        if (!j) break
        chain.push(j)
        l = j.parent
    }
    out.identity()
    for (let i = chain.length - 1; i >= 0; i--) {
        const j = chain[i]
        out.multiply(j.origin)
        let v = values[j.name] ?? 0
        if (j.mimic) v = (values[j.mimic.joint] ?? 0) * j.mimic.multiplier + j.mimic.offset
        if (j.type === "revolute" || j.type === "continuous") out.multiply(_m.makeRotationFromQuaternion(_q.setFromAxisAngle(j.axis, v)))
        else if (j.type === "prismatic") out.multiply(_m.makeTranslation(j.axis.x * v, j.axis.y * v, j.axis.z * v))
    }
    return out
}

/** Track a point fixed to a link through a whole recording. Returns frame-major xyz. */
export function track(k: Kin, link: string, offset: [number, number, number], joints: string[], q: Float32Array, frames: number) {
    const out = new Float32Array(frames * 3)
    const values: Record<string, number> = {}
    const m = new Matrix4()
    const p = new Vector3()
    const n = joints.length
    for (let f = 0; f < frames; f++) {
        for (let j = 0; j < n; j++) values[joints[j]] = q[f * n + j]
        linkPose(k, link, values, m)
        p.set(...offset).applyMatrix4(m)
        out[f * 3] = p.x
        out[f * 3 + 1] = p.y
        out[f * 3 + 2] = p.z
    }
    return out
}
