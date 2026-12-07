import type { NextConfig } from "next"

const config: NextConfig = {
    reactStrictMode: true,
    transpilePackages: ["three"],
    async headers() {
        // Recordings and robot meshes never change under the same name, so let browsers keep them.
        return [{ source: "/(samples|robots)/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }] }]
    },
}

export default config
