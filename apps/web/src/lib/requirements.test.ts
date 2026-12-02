import { describe, expect, it } from "vitest"
import { aiStatus, installPercent, modelsStatus } from "./requirements"

const models = (patch: Partial<Parameters<typeof modelsStatus>[0]> = {}) => ({ phase: "missing" as const, callReady: false, totalBytes: 200_000_000, loadedBytes: 0, storedBytes: 0, ...patch })

describe("modelsStatus", () => {
  it("is checking until the device has been read", () => {
    expect(modelsStatus(models({ phase: "checking" }))).toEqual({ state: "checking", text: "Checking" })
  })

  it("is not installed when the required models are missing", () => {
    expect(modelsStatus(models())).toEqual({ state: "todo", text: "Not installed" })
    expect(modelsStatus(models({ phase: "error" }))).toEqual({ state: "todo", text: "Not installed" })
  })

  it("shows a percent while installing and 100 while verifying", () => {
    expect(modelsStatus(models({ phase: "downloading", loadedBytes: 50_000_000 }))).toEqual({ state: "busy", text: "Installing 25%" })
    expect(modelsStatus(models({ phase: "verifying", loadedBytes: 200_000_000 }))).toEqual({ state: "busy", text: "Installing 100%" })
  })

  it("is installed with its size once a call can run, even without the optional models", () => {
    expect(modelsStatus(models({ callReady: true, storedBytes: 150_000_000 }))).toEqual({ state: "done", text: "Installed (150 MB)" })
  })

  it("never divides by zero", () => {
    expect(installPercent({ phase: "downloading", totalBytes: 0, loadedBytes: 0 })).toBe(0)
  })
})

describe("aiStatus", () => {
  const base = { loaded: true, connected: false, provider: "openai" as const, model: "gpt-x" }

  it("covers checking, not connected and connected", () => {
    expect(aiStatus({ ...base, loaded: false })).toEqual({ state: "checking", text: "Checking" })
    expect(aiStatus(base)).toEqual({ state: "todo", text: "Not connected" })
    expect(aiStatus({ ...base, connected: true })).toEqual({ state: "done", text: "Connected (OpenAI, gpt-x)" })
  })
})
