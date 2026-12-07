// Just enough CDR (the ROS 2 wire format) to read the messages a replay needs.
// Layout: 4-byte encapsulation header, then fields aligned to their own size, relative to byte 4.

export class CdrReader {
    private view: DataView
    private off = 4
    private le: boolean
    constructor(private buf: Uint8Array) {
        this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
        // Encapsulation kind: odd = little endian (CDR_LE = 1, PL_CDR_LE = 3, CDR2_LE = 7...).
        this.le = (buf[1] & 1) === 1
    }
    private align(n: number) {
        const r = (this.off - 4) % n
        if (r) this.off += n - r
    }
    int32() {
        this.align(4)
        const v = this.view.getInt32(this.off, this.le)
        this.off += 4
        return v
    }
    uint32() {
        this.align(4)
        const v = this.view.getUint32(this.off, this.le)
        this.off += 4
        return v
    }
    float64() {
        this.align(8)
        const v = this.view.getFloat64(this.off, this.le)
        this.off += 8
        return v
    }
    string() {
        const n = this.uint32()
        const s = new TextDecoder().decode(this.buf.subarray(this.off, this.off + Math.max(0, n - 1)))
        this.off += n
        return s
    }
    stringSeq() {
        const n = this.uint32()
        const out: string[] = []
        for (let i = 0; i < n; i++) out.push(this.string())
        return out
    }
    float64Seq() {
        const n = this.uint32()
        const out = new Float64Array(n)
        for (let i = 0; i < n; i++) out[i] = this.float64()
        return out
    }
}

export class CdrWriter {
    private bytes: number[] = [0, 1, 0, 0]
    private align(n: number) {
        while ((this.bytes.length - 4) % n) this.bytes.push(0)
    }
    private push(n: number, set: (v: DataView) => void) {
        const b = new Uint8Array(n)
        set(new DataView(b.buffer))
        this.bytes.push(...b)
    }
    int32(v: number) {
        this.align(4)
        this.push(4, (d) => d.setInt32(0, v, true))
    }
    uint32(v: number) {
        this.align(4)
        this.push(4, (d) => d.setUint32(0, v, true))
    }
    float64(v: number) {
        this.align(8)
        this.push(8, (d) => d.setFloat64(0, v, true))
    }
    string(s: string) {
        const b = new TextEncoder().encode(s)
        this.uint32(b.length + 1)
        this.bytes.push(...b, 0)
    }
    stringSeq(a: string[]) {
        this.uint32(a.length)
        a.forEach((s) => this.string(s))
    }
    float64Seq(a: ArrayLike<number>) {
        this.uint32(a.length)
        for (let i = 0; i < a.length; i++) this.float64(a[i])
    }
    done() {
        return new Uint8Array(this.bytes)
    }
}

export type JointState = { sec: number; nsec: number; name: string[]; position: ArrayLike<number> }

/** sensor_msgs/msg/JointState */
export function readJointState(buf: Uint8Array): JointState {
    const r = new CdrReader(buf)
    const sec = r.int32()
    const nsec = r.uint32()
    r.string() // frame_id
    const name = r.stringSeq()
    const position = r.float64Seq()
    return { sec, nsec, name, position }
}

export function writeJointState(m: JointState) {
    const w = new CdrWriter()
    w.int32(m.sec)
    w.uint32(m.nsec)
    w.string("")
    w.stringSeq(m.name)
    w.float64Seq(m.position)
    w.float64Seq([])
    w.float64Seq([])
    return w.done()
}

/** std_msgs/msg/String, used for /robot_description. */
export function readString(buf: Uint8Array) {
    return new CdrReader(buf).string()
}
