import { afterEach, describe, expect, it, vi } from "vitest"
import { createModelManager, type ModelFile, type ModelHost } from "./models"
import type { Services } from "./services"

const file = (id: string, label: string, bytes: number, engine: ModelFile["engine"]): ModelFile => ({ id, label, url: `https://cdn.test/${id}`, bytes, cache: `${engine}-cache`, engine })
const FILES = [file("a", "Speech recognition", 600, "stt"), file("b", "Speech recognition", 400, "stt"), file("c", "Voice", 300, "tts"), file("d", "Turn detection", 100, "turn")]
const TOTAL = 1400

/** A CDN that honours Range, and can cut one file short once. */
function fakeHost(opts: { online?: boolean; free?: number; cut?: { id: string; after: number } } = {}) {
  const store = new Map<string, Map<string, Response>>()
  let cut = opts.cut
  const requests: { url: string; range: string | null }[] = []
  const host: ModelHost = {
    online: () => opts.online ?? true,
    persist: vi.fn(),
    estimate: async () => (opts.free === undefined ? undefined : { usage: 0, quota: opts.free }),
    openCache: async (name) => {
      const bucket = store.get(name) ?? store.set(name, new Map()).get(name)!
      return {
        match: async (url: string) => bucket.get(url)?.clone(),
        put: async (url: string, res: Response) => void bucket.set(url, res),
        delete: async (url: string) => bucket.delete(url),
      } as unknown as Cache
    },
    fetch: (async (url: string, init: RequestInit) => {
      const range = new Headers(init.headers).get("Range")
      requests.push({ url, range })
      const size = FILES.find((f) => f.url === url)!.bytes
      const from = range ? Number(/bytes=(\d+)-/.exec(range)![1]) : 0
      const body = Uint8Array.from({ length: size }, (_, i) => i % 251).slice(from)
      const limit = cut && url.endsWith(`/${cut.id}`) ? cut.after : undefined
      if (limit !== undefined) cut = undefined
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(limit !== undefined && limit < body.length ? body.slice(0, limit) : body)
        },
        pull(c) {
          if (limit !== undefined && limit < body.length) c.error(new TypeError("network lost"))
          else c.close()
        },
      })
      return new Response(stream, { status: range ? 206 : 200, headers: { etag: '"v1"', ...(range && { "content-range": `bytes ${from}-${size - 1}/${size}` }) } })
    }) as unknown as typeof fetch,
  }
  return { host, store, requests }
}

function fakeServices(host: ModelHost, over: Partial<Services> = {}) {
  const loadStt = vi.fn(async () => {})
  const loadTts = vi.fn(async () => {})
  const unloadEngines = vi.fn(async () => {})
  const services = { modelFiles: async () => FILES, modelHost: host, loadStt, loadTts, unloadEngines, ...over } as unknown as Services
  return { services, loadStt, loadTts, unloadEngines }
}

const item = (m: ReturnType<typeof createModelManager>, label: string) => m.getSnapshot().items.find((i) => i.label === label)!

afterEach(() => vi.restoreAllMocks())

