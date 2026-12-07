"use client"
// The landing page is one recording told as a story. The arm fails, you scroll back through it,
// and the black box stops at each moment it found. The 3D scene stays fixed behind the page and
// the scroll position drives both the playhead and the camera.
import dynamic from "next/dynamic"
import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"
import gsap from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { useGSAP } from "@gsap/react"
import { useBox, frameAt } from "@/lib/store"
import { SAMPLES } from "@/lib/samples"
import { RULES, THRESHOLDS } from "@/lib/rules"
import { startSmooth, scrollToTarget } from "@/lib/smooth"
import { clock } from "@/lib/format"
import type { Incident, Vec3 } from "@/lib/types"
import type { View } from "./scene"
import Preloader, { type LoadStep } from "./preloader"
import { Logo } from "./logo"

gsap.registerPlugin(useGSAP, ScrollTrigger)

const Stage = dynamic(() => import("./scene"), { ssr: false })

const HOME: Vec3 = [0.12, 0, 0.12]
const STOP = 12.0

// What the scroll has decided, read by the 3D scene every frame.
const story = {
    /** Where the scroll says the playhead is. */
    time: 0,
    /** Where the scene draws it: eased toward `time`, so the arm glides between wheel ticks. */
    shown: 0,
    view: { focus: HOME, azimuth: 0.55, elevation: 0.3, distance: 1.25, shift: 0.17 } as View,
    trail: "past" as "past" | "all",
    idle: true,
    /** Seconds spent idling in the hero, which drives the arm's slow rehearsal of the pick. */
    idleT: 0,
    /** Pointer, -1..1 across the window, and its eased copy. */
    px: 0,
    py: 0,
    sx: 0,
    sy: 0,
}

export default function Landing() {
    const analysis = useBox((s) => s.analysis)
    const load = useBox((s) => s.load)
    const [meshes, setMeshes] = useState(0)
    const [fonts, setFonts] = useState(0)
    const [loaded, setLoaded] = useState(false)
    const [open, setOpen] = useState(false)
    const [current, setCurrent] = useState<string | null>(null)

    useEffect(() => {
        useBox.getState().open(SAMPLES[0])
        document.fonts?.ready.then(() => setFonts(1))
    }, [])

    useEffect(() => {
        if (!open) return
        return startSmooth()
    }, [open])

    // One loop: the hero drifts slowly while nobody is scrolling yet, and the playhead the scene
    // draws is eased toward the one the scroll asked for.
    useEffect(() => {
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches
        const move = (e: PointerEvent) => {
            story.px = (e.clientX / window.innerWidth - 0.5) * 2
            story.py = (e.clientY / window.innerHeight - 0.5) * 2
        }
        if (fine && !reduce) window.addEventListener("pointermove", move, { passive: true })
        let raf = 0
        let last = performance.now()
        const loop = (now: number) => {
            const dt = Math.min(0.1, (now - last) / 1000)
            last = now
            if (story.idle) {
                // While nobody scrolls, the arm rehearses the start of the run (home, reach, grasp)
                // and the camera leans a little toward the pointer, damped so it never snaps.
                story.idleT += dt
                if (!reduce) story.time = 2.4 - 2 * Math.cos(story.idleT * 0.32)
                const k = 1 - Math.exp(-dt * 2.5)
                story.sx += (story.px - story.sx) * k
                story.sy += (story.py - story.sy) * k
                story.view = { ...story.view, azimuth: 0.55 + Math.sin(story.idleT / 7) * 0.08 + story.sx * 0.2, elevation: 0.3 - story.sy * 0.07 }
            }
            const gap = story.time - story.shown
            story.shown = Math.abs(gap) > 5 ? story.time : story.shown + gap * (1 - Math.exp(-dt * 6))
            raf = requestAnimationFrame(loop)
        }
        raf = requestAnimationFrame(loop)
        return () => {
            cancelAnimationFrame(raf)
            window.removeEventListener("pointermove", move)
        }
    }, [])

    const steps: LoadStep[] = [
        { label: "Reading the recording", weight: 3, frac: analysis ? 1 : load?.step === "fetch" ? load.frac / 0.7 : load ? 1 : 0 },
        { label: "Checking every frame", weight: 1, frac: analysis ? 1 : 0 },
        { label: "Building the arm", weight: 4, frac: loaded ? 1 : meshes },
        { label: "Setting the type", weight: 1, frac: fonts },
    ]

    const getTime = useCallback(() => story.shown, [])
    const getView = useCallback(() => story.view, [])
    const getShot = useCallback(() => ({ focus: HOME, close: false, n: 0 }), [])
    const getTrail = useCallback(() => story.trail, [])
    const incidents = analysis?.incidents ?? []

    return (
        <>
            <PreloaderGate steps={steps} onOpen={() => setOpen(true)} />
            <div className="fixed inset-0 z-0" aria-hidden>
                <Stage
                    className="!absolute inset-0"
                    analysis={analysis}
                    getTime={getTime}
                    getShot={getShot}
                    getView={getView}
                    trail={getTrail}
                    selected={current}
                    incidents={current ? incidents : []}
                    reveal
                    onProgress={(l, t) => setMeshes(t ? l / t : 0)}
                    onReady={() => setLoaded(true)}
                />
            </div>
            <Header />
            <StoryScale incidents={incidents} />
            <main className="relative z-10">
                <Hero show={open} />
                <Fail />
                <Rewind />
                <Find incidents={incidents} onCurrent={setCurrent} />
                <Rules />
                <Tools />
                <Pro />
                <YourData />
                <End />
            </main>
        </>
    )
}

function PreloaderGate({ steps, onOpen }: { steps: LoadStep[]; onOpen: () => void }) {
    const [gone, setGone] = useState(false)
    if (gone) return null
    return <Preloader steps={steps} onOpen={onOpen} onDone={() => setGone(true)} />
}

