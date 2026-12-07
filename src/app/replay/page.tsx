import type { Metadata } from "next"
import Replay from "@/components/replay"

export const metadata: Metadata = { title: "Replay · Black Box" }

export default function Page() {
    return <Replay />
}
