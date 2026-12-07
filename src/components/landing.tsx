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
    time: 0,
    view: { focus: HOME, azimuth: 0.55, elevation: 0.3, distance: 1.25, shift: 0.17 } as View,
    trail: "past" as "past" | "all",
    idle: true,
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
        document.body.classList.add("grain")
        return () => document.body.classList.remove("grain")
    }, [])

    useEffect(() => {
        if (!open) return
        return startSmooth()
    }, [open])

    // The hero keeps breathing: a slow drift while nobody is scrolling the story yet.
    useEffect(() => {
        let raf = 0
        const t0 = performance.now()
        const loop = (now: number) => {
            if (story.idle) story.view = { ...story.view, azimuth: 0.55 + Math.sin((now - t0) / 6000) * 0.12 }
            raf = requestAnimationFrame(loop)
        }
        raf = requestAnimationFrame(loop)
        return () => cancelAnimationFrame(raf)
    }, [])

    const steps: LoadStep[] = [
        { label: "Reading the recording", weight: 3, frac: analysis ? 1 : load?.step === "fetch" ? load.frac / 0.7 : load ? 1 : 0 },
        { label: "Checking every frame", weight: 1, frac: analysis ? 1 : 0 },
        { label: "Building the arm", weight: 4, frac: loaded ? 1 : meshes },
        { label: "Setting the type", weight: 1, frac: fonts },
    ]

    const getTime = useCallback(() => story.time, [])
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
            <main className="relative z-10">
                <Hero show={open} />
                <Fail />
                <Rewind />
                <Find incidents={incidents} onCurrent={setCurrent} />
                <Rules />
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
    // Once the story is behind us, the header needs a floor of its own to sit on.
    const [solid, setSolid] = useState(false)
    useEffect(() => {
        const on = () => setSolid((document.querySelector("#rules")?.getBoundingClientRect().top ?? 1e9) < 64)
        on()
        window.addEventListener("scroll", on, { passive: true })
        return () => window.removeEventListener("scroll", on)
    }, [])
    return (
        <header className={`fixed inset-x-0 top-0 z-30 flex h-16 items-center justify-between border-b px-5 transition-colors duration-300 sm:px-8 ${solid ? "border-[var(--line)] bg-bg/80 backdrop-blur-xl" : "border-transparent"}`}>
            <a href="#top" onClick={(e) => (e.preventDefault(), scrollToTarget(0))} className="press rounded-md" aria-label="Black Box, back to top">
                <Logo />
            </a>
            <nav className="flex items-center gap-1 text-[13px]">
                <a href="#rules" onClick={(e) => (e.preventDefault(), scrollToTarget("#rules"))} className="press link-hover rounded-md px-3 py-2 text-ink-2 max-sm:hidden">
                    How it decides
                </a>
                <a href="#data" onClick={(e) => (e.preventDefault(), scrollToTarget("#data"))} className="press link-hover rounded-md px-3 py-2 text-ink-2 max-sm:hidden">
                    Your data
                </a>
                <Link href="/replay" className="press ml-2 rounded-lg bg-ink px-3.5 py-2 font-medium text-bg">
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
                    <span data-w className={`inline-block will-change-transform ${accent.includes(w.replace(/[.,]/g, "")) ? "text-accent" : ""}`}>
                        {w}
                        {" "}
                    </span>
                </span>
            ))}
        </>
    )
}

