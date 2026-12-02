import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

// Generous so CPU-heavy tests survive many workers on a busy machine; a hung test still fails.
const testTimeout = 30_000

export default defineConfig({
  test: {
    projects: [
      { test: { name: "packages", include: ["packages/*/src/**/*.test.ts"], environment: "node", testTimeout } },
      {
        oxc: { jsx: { runtime: "automatic" } },
        resolve: { alias: { "@": fileURLToPath(new URL("./apps/web/src", import.meta.url)) } },
        test: {
          name: "web",
          include: ["apps/web/src/**/*.test.{ts,tsx}"],
          environment: "jsdom",
          testTimeout,
          setupFiles: ["./apps/web/vitest.setup.ts"],
        },
      },
    ],
  },
})
