"use client"
// One Lenis instance drives page scroll; GSAP's ticker drives Lenis, so ScrollTrigger and the scroll never disagree.
import Lenis from "lenis"
import gsap from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"

let lenis: Lenis | null = null

export function startSmooth() {
    if (lenis || typeof window === "undefined") return () => {}
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {}
    lenis = new Lenis({ lerp: 0.09, wheelMultiplier: 0.9, syncTouch: false })
    lenis.on("scroll", ScrollTrigger.update)
    const tick = (t: number) => lenis?.raf(t * 1000)
    gsap.ticker.add(tick)
    gsap.ticker.lagSmoothing(0)
    return () => {
        gsap.ticker.remove(tick)
        lenis?.destroy()
        lenis = null
    }
}

export function scrollToTarget(target: string | HTMLElement | number, immediate = false) {
    if (lenis) {
        lenis.scrollTo(target, { immediate, duration: 1.6, easing: (t) => 1 - Math.pow(1 - t, 4) })
        return
    }
    if (typeof target === "number") window.scrollTo({ top: target })
    else {
        const el = typeof target === "string" ? document.querySelector(target) : target
        el?.scrollIntoView({ behavior: immediate ? "auto" : "smooth", block: "start" })
    }
}