function Header() {
    // Clear over the story, paper once the story is behind us, graphite over the rules band.
    const [mode, setMode] = useState<"clear" | "paper" | "night">("clear")
    useEffect(() => {
        const on = () => {
            const r = document.querySelector("#rules")?.getBoundingClientRect()
            setMode(!r || r.top > 56 ? "clear" : r.bottom > 56 ? "night" : "paper")
        }
        on()
        window.addEventListener("scroll", on, { passive: true })
        return () => window.removeEventListener("scroll", on)
    }, [])
    const night = mode === "night"
    return (
        <header
            className={`fixed inset-x-0 top-0 z-30 flex h-14 items-center justify-between border-b px-5 pt-[env(safe-area-inset-top)] transition-[background-color,border-color,color] duration-300 sm:h-16 sm:px-8 ${
                mode === "clear" ? "border-transparent" : night ? "border-white/10 bg-night/90 text-[#f2f1ed] backdrop-blur-xl" : "border-[var(--line)] bg-bg/90 backdrop-blur-xl"
            }`}
        >
            <a href="#top" onClick={(e) => (e.preventDefault(), scrollToTarget(0))} className="press rounded-md" aria-label="Black Box, back to top">
                <Logo tone={night ? "paper" : "ink"} />
            </a>
            <nav className="flex items-center gap-1 text-[13px]">
                <a href="#tools" onClick={(e) => (e.preventDefault(), scrollToTarget("#tools"))} className={`press rounded-md px-3 py-2 max-sm:hidden ${night ? "text-[#b3b5ba] hover:text-white" : "link-hover text-ink-2"}`}>
                    Tools
                </a>
                <a href="#rules" onClick={(e) => (e.preventDefault(), scrollToTarget("#rules"))} className={`press rounded-md px-3 py-2 max-sm:hidden ${night ? "text-[#b3b5ba] hover:text-white" : "link-hover text-ink-2"}`}>
                    How it decides
                </a>
                <a href="#data" onClick={(e) => (e.preventDefault(), scrollToTarget("#data"))} className={`press rounded-md px-3 py-2 max-sm:hidden ${night ? "text-[#b3b5ba] hover:text-white" : "link-hover text-ink-2"}`}>
                    Your data
                </a>
                <Link
                    href="/replay"
                    className={`press ml-2 rounded-lg px-3.5 py-2 font-medium ${night ? "bg-raised text-ink" : "bg-ink text-raised shadow-[inset_0_1px_0_rgb(255_255_255/0.12)]"}`}
                >
                    Open the replay
                </Link>
            </nav>
        </header>
    )
}

/** Splits a sentence into words, each in its own mask, so it can rise line by line. */
function Words({ text, accent = [] }: { text: string; accent?: string[] }) {
    return (
        <>
            {text.split(" ").map((w, i) => (
                <span key={i} className="inline-block overflow-hidden pb-[0.1em] align-bottom">
                    <span data-w className={`inline-block will-change-transform ${accent.includes(w.replace(/[.,]/g, "")) ? "text-accent-deep" : ""}`}>
                        {w}
                        {" "}
                    </span>
                </span>
            ))}
        </>
    )
}

const FAILS = ["froze.", "clipped a post.", "hit its limit.", "let go early."]

/** Letters in their own masks, so a line can rise a character at a time. */
function Chars({ text, attr = "data-c" }: { text: string; attr?: string }) {
    return (
        <>
            {text.split(" ").map((w, i, all) => (
                <span key={i} className="inline-block whitespace-nowrap">
                    {[...w].map((c, j) => (
                        <span key={j} className="inline-block overflow-hidden pb-[0.12em] align-bottom">
                            <span {...{ [attr]: "" }} className="inline-block will-change-transform">
                                {c}
                            </span>
                        </span>
                    ))}
                    {i < all.length - 1 ? "\u00a0" : ""}
                </span>
            ))}
        </>
    )
}

/** Mono text that decodes from noise, left to right, once. */
function Scramble({ text, go, className = "" }: { text: string; go: boolean; className?: string }) {
    const el = useRef<HTMLSpanElement>(null)
    useEffect(() => {
        const node = el.current
        if (!go || !node) return
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            node.textContent = text
            return
        }
        const glyphs = "0123456789:./-_+<>"
        const t0 = performance.now()
        let raf = 0
        const tick = (now: number) => {
            const k = Math.min(1, (now - t0) / 900)
            const n = Math.floor(k * text.length)
            let out = text.slice(0, n)
            for (let i = n; i < text.length; i++) out += text[i] === " " ? " " : glyphs[(Math.random() * glyphs.length) | 0]
            node.textContent = out
            if (k < 1) raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
        return () => cancelAnimationFrame(raf)
    }, [go, text])
    return (
        <span ref={el} className={className} aria-label={text}>
            {"\u00a0"}
        </span>
    )
}

/** A live readout of the recording under the hero: the playhead and two joints, as numbers. */
function HeroHud() {
    const t = useRef<HTMLSpanElement>(null)
    const pan = useRef<HTMLSpanElement>(null)
    const grip = useRef<HTMLSpanElement>(null)
    useEffect(() => {
        let raf = 0
        const loop = () => {
            raf = requestAnimationFrame(loop)
            const a = useBox.getState().analysis
            if (!a || !t.current) return
            const f = frameAt(a.rec.t, story.shown)
            const n = a.rec.joints.length
            t.current.textContent = clock(story.shown)
            if (pan.current) pan.current.textContent = `${Math.round((a.rec.q[f * n] * 180) / Math.PI)}°`.padStart(5, " ")
            if (grip.current) grip.current.textContent = a.rec.q[f * n + n - 1] > 0.5 ? " open" : "  shut"
        }
        raf = requestAnimationFrame(loop)
        return () => cancelAnimationFrame(raf)
    }, [])
    return (
        <div data-fade className="absolute right-5 top-20 hidden w-[220px] font-mono text-[11.5px] text-muted sm:right-8 sm:top-24 md:block">
            <p className="flex items-center justify-between text-ink">
                <span className="flex items-center gap-2">
                    <span className="size-1.5 rounded-full bg-accent" />
                    staged-so101.mcap
                </span>
                <span ref={t} className="num">
                    00:00.00
                </span>
            </p>
            <div className="ticks mt-2 h-1.5" />
            <p className="mt-2 flex justify-between">
                <span>shoulder pan</span>
                <span ref={pan} className="num whitespace-pre text-ink-2" />
            </p>
            <p className="mt-1 flex justify-between">
                <span>gripper</span>
                <span ref={grip} className="num whitespace-pre text-ink-2" />
            </p>
            <p className="mt-1 flex justify-between">
                <span>rules</span>
                <span className="text-ink-2">6 armed</span>
            </p>
        </div>
    )
}

