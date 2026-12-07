// The mark: the recorder (a box), the trace it keeps (a flat line with one spike),
// and the moment it found (the dot on the spike).
export function Mark({ size = 24, className = "" }: { size?: number; className?: string }) {
    return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className={className} aria-hidden>
            <rect x="3.5" y="3.5" width="25" height="25" rx="6" stroke="currentColor" strokeWidth="1.8" />
            <path d="M8 19.5h5.2l3-8.5 3 8.5H24" stroke="currentColor" strokeOpacity=".55" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="16.2" cy="11" r="2.6" fill="var(--color-accent, #ff5a1f)" />
        </svg>
    )
}

export function Logo({ size = 22 }: { size?: number }) {
    return (
        <span className="flex items-center gap-2">
            <Mark size={size} />
            <span className="text-[15px] font-medium tracking-[-0.02em]">Black Box</span>
        </span>
    )
}
