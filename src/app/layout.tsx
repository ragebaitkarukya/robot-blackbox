import type { Metadata, Viewport } from "next"
import { GeistSans } from "geist/font/sans"
import { GeistMono } from "geist/font/mono"
import "./globals.css"

export const metadata: Metadata = {
    title: "Black Box · A flight recorder for robots",
    description:
        "Drop in a robot recording and watch it replayed in 3D. The black box marks the moments something went wrong and explains each one in a sentence.",
    openGraph: {
        title: "Black Box · A flight recorder for robots",
        description: "Replay robot recordings in 3D and find the moment it went wrong.",
        type: "website",
    },
    icons: { icon: "/icon.svg" },
}

export const viewport: Viewport = {
    themeColor: "#efeeea",
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
            <body>{children}</body>
        </html>
    )
}
