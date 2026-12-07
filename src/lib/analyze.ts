// Turns a recording into what the replay needs: end-effector tracks, joint limits and incidents.
import { leaves, movable, parseUrdf, track, type Kin } from "./kin"
import { ROBOTS, type Effector, type RobotSpec } from "./robots"
import { detect, type Thresholds } from "./rules"
import type { RuleId } from "./types"
import type { Analysis, Recording } from "./types"

export function analyze(rec: Recording, urdf: string): Analysis {
    const kin = parseUrdf(urdf)
    const spec = ROBOTS[rec.robot]
    const frames = rec.t.length
    const effectors = spec?.effectors ?? guessEffectors(kin)
    const probes = spec?.probes ?? []
    const ee = effectors.map((e) => ({ name: e.name, link: e.link, pos: track(kin, e.link, e.offset, rec.joints, rec.q, frames) }))
    const pr = probes.map((e) => ({ name: e.name, link: e.link, pos: track(kin, e.link, e.offset, rec.joints, rec.q, frames) }))
    const limits: Record<string, [number, number]> = {}
    for (const j of movable(kin)) if (j.type !== "continuous" && j.upper > j.lower) limits[j.name] = [j.lower, j.upper]
    const grippers = spec?.grippers ?? []
    const incidents = detect({ rec, ee, probes: pr, limits, grippers })
    return { rec, ee, probes: pr, incidents, limits }
}

/** For an unknown robot, follow the longest chains to their tips. */
function guessEffectors(kin: Kin): Effector[] {
    const depth = (l: string) => {
        let d = 0
        for (let x = l; kin.jointOf.has(x); x = kin.jointOf.get(x)!.parent) if (kin.jointOf.get(x)!.type !== "fixed") d++
        return d
    }
    const tips = leaves(kin)
        .map((l) => ({ l, d: depth(l) }))
        .filter((x) => x.d >= 2)
        .sort((a, b) => b.d - a.d)
    const deepest = tips[0]?.d ?? 0
    return tips
        .filter((x) => x.d >= deepest - 1)
        .slice(0, 2)
        .map((x, i, all) => ({ name: all.length > 1 ? `Tip ${i + 1}` : "Tool", link: x.l, offset: [0, 0, 0] }))
}

export type { RobotSpec }

/** Re-runs the rules on an analysis that's already been built, with other thresholds. */
export function retune(a: Analysis, th?: Thresholds, on?: ReadonlySet<RuleId>) {
    const grippers = ROBOTS[a.rec.robot]?.grippers ?? []
    return detect({ rec: a.rec, ee: a.ee, probes: a.probes, limits: a.limits, grippers }, th, on)
}
