"use client"
// The bar on top of every tool: the mark, the three tools, and whatever the page needs on the right.
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Logo, Mark } from "./logo"

export const TOOLS = [
    { href: "/replay", label: "Replay" },
    { href: "/scan", label: "Dataset scan" },
    { href: "/lab", label: "Motion lab" },
]

export function ToolNav({ className = "" }: { className?: string }) {
    const path = usePathname()
    return (
        <nav className={`flex items-center gap-0.5 rounded-lg border border-[var(--line)] bg-raised/70 p-0.5 text-[12.5px] ${className}`} aria-label="Tools">
            {TOOLS.map((t) => {
                const on = path?.startsWith(t.href)
                return (
                    <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined} className={`press whitespace-nowrap rounded-md px-2.5 py-1.5 ${on ? "bg-ink text-raised" : "link-hover text-ink-2"}`}>
                        {t.label}
                    </Link>
                )
            })}
        </nav>
    )
}

export default function AppBar({ children }: { children?: React.ReactNode }) {
    return (
        <header className="sticky top-0 z-30 flex h-[60px] items-center gap-3 border-b border-[var(--line)] bg-bg/85 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-xl sm:px-6">
            <Link href="/" className="press shrink-0 rounded-md py-1 pr-1" aria-label="Black Box, home">
                <span className="max-sm:hidden">
                    <Logo />
                </span>
                <span className="sm:hidden">
                    <Mark size={24} />
                </span>
            </Link>
            <ToolNav className="max-sm:hidden" />
            <div className="ml-auto flex items-center gap-2">{children}</div>
        </header>
    )
}
