// The mark: a two-link arm on a base plate. Base, elbow, and the gripper tip, which is the one point
// the black box flags. Read flat, it is also a trace with a single marked sample.
export const ARM = {
    base: [10.5, 22.5] as const,
    elbow: [13, 11] as const,
    tip: [22, 15.5] as const,
}

export function Mark({ size = 24, className = "", tone = "ink" }: { size?: number; className?: string; tone?: "ink" | "paper" }) {
    // Drawn the way the preloader draws it: standing on a base plate, no tile around it.
    const line = tone === "ink" ? "var(--color-ink, #151619)" : "#f2f1ed"
    const hole = tone === "ink" ? "var(--color-bg, #efeeea)" : "var(--color-night, #141518)"
    const { base, elbow, tip } = ARM
    return (
        <svg width={size} height={size} viewBox="4 4 24 24" fill="none" className={className} aria-hidden>
            <path d={`M${base[0] - 4.5} ${base[1] + 3.4}H${base[0] + 4.5}`} stroke={line} strokeWidth="1.6" strokeLinecap="round" />
            <path d={`M${base} L${elbow} L${tip}`} stroke={line} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx={base[0]} cy={base[1]} r="2.1" fill={hole} stroke={line} strokeWidth="1.5" />
            <circle cx={elbow[0]} cy={elbow[1]} r="1.9" fill={hole} stroke={line} strokeWidth="1.5" />
            <circle cx={tip[0]} cy={tip[1]} r="2.6" fill="var(--color-accent, #3157ff)" />
        </svg>
    )
}

export function Logo({ size = 22, tone }: { size?: number; tone?: "ink" | "paper" }) {
    return (
        <span className="flex items-center gap-2.5">
            <Mark size={size} tone={tone} />
            <span className="text-[15px] font-medium tracking-[-0.01em]">Black Box</span>
        </span>
    )
}
