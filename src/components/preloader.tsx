"use client"
// The loader is the arm homing. A robot that powers on moves from wherever it is to a known pose
// before it does anything else; here the logo's arm unfolds into its rest pose exactly as far as
// the real loading has got. A faint outline shows the pose it is heading for. When everything is
// in, the gripper tip lights up and the sheet lifts away.
import { useEffect, useRef } from "react"
import gsap from "gsap"
import { ARM } from "./logo"

export type LoadStep = { label: string; weight: number; frac: number }

const TICKS = 41
const [BX, BY] = ARM.base
const L1 = Math.hypot(ARM.elbow[0] - BX, ARM.elbow[1] - BY)
const L2 = Math.hypot(ARM.tip[0] - ARM.elbow[0], ARM.tip[1] - ARM.elbow[1])
const A1 = Math.atan2(ARM.elbow[1] - BY, ARM.elbow[0] - BX)
const A2 = Math.atan2(ARM.tip[1] - ARM.elbow[1], ARM.tip[0] - ARM.elbow[0])
// Folded: the upper arm leans back, the forearm tucked down along it.
const A1_START = A1 - 1.1
const A2_START = A1_START + Math.PI - 0.45

const smooth = (x: number) => x * x * (3 - 2 * x)
const pose = (p: number) => {
    const e = smooth(Math.min(1, Math.max(0, p)))
    const a1 = A1_START + (A1 - A1_START) * e
    const a2 = A2_START + (A2 - A2_START) * e
    const ex = BX + Math.cos(a1) * L1
    const ey = BY + Math.sin(a1) * L1
    return { ex, ey, tx: ex + Math.cos(a2) * L2, ty: ey + Math.sin(a2) * L2 }
}

