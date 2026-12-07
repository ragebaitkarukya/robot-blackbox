import { RULES, THRESHOLDS } from "./rules"
import type { Analysis } from "./types"

export function clock(s: number) {
    const m = Math.floor(s / 60)
    const r = s - m * 60
    return `${String(m).padStart(2, "0")}:${r.toFixed(2).padStart(5, "0")}`
}

export function short(s: number) {
    return `${s.toFixed(1)} s`
}

/** A plain-text incident report anyone can paste into an issue. */
export function report(a: Analysis, link?: string) {
    const r = a.rec
    const end = r.t[r.t.length - 1]
    const lines = [
        `# Black Box report`,
        ``,
        `Recording: ${r.source}`,
        r.task ? `Task: ${r.task}` : "",
        `Length: ${end.toFixed(1)} s at ${r.hz} Hz, ${r.joints.length} joints`,
        link ? `Replay: ${link}` : "",
        ``,
        a.incidents.length ? `## ${a.incidents.length} incident${a.incidents.length === 1 ? "" : "s"}` : `## Nothing flagged`,
        ``,
        ...a.incidents.flatMap((i) => [`### ${clock(i.t)}  ${i.title}`, ``, `${RULES[i.rule].name} (${i.severity}). ${i.detail}`, ``]),
        `## Rules and thresholds`,
        ``,
        ...Object.values(RULES).map((x) => `- **${x.name}.** ${x.how}`),
        ``,
        "```json",
        JSON.stringify(THRESHOLDS, null, 2),
        "```",
    ]
    return lines.filter((l, i, all) => !(l === "" && all[i - 1] === "")).join("\n")
}
