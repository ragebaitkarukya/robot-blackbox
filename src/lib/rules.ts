// The incident rules. Each one is a plain check with numbers you can read, not a model:
// if the black box flags a moment, the card says exactly which threshold was crossed and by how much.
import { jointLabel, type Gripper } from "./robots"
import { boxDistance } from "./sim/staged"
import type { Incident, Recording, RuleId, Vec3 } from "./types"

export type Track = { name: string; link: string; pos: Float32Array }

export type RuleInput = {
    rec: Recording
    ee: Track[]
    /** Extra points on the arm checked for clearance (wrists). */
    probes: Track[]
    limits: Record<string, [number, number]>
    grippers: Gripper[]
}

/** Every threshold in one place, so the UI can print them next to the rule. */
export const THRESHOLDS = {
    jointLimitMargin: 0.035, // rad (2°) from the hard stop
    jointLimitMinTime: 0.15, // s
    speedSpike: 4.5, // rad/s on an arm joint
    stopFrom: 0.18, // m/s
    stopTo: 0.03, // m/s
    stopWithin: 0.1, // s
    stopDecel: 4, // m/s², a planned stop rarely brakes harder than about half this
    clearance: 0.03, // m
    closeFar: 0.03, // m from the object when the gripper starts to close
    closeMoving: 0.12, // m/s, if we don't know where the object is
    trackingError: 0.3, // rad (17°)
    trackingMinTime: 0.4, // s
}

export const RULES: Record<RuleId, { name: string; how: string }> = {
    joint_limit: {
        name: "Joint at its limit",
        how: `A joint came within ${deg(THRESHOLDS.jointLimitMargin)}° of the end of its travel and stayed there for at least ${THRESHOLDS.jointLimitMinTime} s. Grippers are skipped: they hit their stops on purpose.`,
    },
    speed_spike: {
        name: "Speed spike",
        how: `An arm joint turned faster than ${THRESHOLDS.speedSpike} rad/s (${Math.round(deg(THRESHOLDS.speedSpike))}°/s).`,
    },
    sudden_stop: {
        name: "Sudden stop",
        how: `The gripper was moving faster than ${THRESHOLDS.stopFrom} m/s and was below ${THRESHOLDS.stopTo} m/s within ${THRESHOLDS.stopWithin} s, braking harder than ${THRESHOLDS.stopDecel} m/s².`,
    },
    near_collision: {
        name: "Near collision",
        how: `The gripper or wrist came within ${THRESHOLDS.clearance * 100} cm of something in the scene that isn't the object being picked.`,
    },
    early_close: {
        name: "Gripper fired early",
        how: `The gripper started closing while the object was more than ${THRESHOLDS.closeFar * 100} cm away, or, when the object isn't tracked, while the arm was still moving faster than ${THRESHOLDS.closeMoving} m/s.`,
    },
    tracking_error: {
        name: "Fell behind its command",
        how: `A joint sat more than ${deg(THRESHOLDS.trackingError)}° away from where it was told to be for at least ${THRESHOLDS.trackingMinTime} s.`,
    },
}

function deg(r: number) {
    return Math.round((r * 180) / Math.PI)
}
const fmt = (x: number, d = 1) => x.toFixed(d)
const p3 = (a: Float32Array, f: number): Vec3 => [a[f * 3], a[f * 3 + 1], a[f * 3 + 2]]

/** Runs of frames where `test` holds, merged across short gaps. */
function runs(frames: number, test: (f: number) => boolean, gap: number) {
    const out: [number, number][] = []
    let start = -1
    for (let f = 0; f <= frames; f++) {
        const on = f < frames && test(f)
        if (on && start < 0) start = f
        if (!on && start >= 0) {
            const last = out[out.length - 1]
            if (last && start - last[1] <= gap) last[1] = f - 1
            else out.push([start, f - 1])
            start = -1
        }
    }
    return out
}

/** Speed of a tracked point, smoothed over a few frames so encoder noise doesn't read as motion. */
export function pointSpeed(pos: Float32Array, t: Float64Array, span = 2) {
    const n = t.length
    const s = new Float32Array(n)
    for (let f = 0; f < n; f++) {
        const a = Math.max(0, f - span)
        const b = Math.min(n - 1, f + span)
        const dt = t[b] - t[a]
        s[f] = dt > 0 ? Math.hypot(pos[b * 3] - pos[a * 3], pos[b * 3 + 1] - pos[a * 3 + 1], pos[b * 3 + 2] - pos[a * 3 + 2]) / dt : 0
    }
    return s
}

export type Thresholds = typeof THRESHOLDS