export default function Preloader({ steps, onOpen, onDone }: { steps: LoadStep[]; onOpen: () => void; onDone: () => void }) {
    const root = useRef<HTMLDivElement>(null)
    const link = useRef<SVGPathElement>(null)
    const elbow = useRef<SVGCircleElement>(null)
    const tip = useRef<SVGCircleElement>(null)
    const num = useRef<HTMLSpanElement>(null)
    const scale = useRef<HTMLDivElement>(null)
    const shown = useRef(0)
    const left = useRef(false)

    const total = steps.reduce((s, x) => s + x.weight, 0)
    const progress = steps.reduce((s, x) => s + x.weight * Math.min(1, x.frac), 0) / total
    const allDone = steps.every((s) => s.frac >= 1)
    const current = allDone ? "Ready" : steps.find((s) => s.frac < 1)!.label

    const paint = () => {
        const p = shown.current
        const { ex, ey, tx, ty } = pose(p)
        link.current?.setAttribute("d", `M${BX} ${BY}L${ex} ${ey}L${tx} ${ty}`)
        elbow.current?.setAttribute("cx", String(ex))
        elbow.current?.setAttribute("cy", String(ey))
        tip.current?.setAttribute("cx", String(tx))
        tip.current?.setAttribute("cy", String(ty))
        if (num.current) num.current.textContent = String(Math.round(p * 100)).padStart(3, " ")
        const lit = Math.round(p * (TICKS - 1))
        scale.current?.querySelectorAll<HTMLElement>("[data-tick]").forEach((t, i) => t.toggleAttribute("data-on", i <= lit))
    }

    const leave = () => {
        if (left.current || !root.current) return
        left.current = true
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        const q = gsap.utils.selector(root)
        if (reduce) {
            onOpen()
            gsap.to(root.current, { opacity: 0, duration: 0.3, onComplete: onDone })
            return
        }
        gsap.timeline({ onComplete: onDone })
            // Homed: the gripper tip lights up.
            .to(q("[data-tip]"), { attr: { r: 2.9 }, fill: "#3157ff", stroke: "#3157ff", duration: 0.35, ease: "power2.out" }, 0)
            .to(q("[data-meta]"), { opacity: 0, y: -6, duration: 0.3, ease: "power2.in", stagger: 0.04 }, 0.45)
            .to(q("[data-arm]"), { y: -12, opacity: 0, duration: 0.45, ease: "power2.in" }, 0.55)
            .add(onOpen, 0.75)
            // The sheet lifts off the page like a dust cover.
            .to(root.current, { clipPath: "inset(0% 0% 100% 0%)", duration: 0.9, ease: "expo.inOut" }, 0.7)
    }

    // One loop eases the pose toward the real progress, and lifts the sheet once it's home.
    const target = useRef({ progress, allDone })
    target.current = { progress, allDone }
    useEffect(() => {
        paint()
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        gsap.from(gsap.utils.selector(root)("[data-in]"), { opacity: 0, y: reduce ? 0 : 8, duration: 0.6, ease: "power3.out", stagger: 0.07 })
        let raf = 0
        let last = performance.now()
        const start = last
        const loop = (now: number) => {
            raf = requestAnimationFrame(loop)
            const dt = Math.min(0.5, (now - last) / 1000)
            last = now
            if (left.current || now - start < 250) return
            const goal = target.current.progress
            shown.current += (goal - shown.current) * (1 - Math.exp(-dt * (reduce ? 30 : 4.5)))
            if (goal - shown.current < 0.003) shown.current = goal
            paint()
            if (target.current.allDone && shown.current >= 0.999) leave()
        }
        raf = requestAnimationFrame(loop)
        return () => cancelAnimationFrame(raf)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const home = pose(1)
    return (
        <div
            ref={root}
            className="fixed inset-0 z-[80] grid place-items-center bg-bg"
            style={{ clipPath: "inset(0% 0% 0% 0%)" }}
            role="status"
            aria-live="polite"
            aria-label={`Loading Black Box: ${current}`}
        >
            <div className="flex flex-col items-center">
                <svg data-arm data-in viewBox="4 4 24 24" className="block size-[min(168px,42vw)] overflow-visible" fill="none" aria-hidden>
                    {/* The pose it is homing to. */}
                    <path d={`M${BX} ${BY}L${home.ex} ${home.ey}L${home.tx} ${home.ty}`} stroke="var(--line-2)" strokeWidth="0.35" strokeDasharray="0.6 0.8" strokeLinecap="round" />
                    <circle cx={home.tx} cy={home.ty} r="2.9" stroke="var(--line-2)" strokeWidth="0.35" strokeDasharray="0.6 0.8" />
                    {/* Base plate. */}
                    <path d={`M${BX - 4.5} ${BY + 3.4}H${BX + 4.5}`} stroke="var(--color-ink)" strokeWidth="0.7" strokeLinecap="round" />
                    <path ref={link} stroke="var(--color-ink)" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx={BX} cy={BY} r="1.5" fill="var(--color-bg)" stroke="var(--color-ink)" strokeWidth="0.8" />
                    <circle ref={elbow} r="1.35" fill="var(--color-bg)" stroke="var(--color-ink)" strokeWidth="0.8" />
                    <circle ref={tip} data-tip r="1.7" fill="#efeeea" stroke="#151619" strokeWidth="0.8" />
                </svg>
                <div className="mt-10 w-[min(264px,70vw)]">
                    <div data-meta data-in className="flex items-baseline justify-between gap-6 font-mono text-[12px]">
                        <span className="text-ink-2">{current}</span>
                        <span className="num text-ink">
                            <span ref={num}>{"  0"}</span>
                            <span className="text-muted">%</span>
                        </span>
                    </div>
                    <div ref={scale} data-meta data-in className="mt-3 flex h-3 items-end justify-between" aria-hidden>
                        {Array.from({ length: TICKS }, (_, i) => (
                            <span
                                key={i}
                                data-tick
                                className={`w-px bg-[var(--line-2)] transition-colors duration-150 data-[on]:bg-ink ${i % 10 === 0 ? "h-3" : i % 5 === 0 ? "h-2" : "h-1.5"}`}
                            />
                        ))}
                    </div>
                </div>
            </div>
        </div>
    )
}