function Hero({ show }: { show: boolean }) {
    const root = useRef<HTMLElement>(null)
    useGSAP(
        () => {
            if (!show) return
            const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
            gsap.timeline({ delay: 0.15 })
                .from("[data-w]", { yPercent: reduce ? 0 : 110, opacity: reduce ? 0 : 1, duration: 1, ease: "expo.out", stagger: 0.035 })
                .from("[data-fade]", { opacity: 0, y: reduce ? 0 : 10, duration: 0.7, ease: "power3.out", stagger: 0.08 }, "-=0.6")
        },
        { scope: root, dependencies: [show] },
    )
    return (
        <section ref={root} id="top" className={`relative flex h-svh flex-col justify-end px-5 pb-10 sm:px-8 sm:pb-14 ${show ? "" : "invisible"}`}>
            <div className="grid items-end gap-8 lg:grid-cols-[1fr_auto]">
                <div>
                    <p data-fade className="mb-5 font-mono text-[12px] text-muted">
                        A flight recorder for robots
                    </p>
                    <h1 className="max-w-[14ch] text-[clamp(44px,7.4vw,112px)] font-medium leading-[0.95] tracking-[-0.045em]">
                        <Words text="Find the second your robot went wrong." accent={["wrong"]} />
                    </h1>
                </div>
                <div className="max-w-[34ch] lg:pb-3">
                    <p data-fade className="text-[15px] leading-relaxed text-ink-2">
                        Drop in a recording. Black Box replays it in 3D, marks every moment something went wrong, and tells you what happened in a sentence.
                    </p>
                    <div data-fade className="mt-6 flex items-center gap-3">
                        <Link href="/replay" className="press rounded-lg bg-ink px-4 py-2.5 text-[14px] font-medium text-bg">
                            Open the replay
                        </Link>
                        <button onClick={() => scrollToTarget("#fail")} className="press link-hover flex items-center gap-2 rounded-lg px-2 py-2.5 text-[14px] text-ink-2">
                            <span className="relative block h-6 w-px overflow-hidden bg-white/15">
                                <span className="absolute inset-x-0 top-0 h-1/3 bg-ink" style={{ animation: "cue 1.8s var(--ease-out) infinite" }} />
                            </span>
                            Watch one fail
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
                    scrub: reduce ? true : 0.5,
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

function Fail() {
    const root = useRef<HTMLElement>(null)
    useBeat(root, (p) => {
        story.idle = p <= 0.02
        story.trail = "past"
        // The run plays out under the first two lines and has frozen by the time the second one lands.
        story.time = Math.min(STOP + 1.5, (p / 0.36) * STOP)
        story.view = { focus: HOME, azimuth: 0.55 + p * 0.85, elevation: 0.3 + p * 0.06, distance: 1.25 - p * 0.3, shift: 0.17 }
    }, true)
    return (
        <section ref={root} id="fail" className="relative" style={{ height: "340svh" }}>
            <div className="sticky top-0 h-svh px-5 sm:px-8">
                <div className="grid h-full content-end pb-[14svh] lg:content-center lg:pb-[12svh]">
                    <div className="grid max-w-[15ch] text-[clamp(32px,4.6vw,68px)] font-medium leading-[1.02] tracking-[-0.035em]">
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
        <div className="pointer-events-none absolute bottom-10 left-5 hidden w-[min(440px,34vw)] lg:block xl:left-8" aria-hidden>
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
        story.time = STOP * (1 - Math.min(1, p * 1.15))
        story.view = { focus: HOME, azimuth: 1.4 - p * 1.1, elevation: 0.36, distance: 0.95 + p * 0.1, shift: -0.17 }
        if (code.current) code.current.textContent = clock(story.time)
    })
    return (
        <section ref={root} id="rewind" className="relative" style={{ height: "240svh" }}>
            <div className="sticky top-0 h-svh px-5 sm:px-8">
                <div className="grid h-full content-end justify-items-end pb-[14svh] text-right lg:content-center lg:pb-0">
                    <div className="grid max-w-[14ch] text-[clamp(32px,4.6vw,68px)] font-medium leading-[1.02] tracking-[-0.035em]">
                        <p data-line className="col-start-1 row-start-1">
                            <Words text="So play it backwards." />
                        </p>
                        <p data-line className="col-start-1 row-start-1">
                            <Words text="Every joint, every frame, rebuilt from the log." />
                        </p>
                    </div>
                </div>
                <p className="absolute bottom-10 left-5 font-mono text-[13px] text-muted sm:left-8">
                    <span className="mr-3 inline-block size-1.5 -translate-y-px rounded-full bg-accent align-middle" />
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
        <section ref={root} id="find" className="relative" style={{ height: `${n * 115}svh` }}>
            <div className="sticky top-0 h-svh overflow-hidden px-5 sm:px-8">
                <div className="absolute left-5 top-24 sm:left-8">
                    <p className="font-mono text-[12px] text-muted">The black box found</p>
                    <p className="mt-1 flex gap-1.5" aria-hidden>
                        {Array.from({ length: n }, (_, i) => (
                            <span key={i} className={`h-px w-7 transition-colors duration-300 ${i <= at ? "bg-accent" : "bg-white/15"}`} />
                        ))}
                    </p>
                </div>
                {incidents.map((inc, i) => (
                    <FoundCard key={inc.id} inc={inc} index={i} total={n} on={i === at} />
                ))}
            </div>
        </section>
    )
}

function FoundCard({ inc, index, total, on }: { inc: Incident; index: number; total: number; on: boolean }) {
    const right = index % 2 === 0
    return (
        <article
            className={`absolute bottom-8 w-[min(420px,calc(100vw-40px))] transition-[opacity,transform] duration-500 ease-[var(--ease-out)] sm:bottom-auto sm:top-1/2 ${right ? "right-5 sm:right-8" : "left-5 sm:left-8"} ${on ? "opacity-100 sm:-translate-y-1/2" : "pointer-events-none translate-y-3 opacity-0 sm:-translate-y-[46%]"}`}
            aria-hidden={!on}
        >
            <div className="panel rounded-2xl p-5 sm:p-6">
                <div className="flex items-baseline justify-between font-mono text-[12px]">
                    <span className="flex items-center gap-2 text-ink-2">
                        <span className="size-1.5 rounded-full bg-accent" />
                        {RULES[inc.rule].name}
                    </span>
                    <span className="num text-muted">
                        {clock(inc.t)} · {index + 1}/{total}
                    </span>
                </div>
                <h3 className="mt-4 text-[clamp(24px,2.4vw,32px)] font-medium leading-[1.08] tracking-[-0.03em]">{inc.title}</h3>
                <p className="mt-3 text-[15px] leading-[1.55] text-ink-2">{inc.detail}</p>
            </div>
        </article>
    )
}

function Rules() {
    const root = useRef<HTMLElement>(null)
    useGSAP(
        () => {
            const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
            if (reduce) return
            gsap.utils.toArray<HTMLElement>("[data-rule]", root.current).forEach((row) => {
                gsap.from(row.children, {
                    y: 28,
                    opacity: 0,
                    duration: 0.9,
                    ease: "expo.out",
                    stagger: 0.08,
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
        <section ref={root} id="rules" className="relative bg-bg px-5 py-28 sm:px-8 sm:py-40">
            <div className="mx-auto max-w-[1200px]">
                <div className="grid gap-6 lg:grid-cols-[1fr_1fr] lg:gap-16">
                    <h2 className="max-w-[12ch] text-[clamp(36px,5vw,72px)] font-medium leading-[1] tracking-[-0.04em]">No model. Six rules you can read.</h2>
                    <p className="max-w-[46ch] self-end text-[16px] leading-relaxed text-ink-2">
                        When a robot fails you need to trust the answer, so there's nothing clever here. Every check is a threshold on the recording, and every flag tells you which threshold it crossed and by how much.
                    </p>
                </div>
                <ol className="mt-20 border-t border-[var(--line)]">
                    {rows.map(([id, r], i) => (
                        <li key={id} data-rule className={`grid gap-3 border-b border-[var(--line)] py-8 sm:grid-cols-[80px_1fr_1.3fr] sm:gap-10 sm:py-10 ${i % 2 ? "sm:[&>*:nth-child(2)]:order-3 sm:[&>*:nth-child(3)]:order-2" : ""}`}>
                            <span className="num font-mono text-[13px] text-muted">0{i + 1}</span>
                            <div>
                                <h3 className="text-[clamp(22px,2.2vw,30px)] font-medium tracking-[-0.025em]">{r.name}</h3>
                                <p className="num mt-2 font-mono text-[13px] text-accent">{example[id]}</p>
                            </div>
                            <p className="max-w-[52ch] text-[15px] leading-relaxed text-ink-2">{r.how}</p>
                        </li>
                    ))}
                </ol>
                <p className="mt-10 max-w-[60ch] text-[14px] leading-relaxed text-muted">
                    We checked them against the staged recording above, where we broke the arm on purpose at known times. They find all four moments and nothing else. On 73 real episodes from LeRobot they flag a handful, mostly a cheap arm lagging behind its operator.
                </p>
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
                                <div key={k} className="bg-bg p-5">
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
                                        <span className="text-[20px] text-muted transition-transform duration-200 ease-[var(--ease-out)] group-hover:translate-x-1 group-hover:text-ink">→</span>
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
        <section className="relative bg-bg px-5 pb-10 sm:px-8">
            <div className="mx-auto max-w-[1200px] border-t border-[var(--line)] pt-24 sm:pt-36">
                <h2 className="max-w-[16ch] text-[clamp(40px,6.4vw,96px)] font-medium leading-[0.98] tracking-[-0.045em]">
                    Next time it breaks, you&apos;ll know <span className="text-accent">when</span>.
                </h2>
                <Link href="/replay" className="press mt-10 inline-flex rounded-lg bg-ink px-5 py-3 text-[15px] font-medium text-bg">
                    Open the replay
                </Link>
                <footer className="mt-32 grid gap-6 border-t border-[var(--line)] pt-8 text-[13px] text-muted sm:grid-cols-[auto_1fr] sm:gap-16">
                    <Logo size={20} />
                    <div className="grid gap-2 sm:justify-items-end sm:text-right">
                        <p>Built by Manas Dhanawat. A companion to AegisTrace, which does the same job for AI agents.</p>
                        <p>
                            Recordings from{" "}
                            <a className="link-hover underline decoration-white/20 underline-offset-4" href="https://huggingface.co/lerobot" target="_blank" rel="noreferrer">
                                LeRobot
                            </a>
                            . Robot models from{" "}
                            <a className="link-hover underline decoration-white/20 underline-offset-4" href="https://github.com/TheRobotStudio/SO-ARM100" target="_blank" rel="noreferrer">
                                TheRobotStudio
                            </a>{" "}
                            and{" "}
                            <a className="link-hover underline decoration-white/20 underline-offset-4" href="https://github.com/google-deepmind/mujoco_menagerie" target="_blank" rel="noreferrer">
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
