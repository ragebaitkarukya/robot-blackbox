"use client"
// The loader draws the logo. The box outline goes down first; then the trace runs across it,
// exactly as far as the real loading has got. When everything is in, the dot lands on the spike
// (the moment found) and the box opens onto the robot.
import { useEffect, useRef } from "react"
import gsap from "gsap"
import { useGSAP } from "@gsap/react"

gsap.registerPlugin(useGSAP)

export type LoadStep = { label: string; weight: number; frac: number }

const TRACE = "M8 19.5h5.2l3-8.5 3 8.5H24"

export default function Preloader({ steps, onOpen, onDone }: { steps: LoadStep[]; onOpen: () => void; onDone: () => void }) {
    const root = useRef<HTMLDivElement>(null)
    const trace = useRef<SVGPathElement>(null)
    const num = useRef<HTMLSpanElement>(null)
    const shown = useRef({ v: 0 })
    const ready = useRef(false)
    const left = useRef(false)

    const total = steps.reduce((s, x) => s + x.weight, 0)
    const progress = steps.reduce((s, x) => s + x.weight * Math.min(1, x.frac), 0) / total
    const allDone = steps.every((s) => s.frac >= 1)
    const current = allDone ? "Opening the box" : steps.find((s) => s.frac < 1)!.label

    const paint = () => {
        const p = shown.current.v
        if (trace.current) trace.current.style.strokeDashoffset = String(1 - p)
        if (num.current) num.current.textContent = String(Math.round(p * 100)).padStart(3, "0")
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
            // The moment is found: the dot drops onto the spike.
            .fromTo(q("[data-dot]"), { attr: { r: 0 } }, { attr: { r: 2.1 }, duration: 0.55, ease: "back.out(2.4)" }, 0)
            .to(q("[data-meta]"), { opacity: 0, y: 6, duration: 0.35, ease: "power2.in", stagger: 0.04 }, 0.35)
            .to(q("[data-mark]"), { scale: 0.92, opacity: 0, duration: 0.55, ease: "power3.in" }, 0.6)
            .add(onOpen, 0.85)
            // Then the recorder opens: the lid lifts, the base drops away.
            .to(q("[data-top]"), { yPercent: -100, duration: 1.15, ease: "expo.inOut" }, 0.8)
            .to(q("[data-bottom]"), { yPercent: 100, duration: 1.15, ease: "expo.inOut" }, 0.8)
    }

    useGSAP(
        () => {
            const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
            const d = (v: number) => (reduce ? 0 : v)
            paint()
            gsap.set("[data-dash]", { strokeDasharray: 1, strokeDashoffset: 1 })
            gsap.timeline({ onComplete: () => (ready.current = true) })
                .to("[data-dash]", { strokeDashoffset: 0, duration: d(1.1), ease: "expo.inOut" })
                // Closing the outline exactly: a dash of length 1 leaves a hairline gap where it starts.
                .set("[data-dash]", { strokeDasharray: "none" })
                .from("[data-seam]", { scaleX: 0, duration: d(0.9), ease: "expo.inOut" }, 0.1)
                .from("[data-meta]", { opacity: 0, y: 8, duration: d(0.5), ease: "power3.out", stagger: 0.06 }, "-=0.5")
        },
        { scope: root },
    )

    // One loop eases the trace toward the real progress, and opens the box once it's full.
    const target = useRef({ progress, allDone })
    target.current = { progress, allDone }
    useEffect(() => {
        let raf = 0
        let last = performance.now()
        const loop = (now: number) => {
            raf = requestAnimationFrame(loop)
            const dt = Math.min(0.5, (now - last) / 1000)
            last = now
            if (!ready.current || left.current) return
            const goal = target.current.progress
            shown.current.v += (goal - shown.current.v) * (1 - Math.exp(-dt * 5))
            if (goal - shown.current.v < 0.004) shown.current.v = goal
            paint()
            if (target.current.allDone && shown.current.v >= 0.999) leave()
        }
        raf = requestAnimationFrame(loop)
        return () => cancelAnimationFrame(raf)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    return (
        <div ref={root} className="fixed inset-0 z-[80] overflow-hidden" role="status" aria-live="polite" aria-label={`Loading Black Box: ${current}`}>
            <div data-top className="absolute inset-x-0 top-0 h-1/2 bg-bg" />
            <div data-bottom className="absolute inset-x-0 bottom-0 h-1/2 bg-bg">
                <div data-seam className="h-px w-full origin-center bg-white/10" />
            </div>
            <div className="absolute inset-0 grid place-items-center">
                <div className="flex flex-col items-center">
                    <svg data-mark viewBox="0 0 32 32" className="block size-[min(150px,34vw)] overflow-visible" fill="none" aria-hidden>
                        <rect data-dash x="3.5" y="3.5" width="25" height="25" rx="6" pathLength={1} stroke="var(--color-ink)" strokeWidth="0.5" />
                        <path d={TRACE} pathLength={1} stroke="var(--color-ink)" strokeOpacity="0.12" strokeWidth="0.6" strokeLinecap="round" strokeLinejoin="round" />
                        <path ref={trace} d={TRACE} pathLength={1} stroke="var(--color-ink)" strokeWidth="0.6" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="1" strokeDashoffset="1" />
                        <circle data-dot cx="16.2" cy="11" r="0" fill="var(--color-accent)" />
                    </svg>
                    <div className="mt-8 flex w-[min(300px,72vw)] items-baseline justify-between gap-6 font-mono text-[12px]">
                        <span data-meta className="text-muted">
                            {current}
                        </span>
                        <span data-meta className="num text-ink">
                            <span ref={num}>000</span>
                            <span className="text-muted">%</span>
                        </span>
                    </div>
                </div>
            </div>
        </div>
    )
}