function Hero({ show }: { show: boolean }) {
    const root = useRef<HTMLElement>(null)
    useGSAP(
        () => {
            if (!show) return
            const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
            const words = gsap.utils.toArray<HTMLElement>("[data-fail]", root.current)
            words.forEach((w, i) => gsap.set(w, { autoAlpha: i === 0 ? 1 : 0 }))
            const intro = gsap.timeline({ delay: 0.15 })
            if (reduce) intro.from("[data-c], [data-fail-c]", { opacity: 0, duration: 0.6 })
            else
                intro
                    .from("[data-c]", { yPercent: 105, filter: "blur(6px)", duration: 1, ease: "expo.out", stagger: 0.018 })
                    .from(words[0].querySelectorAll("[data-fail-c]"), { yPercent: 105, filter: "blur(6px)", duration: 1, ease: "expo.out", stagger: 0.022 }, "-=0.75")
            intro.from("[data-fade]", { opacity: 0, y: reduce ? 0 : 10, duration: 0.7, ease: "power3.out", stagger: 0.08 }, "-=0.7")

            // Then the last word keeps changing to another way the run can go wrong.
            let i = 0
            const swap = () => {
                const out = words[i]
                i = (i + 1) % words.length
                const inn = words[i]
                const tl = gsap.timeline()
                if (reduce) {
                    tl.to(out, { autoAlpha: 0, duration: 0.3 }).to(inn, { autoAlpha: 1, duration: 0.3 })
                    return
                }
                tl.to(out.querySelectorAll("[data-fail-c]"), { yPercent: -105, filter: "blur(4px)", duration: 0.45, ease: "power3.in", stagger: 0.012 })
                    .set(out, { autoAlpha: 0 })
                    .set(inn, { autoAlpha: 1 })
                    .fromTo(inn.querySelectorAll("[data-fail-c]"), { yPercent: 105, filter: "blur(4px)" }, { yPercent: 0, filter: "blur(0px)", duration: 0.7, ease: "expo.out", stagger: 0.018 })
            }
            const timer = gsap.delayedCall(3.2, function loop() {
                swap()
                timer.restart(true)
            })
            return () => timer.kill()
        },
        { scope: root, dependencies: [show] },
    )
    return (
        <section ref={root} id="top" className={`relative flex h-svh flex-col justify-end px-5 pb-[calc(40px+env(safe-area-inset-bottom))] sm:px-8 sm:pb-14 ${show ? "" : "invisible"}`}>
            <HeroHud />
            <div className="grid items-end gap-8 lg:grid-cols-[1fr_auto]">
                <div>
                    <p className="mb-5 font-mono text-[12px] text-muted">
                        <Scramble text="A flight recorder for robots" go={show} />
                    </p>
                    <h1 className="max-w-[15ch] text-[clamp(44px,7.2vw,108px)] font-medium leading-[0.96] tracking-[-0.04em]" aria-label="Find the second your robot went wrong.">
                        <span aria-hidden>
                            <Chars text="Find the second your robot" />{" "}
                            <span className="inline-grid align-bottom text-accent-deep">
                                {FAILS.map((w) => (
                                    <span key={w} data-fail className="col-start-1 row-start-1 whitespace-nowrap">
                                        <Chars text={w} attr="data-fail-c" />
                                    </span>
                                ))}
                            </span>
                        </span>
                    </h1>
                </div>
                <div className="max-w-[34ch] lg:pb-3">
                    <p data-fade className="text-[15px] leading-relaxed text-ink-2">
                        Drop in a recording. Black Box replays it in 3D, marks every moment something went wrong, and tells you what happened in a sentence.
                    </p>
                    <div data-fade className="mt-6 flex items-center gap-3">
                        <Link href="/replay" className="press flex h-11 items-center rounded-lg bg-ink px-5 text-[14px] font-medium text-raised shadow-[inset_0_1px_0_rgb(255_255_255/0.12)]">
                            Open the replay
                        </Link>
                        <button onClick={() => scrollToTarget("#fail")} className="press link-hover group flex h-11 items-center gap-2 rounded-lg border border-[var(--line-2)] px-4 text-[14px] text-ink-2">
                            Watch it fail
                            <span className="transition-transform duration-200 ease-[var(--ease-out)] group-hover:translate-y-0.5">↓</span>
                        </button>
                    </div>
                </div>
            </div>
        </section>
    )
}

/** A pinned section whose scroll progress is handed to `onProgress`, with lines that rise in turn. */
function useBeat(root: React.RefObject<HTMLElement | null>, onProgress: (p: number) => void, first = false) {
    const cb = useRef(onProgress)
    cb.current = onProgress
    useGSAP(
        () => {
            const el = root.current!
            const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
            const lines = gsap.utils.toArray<HTMLElement>("[data-line]", el)
            const n = lines.length
            const tl = gsap.timeline({
                defaults: { ease: "none" },
                scrollTrigger: {
                    trigger: el,
                    start: "top top",
                    end: "bottom bottom",
                    scrub: reduce ? true : 1.2,
                    // Only the section on screen drives the scene; a neighbour's scrub settling late must not.
                    onUpdate: (self) => self.isActive && cb.current(self.progress),
                    onToggle: (self) => self.isActive && cb.current(self.progress),
                    // Back above the first beat: settle on the opening shot.
                    onLeaveBack: first ? () => cb.current(0) : undefined,
                },
            })
            lines.forEach((line, i) => {
                const words = line.querySelectorAll("[data-w]")
                tl.fromTo(words, { yPercent: reduce ? 0 : 110 }, { yPercent: 0, duration: 0.3, stagger: 0.025, ease: "power3.out" }, i)
                if (i < n - 1) tl.to(words, { yPercent: reduce ? 0 : -110, duration: 0.25, stagger: 0.01, ease: "power2.in" }, i + 0.72)
            })
            tl.to({}, { duration: 0.4 })
        },
        { scope: root },
    )
}

