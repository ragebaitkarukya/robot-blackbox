// Shrinks STL meshes so the robot models load fast in a browser.
// usage: node scripts/decimate.mjs <in.stl> <out.stl> [triangles]
import fs from "node:fs"
import { MeshoptSimplifier } from "meshoptimizer"

const [, , src, dst, want = "2600"] = process.argv
const buf = fs.readFileSync(src)

function readStl(b) {
    const n = b.readUInt32LE(80)
    if (84 + n * 50 === b.length) {
        const p = new Float32Array(n * 9)
        for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) p[i * 9 + k] = b.readFloatLE(84 + i * 50 + 12 + k * 4)
        return p
    }
    const txt = b.toString("utf8")
    const v = [...txt.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].flatMap((m) => [+m[1], +m[2], +m[3]])
    return new Float32Array(v)
}

const raw = readStl(buf)
// Weld identical corners so the simplifier sees one connected surface.
const key = new Map()
const pos = []
const idx = new Uint32Array(raw.length / 3)
for (let i = 0; i < raw.length / 3; i++) {
    const x = raw[i * 3], y = raw[i * 3 + 1], z = raw[i * 3 + 2]
    const k = `${x.toFixed(5)},${y.toFixed(5)},${z.toFixed(5)}`
    let j = key.get(k)
    if (j === undefined) {
        j = pos.length / 3
        key.set(k, j)
        pos.push(x, y, z)
    }
    idx[i] = j
}
await MeshoptSimplifier.ready
const P = new Float32Array(pos)
const target = Math.min(idx.length, Number(want) * 3)
let [out] = MeshoptSimplifier.simplify(idx, P, 3, target, 0.02, ["LockBorder"])
if (out.length > target * 1.5) [out] = MeshoptSimplifier.simplifySloppy(idx, P, 3, null, target, 0.05)

const tris = out.length / 3
const o = Buffer.alloc(84 + tris * 50)
o.write("decimated", 0)
o.writeUInt32LE(tris, 80)
for (let t = 0; t < tris; t++) {
    const a = out[t * 3], b = out[t * 3 + 1], c = out[t * 3 + 2]
    const A = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], B = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], C = [P[c * 3], P[c * 3 + 1], P[c * 3 + 2]]
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]]
    let nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0]
    const l = Math.hypot(nx, ny, nz) || 1
    const base = 84 + t * 50
    ;[nx / l, ny / l, nz / l, ...A, ...B, ...C].forEach((f, k) => o.writeFloatLE(f, base + k * 4))
}
fs.writeFileSync(dst, o)
console.log(`${src.split("/").pop()}: ${raw.length / 9} -> ${tris} triangles, ${(o.length / 1024).toFixed(0)} KB`)
