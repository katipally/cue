import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { NextConfig } from "next"
import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js"

// public/_headers is the one source for the response headers (COOP and COEP make the page cross-origin
// isolated, which WASM threads need; the rest is CSP and hardening). Static hosts read it as is
// (Cloudflare Pages) or through the copy in vercel.json. Only `next dev` has a server to send them.
function devHeaders() {
  const text = readFileSync(join(process.cwd(), "public/_headers"), "utf8")
  return [...text.matchAll(/^\s+([\w-]+): (.*)$/gm)].map(([, key = "", value = ""]) => ({
    key,
    // HMR talks over a websocket.
    value: key === "Content-Security-Policy" ? value.replace("connect-src ", "connect-src ws: ") : value,
  }))
}

export default (phase: string): NextConfig => ({
  output: "export",
  images: { unoptimized: true },
  // `next dev` would otherwise write an AGENTS.md when it detects a coding agent.
  agentRules: false,
  transpilePackages: ["@cue/shared", "@cue/core", "@cue/ui"],
  ...(phase === PHASE_DEVELOPMENT_SERVER && {
    headers: async () => [{ source: "/:path*", headers: devHeaders() }],
  }),
})