/** The section's place in the story, set like a mark on a scale. */
function Index({ n, label }: { n: string; label: string }) {
    return (
        <div className="absolute left-5 top-20 sm:left-8 sm:top-24">
            <p className="flex items-baseline gap-3 font-mono text-[12px]">
                <span className="num text-ink">{n}</span>
                <span className="text-muted">{label}</span>
            </p>
            <div className="ticks mt-2 h-1.5 w-[104px]" aria-hidden />
        </div>
    )
}

function Fail() {
    const root = useRef<HTMLElement>(null)
    useBeat(root, (p) => {
        story.idle = p <= 0.02
        story.trail = "past"
        // The run plays out under the first two lines and has frozen by the time the second one lands.
        story.time = Math.min(STOP + 1.5, (p / 0.42) * STOP)
        story.view = { focus: HOME, azimuth: 0.55 + p * 0.85, elevation: 0.3 + p * 0.07, distance: 1.25 - p * 0.32, shift: 0.17 }
    }, true)
    return (
        <section ref={root} id="fail" className="relative" style={{ height: "420svh" }}>
            <div className="sticky top-0 h-svh px-5 sm:px-8">
                <Index n="01" label="The run" />
                <div className="grid h-full content-end pb-[14svh] lg:content-center lg:pb-[12svh]">
                    <div className="grid max-w-[15ch] text-[clamp(32px,4.4vw,64px)] font-medium leading-[1.04] tracking-[-0.03em]">
                        <p data-line className="col-start-1 row-start-1">
                            <Words text="This arm was told to pick up a cube." />
                        </p>
                        <p data-line className="col-start-1 row-start-1">
                            <Words text="Twelve seconds in, it froze mid-swing." accent={["froze"]} />
                        </p>
                        <p data-line className="col-start-1 row-start-1">
                            <Words text="The log has 4,200 numbers. None of them say why." />
                        </p>
                    </div>
                </div>
                <Ticker />
            </div>
        </section>
    )
}

/** The raw log, scrolling past as the arm moves: what you'd normally be staring at. */
function Ticker() {
    const pre = useRef<HTMLPreElement>(null)
    const head = useRef<HTMLParagraphElement>(null)
    useEffect(() => {
        let raf = 0
        let last = -1
        const loop = () => {
            raf = requestAnimationFrame(loop)
            const a = useBox.getState().analysis
            if (!a || !pre.current) return
            const { t, q, joints } = a.rec
            const f = frameAt(t, story.time)
            if (f === last) return
            last = f
            const n = joints.length
            const rows: string[] = []
            for (let k = Math.max(0, f - 7); k <= f; k++) {
                const vals = Array.from(q.subarray(k * n, k * n + n), (v) => (v >= 0 ? " " : "") + v.toFixed(3)).join("  ")
                rows.push(`${t[k].toFixed(2).padStart(6, "0")}  ${vals}`)
            }
            pre.current.textContent = rows.join("\n")
            if (head.current) head.current.textContent = `/joint_states  ·  frame ${f + 1} of ${t.length}`
        }
        raf = requestAnimationFrame(loop)
        return () => cancelAnimationFrame(raf)
    }, [])
    return (
        <div className="pointer-events-none absolute bottom-24 left-5 hidden w-[min(440px,34vw)] lg:block xl:left-8" aria-hidden>
            <p ref={head} className="mb-3 font-mono text-[11px] text-muted">
                /joint_states
            </p>
            <pre ref={pre} className="num overflow-hidden font-mono text-[11px] leading-[1.65] text-ink-2 [mask-image:linear-gradient(to_bottom,transparent,black_45%)]" />
        </div>
    )
}

function Rewind() {
    const root = useRef<HTMLElement>(null)
    const code = useRef<HTMLSpanElement>(null)
    useBeat(root, (p) => {
        story.trail = "past"
        story.time = STOP * (1 - Math.min(1, p * 1.1))
        story.view = { focus: HOME, azimuth: 1.4 - p * 1.1, elevation: 0.36, distance: 0.95 + p * 0.1, shift: -0.17 }
        if (code.current) code.current.textContent = clock(story.time)
    })
    return (
        <section ref={root} id="rewind" className="relative" style={{ height: "300svh" }}>
            <div className="sticky top-0 h-svh px-5 sm:px-8">
                <Index n="02" label="Rewind" />
                <div className="grid h-full content-end justify-items-end pb-[14svh] text-right lg:content-center lg:pb-0">
                    <div className="grid max-w-[14ch] text-[clamp(32px,4.4vw,64px)] font-medium leading-[1.04] tracking-[-0.03em]">
                        <p data-line className="col-start-1 row-start-1">
                            <Words text="So play it backwards." />
                        </p>
                        <p data-line className="col-start-1 row-start-1">
                            <Words text="Every joint, every frame, rebuilt from the log." />
                        </p>
                    </div>
                </div>
                <p className="absolute bottom-24 left-5 font-mono text-[13px] text-muted sm:left-8">
                    <span ref={code} className="num text-ink">
                        00:12.00
                    </span>
                    <span className="ml-2">rewinding</span>
                </p>
            </div>
        </section>
    )
}

