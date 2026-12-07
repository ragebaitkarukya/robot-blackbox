import type { Metadata } from "next"
import Scan from "@/components/scan"

export const metadata: Metadata = { title: "Dataset scan · Black Box" }

export default function Page() {
    return <Scan />
}
