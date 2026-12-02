import { ApiError, AuthError, CorsError, NetworkError, RateLimitError } from "@cue/core"
import { afterEach, describe, expect, it, vi } from "vitest"
import { clearModelCaches, createRealServices, describeFailure } from "./real-services"

afterEach(() => vi.unstubAllGlobals())

describe("describeFailure", () => {
  it.each([
    [new AuthError("bad", 401), "invalid_key"],
    [new RateLimitError("slow down"), "rate_limited"],
    [new NetworkError("Offline"), "network"],
    [new CorsError("blocked"), "network"],
    [new ApiError("model: nope", 404), "model_not_found"],
    [new ApiError("The model `nope` does not exist", 400), "model_not_found"],
    [new ApiError("overloaded", 529), "other"],
    [new ApiError("Bad request: missing field", 400), "other"],
  ])("maps %s to %s", (error, reason) => {
    expect(describeFailure(error, "nope").reason).toBe(reason)
  })

  it("names the model it could not find", () => {
    expect(describeFailure(new ApiError("x", 404), "gpt-nope").message).toContain("gpt-nope")
  })

  it("passes unknown messages through", () => {
    expect(describeFailure(new ApiError("overloaded", 529), "m").message).toBe("overloaded")
  })
})

describe("testConnection", () => {
  const respond = (status: number, headers: Record<string, string> = {}) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "nope" } }), { status, headers })))

  it("rejects an empty key without a request", async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal("fetch", fetchSpy)
    const result = await createRealServices().testConnection("anthropic", "", "  ")
    expect(result).toMatchObject({ ok: false, reason: "invalid_key" })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it.each([
    [401, {}, "invalid_key"],
    [404, {}, "model_not_found"],
    [429, { "retry-after": "60" }, "rate_limited"],
  ])("maps HTTP %i to %s", async (status, headers, reason) => {
    respond(status, headers)
    expect(await createRealServices().testConnection("openai", "gpt-x", "sk-test")).toMatchObject({ ok: false, reason })
  })

  it("reports an unreachable host as network", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))))
    expect(await createRealServices().testConnection("groq", "", "gsk-test")).toMatchObject({ ok: false, reason: "network" })
  })
})

describe("clearModelCaches", () => {
  const files = [
    { id: "a", label: "A", url: "https://x/a", bytes: 1, cache: "speech-cache", engine: "stt" as const },
    { id: "b", label: "B", url: "https://x/b", bytes: 1, cache: "phonon-tts-v1", engine: "tts" as const },
  ]
  const stubCaches = (stuck: string[]) => {
    const names = new Set(["moonshine-models-v1", "speech-cache", "phonon-tts-v1", "other"])
    vi.stubGlobal("caches", {
      delete: async (n: string) => !stuck.includes(n) && names.delete(n),
      has: async (n: string) => names.has(n),
    })
    return names
  }

  it("removes every model bucket, old ones too, and leaves unrelated ones", async () => {
    const names = stubCaches([])
    await clearModelCaches(files)
    expect([...names]).toEqual(["other"])
  })

  it("rejects when a bucket survives", async () => {
    stubCaches(["speech-cache"])
    await expect(clearModelCaches(files)).rejects.toThrow(/speech-cache/)
  })
})