function Find({ incidents, onCurrent }: { incidents: Incident[]; onCurrent: (id: string | null) => void }) {
    const root = useRef<HTMLElement>(null)
    const [at, setAt] = useState(-1)
    const atRef = useRef(-1)
    const n = incidents.length || 4
    // Each shot looks in from outside the arm, swung round to the side so the moment isn't hidden behind it.
    const swing = [0.9, 1.35, -1.0, 1.1]

    useGSAP(
        () => {
            if (!incidents.length) return
            ScrollTrigger.create({
                trigger: root.current,
                start: "top top",
                end: "bottom bottom",
                onLeaveBack: () => {
                    atRef.current = -1
                    setAt(-1)
                    onCurrent(null)
                },
                onUpdate: (self) => {
                    if (!self.isActive) return
                    const x = self.progress * n
                    const k = Math.min(n - 1, Math.floor(x))
                    const local = x - k
                    const inc = incidents[k]
                    story.trail = "all"
                    story.idle = false
                    const span = inc.t1 - inc.t0 + 1.4
                    story.time = Math.max(0, inc.t0 - 0.8 + Math.min(1, local * 1.25) * span)
                    const radial = Math.atan2(inc.focus[0], -inc.focus[1])
                    story.view = { focus: inc.focus, azimuth: radial + swing[k % 4] + local * 0.3, elevation: 0.34, distance: 0.72 - local * 0.08, shift: k % 2 === 0 ? -0.16 : 0.16 }
                    if (k !== atRef.current) {
                        atRef.current = k
                        setAt(k)
                        onCurrent(inc.id)
                    }
                },
            })
        },
        { scope: root, dependencies: [incidents] },
    )

    return (
        <section ref={root} id="find" className="relative" style={{ height: `${n * 140}svh` }}>
            <div className="sticky top-0 h-svh overflow-hidden px-5 sm:px-8">
                <div className="absolute left-5 top-20 sm:left-8 sm:top-24">
                    <p className="flex items-baseline gap-3 font-mono text-[12px]">
                        <span className="num text-ink">03</span>
                        <span className="text-muted">What it found</span>
                    </p>
                    <p className="mt-2 flex gap-1.5" aria-hidden>
                        {Array.from({ length: n }, (_, i) => (
                            <span key={i} className={`h-1.5 w-6 transition-colors duration-300 ${i <= at ? "bg-accent" : "ticks"}`} />
                        ))}
                    </p>
                </div>
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[52svh] bg-gradient-to-t from-bg via-bg/85 to-transparent sm:hidden" aria-hidden />
                {incidents.map((inc, i) => (
                    <FoundCard key={inc.id} inc={inc} index={i} total={n} on={i === at} />
                ))}
            </div>
        </section>
    )
}

function FoundCard({ inc, index, total, on }: { inc: Incident; index: number; total: number; on: boolean }) {
    // Set like a reading taken off an instrument: where in the run it happened, then what happened.
    const right = index % 2 === 0
    const at = Math.min(100, (inc.t / 14) * 100)
    return (
        <article
            className={`absolute bottom-[calc(84px+env(safe-area-inset-bottom))] w-[min(440px,calc(100vw-40px))] transition-[opacity,transform] duration-500 ease-[var(--ease-out)] sm:bottom-auto sm:top-1/2 ${right ? "right-5 sm:right-8" : "left-5 sm:left-8"} ${on ? "opacity-100 sm:-translate-y-1/2" : "pointer-events-none translate-y-3 opacity-0 sm:-translate-y-[46%]"}`}
            aria-hidden={!on}
        >
            <div className="relative h-3">
                <div className="ticks absolute inset-0" />
                <div className="absolute bottom-0 left-0 h-px bg-ink/70" style={{ width: `${at}%` }} />
                <span className="absolute -top-0.5 h-4 w-[2px] bg-accent" style={{ left: `${at}%` }} />
            </div>
            <p className="mt-3 flex items-baseline gap-4 font-mono text-[12px]">
                <span className="num text-ink">{clock(inc.t)}</span>
                <span className="text-ink-2">{RULES[inc.rule].name}</span>
                <span className="num ml-auto text-muted">
                    {index + 1} of {total}
                </span>
            </p>
            <h3 className="mt-5 text-balance text-[clamp(30px,3.3vw,48px)] font-medium leading-[1.02] tracking-[-0.035em]">{inc.title}</h3>
            <p className="mt-4 max-w-[40ch] text-[16px] leading-[1.55] text-ink-2">{inc.detail}</p>
        </article>
    )
}

function Rules() {
    const root = useRef<HTMLElement>(null)
    useGSAP(
        () => {
            const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
            if (reduce) return
            // The intro reads itself in as you scroll: each word comes up from dim as the line reaches it.
            gsap.fromTo(
                "[data-sw]",
                { opacity: 0.22 },
                { opacity: 1, ease: "none", stagger: 0.05, scrollTrigger: { trigger: "[data-scrub]", start: "top 85%", end: "bottom 50%", scrub: 0.6 } },
            )
            gsap.utils.toArray<HTMLElement>("[data-rule]", root.current).forEach((row) => {
                gsap.from(row.children, {
                    y: 16,
                    opacity: 0,
                    duration: 0.8,
                    ease: "expo.out",
                    stagger: 0.06,
                    scrollTrigger: { trigger: row, start: "top 85%" },
                })
            })
        },
        { scope: root },
    )
    const rows = Object.entries(RULES)
    const example: Record<string, string> = {
        joint_limit: `within ${Math.round((THRESHOLDS.jointLimitMargin * 180) / Math.PI)}° for ${THRESHOLDS.jointLimitMinTime} s`,
        speed_spike: `> ${Math.round((THRESHOLDS.speedSpike * 180) / Math.PI)}°/s`,
        sudden_stop: `${THRESHOLDS.stopFrom} → ${THRESHOLDS.stopTo} m/s in ${THRESHOLDS.stopWithin} s`,
        near_collision: `< ${THRESHOLDS.clearance * 100} cm`,
        early_close: `> ${THRESHOLDS.closeFar * 100} cm from the object`,
        tracking_error: `> ${Math.round((THRESHOLDS.trackingError * 180) / Math.PI)}° for ${THRESHOLDS.trackingMinTime} s`,
    }
    return (
        <section ref={root} id="rules" className="relative bg-night px-5 py-28 text-[#f2f1ed] [--line:rgb(255_255_255/0.1)] sm:px-8 sm:py-40">
            <div className="mx-auto max-w-[1200px]">
                <div className="grid gap-6 lg:grid-cols-[1fr_1fr] lg:gap-16">
                    <h2 className="max-w-[12ch] text-[clamp(36px,5vw,72px)] font-medium leading-[1] tracking-[-0.04em]">No model. Six rules you can read.</h2>
                    <p data-scrub className="max-w-[46ch] self-end text-[18px] leading-relaxed text-[#f2f1ed]">
                        {"When a robot fails you need to trust the answer, so there's nothing clever here. Every check is a threshold on the recording, and every flag tells you which threshold it crossed and by how much."
                            .split(" ")
                            .map((w, i) => (
                                <span key={i} data-sw>
                                    {w}{" "}
                                </span>
                            ))}
                    </p>
                </div>
                <ol className="mt-20 border-t border-[var(--line)]">
                    {rows.map(([id, r], i) => (
                        <li key={id} data-rule className={`grid gap-3 border-b border-[var(--line)] py-8 sm:grid-cols-[80px_1fr_1.3fr] sm:gap-10 sm:py-10 ${i % 2 ? "sm:[&>*:nth-child(2)]:order-3 sm:[&>*:nth-child(3)]:order-2" : ""}`}>
                            <span className="num font-mono text-[13px] text-[#8d9096]">0{i + 1}</span>
                            <div>
                                <h3 className="text-[clamp(22px,2.2vw,30px)] font-medium tracking-[-0.025em]">{r.name}</h3>
                                <p className="num mt-2 font-mono text-[13px] text-accent">{example[id]}</p>
                            </div>
                            <p className="max-w-[52ch] text-[15px] leading-relaxed text-[#b3b5ba]">{r.how}</p>
                        </li>
                    ))}
                </ol>
                <p className="mt-10 max-w-[60ch] text-[14px] leading-relaxed text-[#8d9096]">
                    We checked them against the staged recording above, where we broke the arm on purpose at known times. They find all four moments and nothing else. On the 73 real LeRobot episodes bundled here they flag 19, most of them a cheap SO-101 lagging behind the person driving it.
                </p>
            </div>
        </section>
    )
}

