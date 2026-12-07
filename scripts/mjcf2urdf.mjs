// Turns MuJoCo Menagerie's ALOHA model (two ViperX 300 S arms, MJCF) into a URDF that urdf-loader can read.
// Only what the replay needs: links, joints, limits and visual meshes. No inertia, no collision.
// usage: node scripts/mjcf2urdf.mjs <aloha.xml> <out.urdf>
import fs from "node:fs"
import { XMLParser } from "fast-xml-parser"
import { Quaternion, Euler } from "three"

const [, , src, dst] = process.argv
const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "", isArray: (n) => ["body", "geom", "joint", "mesh"].includes(n) }).parse(fs.readFileSync(src, "utf8"))
const root = xml.mujoco

// Joint defaults, copied from the <default> block of aloha.xml.
const CLASS = {
    waist: { type: "revolute", axis: "0 0 1", range: [-3.14158, 3.14158] },
    shoulder: { type: "revolute", axis: "0 1 0", range: [-1.85005, 1.25664] },
    elbow: { type: "revolute", axis: "0 1 0", range: [-1.76278, 1.6057] },
    forearm_roll: { type: "revolute", axis: "1 0 0", range: [-3.14158, 3.14158] },
    wrist_angle: { type: "revolute", axis: "0 1 0", range: [-1.8675, 2.23402] },
    wrist_rotate: { type: "revolute", axis: "1 0 0", range: [-3.14158, 3.14158] },
    left_finger: { type: "prismatic", axis: "0 0 -1", range: [0, 0.041] },
    right_finger: { type: "prismatic", axis: "0 0 -1", range: [0, 0.041] },
}
const scale = Object.fromEntries(root.asset.mesh.map((m) => [m.file.replace(".stl", ""), m.scale ?? "1 1 1"]))

function rpy(el) {
    const q = new Quaternion()
    if (el.quat) {
        const [w, x, y, z] = el.quat.split(/\s+/).map(Number)
        q.set(x, y, z, w).normalize()
    } else if (el.euler) {
        const [a, b, c] = el.euler.split(/\s+/).map(Number)
        q.setFromEuler(new Euler(a, b, c, "XYZ"))
    }
    const e = new Euler().setFromQuaternion(q, "ZYX")
    return [e.x, e.y, e.z].map((v) => +v.toFixed(6)).join(" ")
}
const origin = (el) => `<origin xyz="${el.pos ?? "0 0 0"}" rpy="${rpy(el)}"/>`
const safe = (n) => n.replace("/", "__")

let out = `<?xml version="1.0"?>\n<!-- Converted from MuJoCo Menagerie aloha.xml (BSD-3-Clause, Trossen Robotics). Visual meshes decimated. -->\n<robot name="aloha">\n  <link name="world"/>\n`

function walk(body, parent) {
    const name = safe(body.name)
    out += `  <link name="${name}">\n`
    for (const g of body.geom ?? []) {
        if (g.class !== "visual" || !g.mesh) continue
        out += `    <visual>${origin(g)}<geometry><mesh filename="assets/${g.mesh}.stl" scale="${scale[g.mesh]}"/></geometry></visual>\n`
    }
    out += `  </link>\n`
    const j = body.joint?.[0]
    if (j) {
        const c = CLASS[j.class]
        const mimic = j.class === "right_finger" ? `<mimic joint="${safe(j.name.replace("right_finger", "left_finger"))}" multiplier="1" offset="0"/>` : ""
        out += `  <joint name="${safe(j.name)}" type="${c.type}">${origin(body)}<parent link="${parent}"/><child link="${name}"/><axis xyz="${c.axis}"/><limit lower="${c.range[0]}" upper="${c.range[1]}" effort="10" velocity="10"/>${mimic}</joint>\n`
    } else {
        out += `  <joint name="${name}_fixed" type="fixed">${origin(body)}<parent link="${parent}"/><child link="${name}"/></joint>\n`
    }
    for (const b of body.body ?? []) walk(b, name)
}
for (const b of root.worldbody.body) walk(b, "world")
out += `</robot>\n`
fs.writeFileSync(dst, out)
console.log("wrote", dst, out.length, "bytes")
