// A file passed from one page to another without a round trip: the scan and the lab put a
// recording here, then route to /replay?from=handoff, which picks it up on mount.
export type Handoff = { file: File; episode?: number }

let pending: Handoff | null = null

export function give(h: Handoff) {
    pending = h
}

export function take() {
    const h = pending
    pending = null
    return h
}