const TOOLS_FREE = [
    {
        href: "/replay",
        name: "Replay",
        line: "Open a recording, scrub it in 3D, and read what went wrong.",
        does: ["Every incident explained in a sentence", "Tune all six thresholds and see the list change", "Joint plots with limits and flags", "Link to a moment, export CSV or a report"],
        art: "replay",
    },
    {
        href: "/scan",
        name: "Dataset scan",
        line: "Check a whole LeRobot dataset before you train on it.",
        does: ["Every episode through the same rules", "Clean and flagged, counted by rule", "Clean episode list as JSON for training", "Open any flagged episode in the replay"],
        art: "scan",
    },
    {
        href: "/lab",
        name: "Motion lab",
        line: "Plan a motion pose by pose and see the rules judge it as you drag.",
        does: ["Six joint sliders per pose, timing per move", "Add a fixture or an e-stop to the scene", "Presets for the common ways it goes wrong", "Export as .mcap or open it in the replay"],
        art: "lab",
    },
] as const

function ToolArt({ kind }: { kind: "replay" | "scan" | "lab" }) {
    // Small drawings of each tool, in the same hairline as the instrument itself.
    if (kind === "replay")
        return (
            <svg viewBox="0 0 240 72" className="h-[72px] w-full" aria-hidden>
                <path d="M4 52 C40 52 52 20 88 22 S140 54 176 40 S220 18 236 20" fill="none" stroke="currentColor" strokeOpacity="0.35" />
                {Array.from({ length: 30 }, (_, i) => (
                    <line key={i} x1={4 + i * 8} x2={4 + i * 8} y1={66} y2={i % 5 ? 69 : 63} stroke="currentColor" strokeOpacity="0.3" />
                ))}
                <circle cx="88" cy="22" r="7" fill="none" stroke="var(--color-accent)" />
                <circle cx="176" cy="40" r="3.5" fill="var(--color-accent)" />
                <line x1="132" x2="132" y1="6" y2="70" stroke="var(--color-accent)" />
            </svg>
        )
    if (kind === "scan")
        return (
            <svg viewBox="0 0 240 72" className="h-[72px] w-full" aria-hidden>
                {[0, 1, 2, 3, 4, 5].map((r) => {
                    const w = [200, 170, 214, 150, 190, 206][r]
                    const dots = [[], [120], [], [60, 140], [], [180]][r]
                    return (
                        <g key={r}>
                            <line x1="20" x2={20 + w} y1={8 + r * 11} y2={8 + r * 11} stroke="currentColor" strokeOpacity={dots.length ? 0.5 : 0.18} strokeWidth="2" strokeLinecap="round" />
                            <text x="4" y={11 + r * 11} fontSize="8" fill="currentColor" fillOpacity="0.4" fontFamily="var(--font-mono)">
                                {r}
                            </text>
                            {dots.map((d) => (
                                <circle key={d} cx={20 + d} cy={8 + r * 11} r="3" fill="var(--color-accent)" />
                            ))}
                        </g>
                    )
                })}
            </svg>
        )
    return (
        <svg viewBox="0 0 240 72" className="h-[72px] w-full" aria-hidden>
            <path d="M8 56 C30 56 34 18 60 18 S92 46 118 46 S150 12 180 12 S214 50 232 50" fill="none" stroke="currentColor" strokeOpacity="0.45" />
            {[8, 60, 118, 180, 232].map((x, i) => (
                <g key={x}>
                    <line x1={x} x2={x} y1={4} y2={70} stroke="currentColor" strokeOpacity="0.14" strokeDasharray="2 3" />
                    <rect x={x - 3.5} y={[56, 18, 46, 12, 50][i] - 3.5} width="7" height="7" rx="1.5" fill={i === 2 ? "var(--color-accent)" : "var(--color-raised)"} stroke={i === 2 ? "var(--color-accent)" : "currentColor"} />
                </g>
            ))}
        </svg>
    )
}

