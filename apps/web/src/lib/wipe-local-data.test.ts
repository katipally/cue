import { describe, expect, it, vi } from "vitest"
import { FIRST_RUN_ROUTE, type WipeEnv, wipeLocalData } from "./wipe-local-data"

function setup({ keepCache = false, keepDb = false, modelsInUse = false } = {}) {
  const calls: string[] = []
  const dbs = new Set(["cue", "other"])
  const cacheNames = new Set(["phonon-tts-v1", "cue-speech-v1"])
  const storage = () => {
    let n = 2
    return { get length() { return n }, clear: vi.fn(() => { calls.push("storage.clear"); n = 0 }) }
  }
  const env: WipeEnv = {
    indexedDB: {
      databases: async () => [...dbs].map((name) => ({ name })),
      deleteDatabase: (name: string) => {
        calls.push(`db.delete ${name}`)
        const req = {} as IDBOpenDBRequest
        queueMicrotask(() => {
          if (!keepDb) dbs.delete(name)
          req.onsuccess?.({} as Event)
        })
        return req
      },
    },
    caches: {
      keys: async () => [...cacheNames],
      delete: async (k: string) => {
        calls.push(`cache.delete ${k}`)
        if (!keepCache) cacheNames.delete(k)
        return true
      },
    },
    localStorage: storage(),
    sessionStorage: storage(),
    navigate: vi.fn((p: string) => void calls.push(`navigate ${p}`)),
  }
  const services = {
    modelsInUse,
    reset: vi.fn(async () => void calls.push("reset")),
    store: { deleteAll: vi.fn(async () => void calls.push("store.deleteAll")) },
  }
  return { env, services: services as never, calls, reset: services.reset }
}

describe("wipeLocalData", () => {
  it("disposes engines first, deletes every database and cache, clears storage, then lands on first run", async () => {
    const { env, services, calls } = setup()
    await wipeLocalData(services, env)
    expect(calls).toEqual([
      "reset",
      "store.deleteAll",
      "db.delete cue",
      "db.delete other",
      "cache.delete phonon-tts-v1",
      "cache.delete cue-speech-v1",
      "storage.clear",
      "storage.clear",
      `navigate ${FIRST_RUN_ROUTE}`,
    ])
  })

  it("refuses during a call and touches nothing", async () => {
    const { env, services, reset } = setup({ modelsInUse: true })
    await expect(wipeLocalData(services, env)).rejects.toThrow("End the call first.")
    expect(reset).not.toHaveBeenCalled()
    expect(env.navigate).not.toHaveBeenCalled()
  })

  it("names what survived and does not navigate", async () => {
    const { env, services } = setup({ keepCache: true, keepDb: true })
    await expect(wipeLocalData(services, env)).rejects.toThrow(/database cue.*cache phonon-tts-v1/)
    expect(env.navigate).not.toHaveBeenCalled()
  })

  it("falls back to the app database when the browser cannot list databases", async () => {
    const { env, services, calls } = setup()
    delete (env.indexedDB as { databases?: unknown }).databases
    await wipeLocalData(services, env)
    expect(calls).toContain("db.delete cue")
    expect(calls).not.toContain("db.delete other")
  })
})
