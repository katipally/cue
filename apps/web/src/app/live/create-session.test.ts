import { describe, expect, it } from "vitest"
import { createMemoryStore } from "@/lib/dev-services"
import { createSession, isReady } from "./create-session"
import type { EngineDeps } from "./engine-deps"

describe("createSession", () => {
  it("waits for engines in live and practice mode", () => {
    const store = createMemoryStore()
    expect(createSession({ mode: "live", store, deps: {} })).toBeNull()
    expect(isReady({ mode: "practice", deps: {} })).toBe(false)
  })

  it("builds a practice call with no cue engine, as the coach has none", () => {
    const deps = { stt: {}, sources: [{}], practice: {} } as unknown as EngineDeps
    expect(isReady({ mode: "practice", deps })).toBe(true)
    expect(createSession({ mode: "practice", store: createMemoryStore(), deps })).not.toBeNull()
  })
})