/** Runs every rule. Pass your own thresholds to tune them; leave rules out of `on` to switch them off. */
export function detect(input: RuleInput, th: Thresholds = THRESHOLDS, on?: ReadonlySet<RuleId>): Incident[] {
    const { rec, ee, limits, grippers } = input
    const frames = rec.t.length
    const n = rec.joints.length
    const t = rec.t
    const dtFrames = (s: number) => Math.max(1, Math.round(s * rec.hz))
    const out: Omit<Incident, "id">[] = []
    const gripperJoints = new Set(grippers.map((g) => g.joint))
    const isGripper = (j: string) => gripperJoints.has(j) || /grip|finger/i.test(j)
    const eeForJoint = (j: string) => ee.find((e) => (j.startsWith("left__") ? e.link.startsWith("left__") : j.startsWith("right__") ? e.link.startsWith("right__") : true)) ?? ee[0]

    // 1. Joint at its limit
    rec.joints.forEach((j, ji) => {
        const lim = limits[j]
        if (!lim || isGripper(j)) return
        const [lo, hi] = lim
        if (hi - lo >= 2 * Math.PI - 0.01) return // full-turn joints have no real stop
        const m = th.jointLimitMargin
        for (const [a, b] of runs(frames, (f) => rec.q[f * n + ji] > hi - m || rec.q[f * n + ji] < lo + m, dtFrames(0.1))) {
            if (t[b] - t[a] < th.jointLimitMinTime) continue
            // Arms park against their stops at the start and end of a session. That's rest, not a fault.
            if (a <= dtFrames(0.1) || b >= frames - 1 - dtFrames(0.1)) continue
            let peak = a
            let worst = Infinity
            for (let f = a; f <= b; f++) {
                const v = rec.q[f * n + ji]
                const room = Math.min(hi - v, v - lo)
                if (room < worst) {
                    worst = room
                    peak = f
                }
            }
            const v = rec.q[peak * n + ji]
            const upper = hi - v < v - lo
            const name = jointLabel(j)
            out.push({
                rule: "joint_limit",
                t: t[a],
                t0: t[a],
                t1: t[b],
                severity: worst < 0.01 ? "high" : "medium",
                title: `${cap(name)} ran out of travel`,
                detail: `The ${name} reached ${fmt(deg(v), 0)}°, ${worst <= 0.0005 ? "right at" : `${fmt((worst * 180) / Math.PI)}° short of`} its ${upper ? "upper" : "lower"} stop, and stayed pinned there for ${fmt(t[b] - t[a])} s. With no travel left, the arm can't correct in that direction.`,
                focus: p3(eeForJoint(j).pos, peak),
                joint: j,
            })
        }
    })

    // 2. Speed spike
    rec.joints.forEach((j, ji) => {
        if (isGripper(j)) return
        const speed = (f: number) => {
            const a = Math.max(0, f - 1), b = Math.min(frames - 1, f + 1)
            return Math.abs(rec.q[b * n + ji] - rec.q[a * n + ji]) / Math.max(1e-6, t[b] - t[a])
        }
        for (const [a, b] of runs(frames, (f) => speed(f) > th.speedSpike, dtFrames(0.2))) {
            let peak = a
            for (let f = a; f <= b; f++) if (speed(f) > speed(peak)) peak = f
            const name = jointLabel(j)
            out.push({
                rule: "speed_spike",
                t: t[peak],
                t0: t[a],
                t1: t[b],
                severity: speed(peak) > th.speedSpike * 2 ? "high" : "medium",
                title: `${cap(name)} whipped round`,
                detail: `The ${name} hit ${Math.round(deg(speed(peak)))}°/s. That's quicker than this arm normally moves, and it often points to a bad command, a dropped message or a joint slipping.`,
                focus: p3(eeForJoint(j).pos, peak),
                joint: j,
            })
        }
    })

    // 3. Sudden stop
    for (const e of ee) {
        const s = pointSpeed(e.pos, t, 1)
        const w = dtFrames(th.stopWithin)
        let f = 0
        while (f < frames) {
            if (s[f] >= th.stopFrom) {
                let g = f + 1
                while (g < frames && g - f <= w && s[g] > th.stopTo) g++
                if (g < frames && g - f <= w && s[g] <= th.stopTo && (s[f] - s[g]) / (t[g] - t[f]) >= th.stopDecel) {
                    const top = f
                    const took = t[g] - t[f]
                    out.push({
                        rule: "sudden_stop",
                        t: t[f],
                        t0: t[top],
                        t1: t[g],
                        severity: "high",
                        title: `${e.name} stopped dead`,
                        detail: `It was moving at ${fmt(s[top], 2)} m/s and was standing still ${fmt(took, 2)} s later. A planned stop takes a few tenths of a second; this looks like an emergency stop, a collision or the motors losing power.`,
                        focus: p3(e.pos, f),
                    })
                    f = g + dtFrames(0.5)
                    continue
                }
            }
            f++
        }
    }

    // 4. Near collision
    const obstacles = rec.scene.filter((b) => b.kind === "obstacle")
    if (obstacles.length) {
        for (const pt of [...ee, ...input.probes]) {
            for (const b of obstacles) {
                const d = (f: number) => boxDistance(b, pt.pos[f * 3], pt.pos[f * 3 + 1], pt.pos[f * 3 + 2])
                for (const [a, z] of runs(frames, (f) => d(f) < th.clearance, dtFrames(0.2))) {
                    let peak = a
                    for (let f = a; f <= z; f++) if (d(f) < d(peak)) peak = f
                    const cm = d(peak) * 100
                    out.push({
                        rule: "near_collision",
                        t: t[peak],
                        t0: t[a],
                        t1: t[z],
                        severity: cm < 1 ? "high" : "medium",
                        title: `${pt.name} brushed past the ${b.name.toLowerCase()}`,
                        detail: cm < 0.1
                            ? `The ${pt.name.toLowerCase()} touched the ${b.name.toLowerCase()}.`
                            : `The ${pt.name.toLowerCase()} passed ${fmt(cm)} cm from the ${b.name.toLowerCase()}. Anything under ${th.clearance * 100} cm leaves no room for a small tracking error.`,
                        focus: p3(pt.pos, peak),
                    })
                }
            }
        }
    }

    // 5. Gripper fired early
    for (const g of grippers) {
        const gi = rec.joints.indexOf(g.joint)
        if (gi < 0) continue
        const e = ee.find((x) => x.name === g.ee) ?? ee[0]
        const span = g.open - g.closed
        const frac = (f: number) => (rec.q[f * n + gi] - g.closed) / span
        const speed = pointSpeed(e.pos, t)
        // A closing move: from mostly open to clearly closing, within half a second.
        let f = 1
        while (f < frames) {
            const w = dtFrames(0.5)
            if (frac(f - 1) > 0.6 && f + w < frames && frac(f + w) < 0.45) {
                // The start of the close: the first frame where it begins to drop.
                let s = f
                while (s < f + w && frac(s) > frac(f - 1) - 0.03) s++
                const ex = e.pos[s * 3], ey = e.pos[s * 3 + 1], ez = e.pos[s * 3 + 2]
                if (rec.target) {
                    const tx = rec.target[s * 3], ty = rec.target[s * 3 + 1], tz = rec.target[s * 3 + 2]
                    const d = Math.hypot(ex - tx, ey - ty, ez - tz)
                    if (d > th.closeFar) {
                        // How long until the gripper actually reached the object?
                        let arrive = -1
                        for (let k = s; k < frames; k++) {
                            const dk = Math.hypot(e.pos[k * 3] - rec.target[k * 3], e.pos[k * 3 + 1] - rec.target[k * 3 + 1], e.pos[k * 3 + 2] - rec.target[k * 3 + 2])
                            if (dk < 0.01) {
                                arrive = k
                                break
                            }
                        }
                        out.push({
                            rule: "early_close",
                            t: t[s],
                            t0: t[s],
                            t1: t[Math.min(frames - 1, s + w)],
                            severity: "medium",
                            title: `${e.name} closed on nothing`,
                            detail:
                                arrive > 0
                                    ? `The gripper closed ${fmt(t[arrive] - t[s])} s before the object arrived. It was still ${fmt(d * 100)} cm away, so it shut on empty air.`
                                    : `The gripper closed while the object was still ${fmt(d * 100)} cm away, so it shut on empty air.`,
                            focus: [ex, ey, ez],
                            joint: g.joint,
                        })
                    }
                } else if (speed[s] > th.closeMoving) {
                    out.push({
                        rule: "early_close",
                        t: t[s],
                        t0: t[s],
                        t1: t[Math.min(frames - 1, s + w)],
                        severity: "low",
                        title: `${e.name} closed on the move`,
                        detail: `The gripper started closing while the arm was still moving at ${fmt(speed[s], 2)} m/s. Grasps usually happen once the hand has settled; closing on the move often means the timing is off.`,
                        focus: [ex, ey, ez],
                        joint: g.joint,
                    })
                }
                f = f + w
                continue
            }
            f++
        }
    }

    // 6. Fell behind its command
    if (rec.cmd) {
        const cmd = rec.cmd
        rec.joints.forEach((j, ji) => {
            if (isGripper(j)) return
            const err = (f: number) => Math.abs(cmd[f * n + ji] - rec.q[f * n + ji])
            for (const [a, b] of runs(frames, (f) => err(f) > th.trackingError, dtFrames(0.15))) {
                if (t[b] - t[a] < th.trackingMinTime) continue
                let peak = a
                for (let f = a; f <= b; f++) if (err(f) > err(peak)) peak = f
                const name = jointLabel(j)
                out.push({
                    rule: "tracking_error",
                    t: t[peak],
                    t0: t[a],
                    t1: t[b],
                    severity: err(peak) > th.trackingError * 2 ? "high" : "medium",
                    title: `${cap(name)} couldn't keep up`,
                    detail: `The ${name} was told to be at ${Math.round(deg(cmd[peak * n + ji]))}° but sat at ${Math.round(deg(rec.q[peak * n + ji]))}°, ${Math.round(deg(err(peak)))}° off, for ${fmt(t[b] - t[a])} s. The motor may be overloaded, blocked by something, or tuned too soft.`,
                    focus: p3(eeForJoint(j).pos, peak),
                    joint: j,
                })
            }
        })
    }

    out.sort((a, b) => a.t - b.t)
    return out.filter((x) => !on || on.has(x.rule)).map((x, i) => ({ ...x, id: `${x.rule}-${i}` }))
}

function cap(s: string) {
    return s.charAt(0).toUpperCase() + s.slice(1)
}