function Tools() {
    const root = useRef<HTMLElement>(null)
    useGSAP(
        () => {
            if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
            gsap.from("[data-tool]", { y: 24, opacity: 0, duration: 0.9, ease: "expo.out", stagger: 0.08, scrollTrigger: { trigger: root.current, start: "top 70%" } })
        },
        { scope: root },
    )
    return (
        <section ref={root} id="tools" className="relative bg-bg px-5 py-28 sm:px-8 sm:py-40">
            <div className="mx-auto max-w-[1200px]">
                <div className="grid gap-6 lg:grid-cols-[1fr_1fr] lg:gap-16">
                    <h2 className="max-w-[13ch] text-[clamp(36px,5vw,72px)] font-medium leading-[1] tracking-[-0.04em]">Three tools. Free, and they run in your tab.</h2>
                    <p className="max-w-[46ch] self-end text-[16px] leading-relaxed text-ink-2">
                        Use the replay when a run broke, the scan before you train on a dataset, and the lab before a new motion goes to the arm. They share the six rules, so a flag means the same thing in each.
                    </p>
                </div>
                <div className="mt-16 grid gap-3 lg:grid-cols-3">
                    {TOOLS_FREE.map((t, i) => (
                        <Link key={t.href} href={t.href} data-tool className="press-row group flex flex-col rounded-2xl border border-[var(--line)] bg-raised p-6 transition-colors duration-200 hover:border-[var(--line-2)]">
                            <div className="flex items-baseline justify-between font-mono text-[12px] text-muted">
                                <span className="num">0{i + 1}</span>
                                <span className="transition-[transform,color] duration-200 ease-[var(--ease-out)] group-hover:translate-x-1 group-hover:text-ink">Open →</span>
                            </div>
                            <div className="mt-8 text-ink">
                                <ToolArt kind={t.art} />
                            </div>
                            <h3 className="mt-8 text-[26px] font-medium tracking-[-0.025em]">{t.name}</h3>
                            <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{t.line}</p>
                            <ul className="mt-6 space-y-2 border-t border-[var(--line)] pt-5 text-[13.5px] text-ink-2">
                                {t.does.map((d) => (
                                    <li key={d} className="flex gap-3">
                                        <span className="mt-[9px] h-px w-3 shrink-0 bg-ink/30" />
                                        {d}
                                    </li>
                                ))}
                            </ul>
                        </Link>
                    ))}
                </div>
            </div>
        </section>
    )
}

const PRO = [
    ["Train on the clean episodes", "Send a scan's clean list to a hosted LeRobot training run and get a checkpoint back."],
    ["Physics replay", "Re-run a recording in MuJoCo, in the browser, to see the contact forces behind a failure."],
    ["Live ROS 2 bridge", "Point it at a running robot through rosbridge and get flagged the moment a rule trips."],
    ["Camera sync", "Wrist and scene cameras lined up with the 3D replay, frame for frame."],
    ["Your own rules", "Write checks in Python or TypeScript and run them next to the six built in."],
    ["Regression check in CI", "Fail a pull request when a new policy trips more rules than the last one on the same eval set."],
    ["Team workspace", "Comments on a moment, shared incident links, and one view across a fleet."],
    ["Long recordings", "Hours of logs streamed from S3 or the robot's disk, instead of loaded into the tab whole."],
]

