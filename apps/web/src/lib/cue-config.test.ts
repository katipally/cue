import { describe, expect, it } from "vitest"
import { cueConfigFor, soloCueConfig } from "./cue-config"

describe("cueConfigFor", () => {
  it("shows fewer cues when calm and more when detailed", () => {
    const calm = cueConfigFor({ cueDensity: "low" })
    const detailed = cueConfigFor({ cueDensity: "high" })
    expect(calm).toEqual({ threshold: 0.6, debounceMs: 6000 })
    expect(detailed).toEqual({ threshold: 0.45, debounceMs: 3000 })
  })

  it("leaves the engine defaults alone when balanced", () => {
    expect(cueConfigFor({ cueDensity: "normal" })).toEqual({})
  })

  it("starts process nudges early on a mic-only call and keeps the density settings", () => {
    expect(soloCueConfig(cueConfigFor({ cueDensity: "high" }))).toEqual({ threshold: 0.45, debounceMs: 3000, processAfter: 4 })
  })
})
