import { defineConfig, devices } from "@playwright/test"

// E2E_TARGET=static runs against apps/web/out (build it first with NEXT_PUBLIC_CUE_ALLOW_DEV=1) instead of next dev.
// Specs opt into in-memory services with ?dev=1, so history-real runs on the real store on both targets.
const isStatic = process.env.E2E_TARGET === "static"
const port = isStatic ? 3101 : 3100

export default defineConfig({
  testDir: "./e2e",
  use: { baseURL: `http://localhost:${port}` },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: isStatic ? `node scripts/serve-static.mjs apps/web/out ${port}` : `pnpm --filter @cue/web dev --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