function Pro() {
    return (
        <section id="pro" className="relative bg-bg px-5 pb-28 sm:px-8 sm:pb-40">
            <div className="mx-auto max-w-[1200px] rounded-3xl border border-[var(--line)] bg-raised/60 p-6 sm:p-12">
                <div className="grid gap-6 lg:grid-cols-[1fr_1fr] lg:gap-16">
                    <div>
                        <p className="flex items-center gap-2 font-mono text-[12px] text-muted">
                            <span className="rounded-full border border-[var(--line-2)] px-2 py-0.5 text-ink">Pro</span>
                            coming later
                        </p>
                        <h2 className="mt-5 max-w-[14ch] text-[clamp(30px,3.6vw,52px)] font-medium leading-[1.02] tracking-[-0.035em]">The parts that need a server.</h2>
                    </div>
                    <p className="max-w-[46ch] self-end text-[15px] leading-relaxed text-ink-2">
                        Training, physics and live robots need compute or a connection we don&apos;t have in a browser tab. None of this is built yet, and the free tools stay free.
                    </p>
                </div>
                <ul className="mt-12 grid border-t border-[var(--line)] sm:grid-cols-2">
                    {PRO.map(([name, line], i) => (
                        <li key={name} className={`flex gap-5 border-b border-[var(--line)] py-6 sm:pr-10 ${i % 2 ? "sm:pl-10 sm:border-l" : ""}`}>
                            <span className="num pt-0.5 font-mono text-[12px] text-muted">{String(i + 1).padStart(2, "0")}</span>
                            <div>
                                <h3 className="text-[16px] font-medium tracking-[-0.01em]">{name}</h3>
                                <p className="mt-1 text-[14px] leading-relaxed text-ink-2">{line}</p>
                            </div>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    )
}

function YourData() {
    return (
        <section id="data" className="relative bg-bg px-5 pb-28 sm:px-8 sm:pb-40">
            <div className="mx-auto max-w-[1200px] border-t border-[var(--line)] pt-20 sm:pt-28">
                <div className="grid gap-12 lg:grid-cols-[1.1fr_1fr] lg:gap-20">
                    <div className="lg:order-2">
                        <h2 className="max-w-[13ch] text-[clamp(36px,5vw,72px)] font-medium leading-[1] tracking-[-0.04em]">Your recordings never leave your laptop.</h2>
                        <p className="mt-6 max-w-[46ch] text-[16px] leading-relaxed text-ink-2">
                            Files are opened in a background worker in your browser. Nothing is uploaded, there's no account, and there are no keys. Close the tab and it's gone.
                        </p>
                        <dl className="mt-10 grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--line)] sm:grid-cols-2">
                            {[
                                ["ROS 2 / Foxglove", ".mcap with sensor_msgs/JointState, in CDR or JSON. Zstd and LZ4 chunks are fine."],
                                ["LeRobot", "The dataset's data/*.parquet. ALOHA and SO-100/101 are recognised."],
                                ["Any arm", "Record /robot_description, or drop the .urdf next to the bag, and we draw it as a skeleton."],
                                ["Commands", "A second joint topic named like a command turns on the lag check."],
                            ].map(([k, v]) => (
                                <div key={k} className="bg-raised p-5">
                                    <dt className="text-[14px] font-medium">{k}</dt>
                                    <dd className="mt-1.5 text-[13.5px] leading-relaxed text-ink-2">{v}</dd>
                                </div>
                            ))}
                        </dl>
                    </div>
                    <div className="lg:order-1">
                        <p className="font-mono text-[12px] text-muted">Or start with one of ours</p>
                        <ul className="mt-5 border-t border-[var(--line)]">
                            {SAMPLES.map((s) => (
                                <li key={s.id} className="border-b border-[var(--line)]">
                                    <Link href={`/replay?sample=${s.id}`} className="press-row row-hover group -mx-3 grid grid-cols-[1fr_auto] items-center gap-4 rounded-xl px-3 py-6">
                                        <span>
                                            <span className="text-[19px] font-medium tracking-[-0.02em]">{s.name}</span>
                                            <span className="mt-1.5 block max-w-[46ch] text-[14px] leading-relaxed text-ink-2">{s.blurb}</span>
                                            <span className="mt-2 block font-mono text-[11.5px] text-muted">{s.licence}</span>
                                        </span>
                                        <span className="text-[20px] text-muted transition-[transform,color] duration-200 ease-[var(--ease-out)] group-hover:translate-x-1 group-hover:text-ink">→</span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>
            </div>
        </section>
    )
}

function End() {
    return (
        <section className="relative bg-bg px-5 pb-[calc(40px+env(safe-area-inset-bottom))] sm:px-8">
            <div className="mx-auto max-w-[1200px] border-t border-[var(--line)] pt-24 sm:pt-36">
                <h2 className="max-w-[16ch] text-[clamp(40px,6.4vw,96px)] font-medium leading-[0.98] tracking-[-0.045em]">
                    Next time it breaks, you&apos;ll know <span className="text-accent-deep">when</span>.
                </h2>
                <Link href="/replay" className="press mt-10 inline-flex h-12 items-center rounded-lg bg-ink px-6 text-[15px] font-medium text-raised shadow-[inset_0_1px_0_rgb(255_255_255/0.12)]">
                    Open the replay
                </Link>
                <footer className="mt-32 grid gap-6 border-t border-[var(--line)] pt-8 text-[13px] text-muted sm:grid-cols-[auto_1fr] sm:gap-16">
                    <Logo size={20} />
                    <div className="grid gap-2 sm:justify-items-end sm:text-right">
                        <p>Built by Manas Dhanawat. A companion to AegisTrace, which does the same job for AI agents.</p>
                        <p>
                            Recordings from{" "}
                            <a className="link-hover underline decoration-ink/20 underline-offset-4" href="https://huggingface.co/lerobot" target="_blank" rel="noreferrer">
                                LeRobot
                            </a>
                            . Robot models from{" "}
                            <a className="link-hover underline decoration-ink/20 underline-offset-4" href="https://github.com/TheRobotStudio/SO-ARM100" target="_blank" rel="noreferrer">
                                TheRobotStudio
                            </a>{" "}
                            and{" "}
                            <a className="link-hover underline decoration-ink/20 underline-offset-4" href="https://github.com/google-deepmind/mujoco_menagerie" target="_blank" rel="noreferrer">
                                MuJoCo Menagerie
                            </a>
                            .
                        </p>
                    </div>
                </footer>
            </div>
        </section>
    )
}

/**
 * The recording's own timeline, pinned to the bottom of the screen while the story runs. The
 * scroll moves the playhead along it; incidents are marked where they happened.
 */
function StoryScale({ incidents }: { incidents: Incident[] }) {
    const root = useRef<HTMLDivElement>(null)
    const head = useRef<HTMLDivElement>(null)
    const fill = useRef<HTMLDivElement>(null)
    const code = useRef<HTMLSpanElement>(null)
    const span = 14
    useEffect(() => {
        let raf = 0
        const loop = () => {
            raf = requestAnimationFrame(loop)
            // Shown only while the story runs: from the first beat until the last incident has had its turn.
            const fail = document.getElementById("fail")?.getBoundingClientRect()
            const find = document.getElementById("find")?.getBoundingClientRect()
            const on = !!fail && !!find && fail.top < innerHeight * 0.5 && find.bottom > innerHeight * 1.02
            if (root.current && root.current.dataset.on !== String(on)) root.current.dataset.on = String(on)
            const x = Math.min(1, Math.max(0, story.shown / span))
            if (head.current) head.current.style.transform = `translateX(${x * 100}cqw)`
            if (fill.current) fill.current.style.transform = `scaleX(${x})`
            if (code.current) code.current.textContent = clock(story.shown)
        }
        raf = requestAnimationFrame(loop)
        return () => cancelAnimationFrame(raf)
    }, [])
    return (
        <div
            ref={root}
            data-on="false"
            className="pointer-events-none fixed inset-x-5 bottom-[calc(16px+env(safe-area-inset-bottom))] z-20 translate-y-2 opacity-0 transition-[opacity,transform] duration-500 ease-[var(--ease-out)] data-[on=true]:translate-y-0 data-[on=true]:opacity-100 sm:inset-x-8 sm:bottom-6"
            aria-hidden
        >
            <div className="mb-2 flex items-baseline justify-between font-mono text-[11px] text-muted">
                <span>
                    <span ref={code} className="num text-ink">
                        00:00.00
                    </span>
                    <span className="ml-2 max-sm:hidden">staged-so101.mcap</span>
                </span>
                <span className="num">00:{span}.00</span>
            </div>
            <div className="relative h-3 [container-type:inline-size]">
                <div className="ticks absolute inset-x-0 bottom-0 h-1.5" />
                <div ref={fill} className="absolute inset-x-0 bottom-0 h-px origin-left bg-ink" />
                {incidents.map((inc) => (
                    <span key={inc.id} className="absolute bottom-0 h-3 w-0.5 -translate-x-1/2 rounded-full bg-accent" style={{ left: `${(inc.t / span) * 100}%` }} />
                ))}
                <div ref={head} className="absolute inset-y-[-4px] left-0 w-0">
                    <span className="absolute inset-y-0 left-0 w-px bg-ink" />
                </div>
            </div>
        </div>
    )
}