describe("model manager", () => {
  it("starts checking, then lists one row per label with real sizes", async () => {
    const m = createModelManager(fakeServices(fakeHost().host).services)
    expect(m.getSnapshot().phase).toBe("checking")
    await m.refresh()
    expect(m.getSnapshot()).toMatchObject({ phase: "missing", totalBytes: TOTAL, loadedBytes: 0, ready: false })
    expect(m.getSnapshot().items.map((i) => [i.label, i.bytes])).toEqual([["Speech recognition", 1000], ["Voice", 300], ["Turn detection", 100]])
  })

  it("is ready from the cache on a cold start without any download", async () => {
    const { host, requests } = fakeHost()
    await createModelManager(fakeServices(host).services).download()
    const again = createModelManager(fakeServices(host).services)
    await again.refresh()
    expect(again.getSnapshot()).toMatchObject({ phase: "ready", ready: true })
    expect(requests).toHaveLength(FILES.length)
  })

  it("treats a cached file of the wrong size as missing", async () => {
    const { host } = fakeHost()
    await (await host.openCache("stt-cache")).put(FILES[0]!.url, new Response("x", { headers: { "content-length": "5" } }))
    const m = createModelManager(fakeServices(host).services)
    await m.refresh()
    expect(item(m, "Speech recognition").phase).toBe("missing")
  })

  it("downloads everything in parallel with combined byte progress, caches under each URL and warms both engines", async () => {
    const { host, store, requests } = fakeHost()
    const { services, loadStt, loadTts } = fakeServices(host)
    const m = createModelManager(services)
    let clock = 0
    vi.spyOn(performance, "now").mockImplementation(() => (clock += 200))
    const seen: number[] = []
    m.subscribe(() => seen.push(m.getSnapshot().loadedBytes))
    await m.download()
    expect(m.getSnapshot()).toMatchObject({ phase: "ready", loadedBytes: TOTAL, ready: true })
    expect(Math.max(...seen)).toBe(TOTAL)
    expect(seen.some((n) => n > 0 && n < TOTAL)).toBe(true)
    expect(requests).toHaveLength(FILES.length)
    expect([...store.values()].map((b) => b.size)).toEqual([2, 1, 1])
    expect(loadStt).toHaveBeenCalledOnce()
    expect(loadTts).toHaveBeenCalledOnce()
    expect(host.persist).toHaveBeenCalled()
  })

  it("resumes an interrupted file with a Range request and fetches only what failed", async () => {
    const { host, requests } = fakeHost({ cut: { id: "a", after: 250 } })
    const m = createModelManager(fakeServices(host).services)
    await m.download()
    expect(m.getSnapshot().phase).toBe("error")
    expect(item(m, "Speech recognition").phase).toBe("error")
    expect(item(m, "Voice").phase).toBe("ready")
    await m.download()
    expect(m.getSnapshot().phase).toBe("ready")
    expect(requests.filter((r) => r.url.endsWith("/a")).map((r) => r.range)).toEqual([null, "bytes=250-"])
    expect(requests).toHaveLength(FILES.length + 1)
  })

  it("fails a download whose size is wrong and starts it clean next time", async () => {
    const { host, requests } = fakeHost()
    const wrong = [{ ...FILES[0]!, bytes: 999 }]
    const m = createModelManager(fakeServices(host, { modelFiles: async () => wrong }).services)
    await m.download()
    expect(m.getSnapshot().message).toMatch(/expected 999/)
    await m.download()
    expect(requests.map((r) => r.range)).toEqual([null, null])
  })

  it("clears the files of an engine that will not load them", async () => {
    const { host, store } = fakeHost()
    const { services } = fakeServices(host, { loadTts: async () => Promise.reject(new Error("bad weights")) })
    const m = createModelManager(services)
    await m.download()
    expect(m.getSnapshot()).toMatchObject({ phase: "error", message: expect.stringMatching(/bad weights.*cleared/) })
    expect(store.get("tts-cache")!.size).toBe(0)
    expect(store.get("stt-cache")!.size).toBe(2)
    expect(item(m, "Voice").phase).toBe("missing")
  })

  it("says so when offline and downloads nothing", async () => {
    const { host, requests } = fakeHost({ online: false })
    const m = createModelManager(fakeServices(host).services)
    await m.download()
    expect(m.getSnapshot()).toMatchObject({ phase: "error", message: expect.stringMatching(/offline/i) })
    expect(requests).toEqual([])
  })

  it("refuses to start without enough free space", async () => {
    const { host, requests } = fakeHost({ free: 500 })
    const m = createModelManager(fakeServices(host).services)
    await m.download()
    expect(m.getSnapshot().message).toMatch(/Not enough free space/)
    expect(requests).toEqual([])
  })

  it("reports a pace and time left while downloading", async () => {
    const { host } = fakeHost()
    const m = createModelManager(fakeServices(host).services)
    let clock = 0
    vi.spyOn(performance, "now").mockImplementation(() => (clock += 1000))
    const etas: (number | null)[] = []
    m.subscribe(() => etas.push(m.getSnapshot().etaSeconds))
    await m.download()
    expect(etas.some((e) => e !== null && e > 0)).toBe(true)
  })

  describe("removal", () => {
    const urls = (store: Map<string, Map<string, Response>>, bucket: string) => [...(store.get(bucket)?.keys() ?? [])].map((u) => u.split("/").pop())

    async function downloaded(over: Partial<Services> = {}) {
      const fake = fakeHost()
      const svc = fakeServices(fake.host, over)
      const m = createModelManager(svc.services)
      await m.download()
      return { ...fake, ...svc, m }
    }

    it("removes one row's entries and nothing else", async () => {
      const { m, store, unloadEngines } = await downloaded()
      await m.remove("Speech recognition")
      expect(urls(store, "stt-cache")).toEqual([])
      expect(urls(store, "tts-cache")).toEqual(["c"])
      expect(urls(store, "turn-cache")).toEqual(["d"])
      expect(unloadEngines).toHaveBeenCalledWith(["stt"])
      expect(item(m, "Speech recognition")).toMatchObject({ phase: "missing", storedBytes: 0 })
      expect(item(m, "Voice")).toMatchObject({ phase: "ready", storedBytes: 300 })
      expect(m.getSnapshot()).toMatchObject({ phase: "missing", ready: false, callReady: false, storedBytes: 400 })
    })

    it("keeps calls possible without the voice or turn detection", async () => {
      const { m, unloadEngines } = await downloaded()
      await m.remove("Voice")
      expect(unloadEngines).toHaveBeenCalledWith(["tts"])
      expect(m.getSnapshot()).toMatchObject({ phase: "missing", ready: false, callReady: true })
      expect(m.getSnapshot().installed).toEqual({ stt: true, tts: false, turn: true })
      await m.remove("Turn detection")
      expect(m.getSnapshot()).toMatchObject({ callReady: true, storedBytes: 1000, installed: { stt: true, tts: false, turn: false } })
    })

    it("removes every model and disposes every engine first", async () => {
      const { m, store, unloadEngines } = await downloaded()
      let leftAtUnload = -1
      unloadEngines.mockImplementation(async () => void (leftAtUnload = [...store.values()].reduce((n, b) => n + b.size, 0)))
      await m.remove()
      expect([...store.values()].map((b) => b.size)).toEqual([0, 0, 0])
      expect(leftAtUnload).toBe(4)
      expect(unloadEngines).toHaveBeenCalledWith(expect.arrayContaining(["stt", "tts", "turn"]))
      expect(m.getSnapshot()).toMatchObject({ phase: "missing", storedBytes: 0, loadedBytes: 0, callReady: false })
      expect(m.getSnapshot().items.every((i) => i.phase === "missing")).toBe(true)
    })

    it("refuses while a call holds the models and tells the page", async () => {
      const subs = new Set<() => void>()
      const { m, store, unloadEngines, services } = await downloaded({
        modelsInUse: true,
        subscribeModelsInUse: (l: () => void) => (subs.add(l), () => void subs.delete(l)),
      })
      for (const l of subs) l()
      expect(m.getSnapshot().inUse).toBe(true)
      await expect(m.remove("Voice")).rejects.toThrow("End the call first.")
      await expect(m.remove()).rejects.toThrow("End the call first.")
      expect(unloadEngines).not.toHaveBeenCalled()
      expect([...store.values()].map((b) => b.size)).toEqual([2, 1, 1])
      ;(services as { modelsInUse: boolean }).modelsInUse = false
      for (const l of subs) l()
      expect(m.getSnapshot().inUse).toBe(false)
      await m.remove("Voice")
      expect(item(m, "Voice").phase).toBe("missing")
    })

    it("refuses while a download is running", async () => {
      const m = createModelManager(fakeServices(fakeHost().host).services)
      const run = m.download()
      await expect(m.remove()).rejects.toThrow("Wait for the download")
      await run
    })

    it("downloads only what was removed, then is ready again", async () => {
      const { m, requests, loadStt, loadTts } = await downloaded()
      await m.remove("Voice")
      const before = requests.length
      await m.download()
      expect(requests.slice(before).map((r) => r.url)).toEqual([FILES[2]!.url])
      expect(m.getSnapshot()).toMatchObject({ phase: "ready", ready: true, storedBytes: TOTAL })
      expect(loadStt).toHaveBeenCalledTimes(2)
      expect(loadTts).toHaveBeenCalledTimes(2)
    })

    it("forgets the bytes of an interrupted download of a removed model", async () => {
      const { host, requests } = fakeHost({ cut: { id: "c", after: 100 } })
      const m = createModelManager(fakeServices(host).services)
      await m.download()
      expect(m.getSnapshot().phase).toBe("error")
      await m.remove("Voice")
      await m.download()
      expect(requests.filter((r) => r.url.endsWith("/c")).map((r) => r.range)).toEqual([null, null])
    })
  })
})
