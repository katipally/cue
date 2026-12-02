"use client"

import { useEffect, useSyncExternalStore } from "react"
import { type Services, useServices } from "./services"

type ModelPhase = "checking" | "missing" | "downloading" | "verifying" | "ready" | "error"

/** One file on the device. `engine` says what to clear if the engine will not load it. */
export interface ModelFile {
  id: string
  /** Files with the same label are one row in the list. */
  label: string
  url: string
  bytes: number
  /** Cache bucket the engine reads this file from, by URL. */
  cache: string
  engine: "stt" | "tts" | "turn"
}

export interface ModelItem {
  label: string
  /** A call runs without it: voice falls back to text, turn detection to silence. */
  optional: boolean
  bytes: number
  loadedBytes: number
  /** Bytes of this row's files in the cache right now. */
  storedBytes: number
  phase: ModelPhase
}

export interface ModelsSnapshot {
  phase: ModelPhase
  items: ModelItem[]
  totalBytes: number
  loadedBytes: number
  /** Bytes of every model in the cache right now. */
  storedBytes: number
  /** A call holds the speech engine, so nothing can be removed until it ends. */
  inUse: boolean
  /** Seconds left at this run's pace, or null until there is a pace to go by. */
  etaSeconds: number | null
  /** Why the last attempt stopped, in words for the person downloading. */
  message?: string
  /** Every model is on the device and loads. */
  ready: boolean
  /** The models a call cannot start without are on the device. Voice and turn detection may be missing: the call falls back to text. */
  callReady: boolean
  /** Which engines have every file on the device. A call loads only these and runs without the rest. */
  installed: Record<ModelFile["engine"], boolean>
}

/** What the browser hands the manager; swapped out in tests and dev mode. Read at call time so the page's own globals are used. */
export interface ModelHost {
  fetch: typeof fetch
  openCache(name: string): Promise<Cache>
  estimate(): Promise<{ usage?: number; quota?: number } | undefined>
  persist(): void
  online(): boolean
}

const MB = 1_000_000
/** Free space wanted beyond the download itself, for the cache write and the engine's own copy. */
const SPACE_MARGIN = 1.15
const PROGRESS_EVERY_MS = 100
/** A pace measured over less than this is noise. */
const PACE_AFTER_MS = 1500

const browserHost: ModelHost = {
  fetch: (...args) => fetch(...args),
  openCache: (name) => caches.open(name),
  estimate: async () => navigator.storage?.estimate?.(),
  persist: () => void navigator.storage?.persist?.().catch(() => {}),
  online: () => navigator.onLine !== false,
}

export const mb = (bytes: number) => `${Math.round(bytes / MB)} MB`

class Interrupted {
  chunks: Uint8Array[] = []
  bytes = 0
  etag: string | null = null
  reset() {
    this.chunks = []
    this.bytes = 0
    this.etag = null
  }
}

const fileName = (url: string) => url.split("/").pop() ?? url

type FileStatus = "missing" | "downloading" | "ready" | "error"
interface FileState {
  file: ModelFile
  loadedBytes: number
  status: FileStatus
}

export function createModelManager(services: Services) {
  const host = services.modelHost ?? browserHost
  const listeners = new Set<() => void>()
  // Received bytes of an interrupted file, so a retry asks for the rest with a Range request instead of starting over.
  const partials = new Map<string, Interrupted>()
  let files: FileState[] = []
  let phase: ModelPhase = "checking"
  let message: string | undefined
  let startedAt = 0
  let startBytes = 0
  let lastNotify = 0
  let busy = false
  let snapshot = snapshotOf()
  services.subscribeModelsInUse?.(() => publish())

  function engineInstalled(engine: ModelFile["engine"]) {
    const own = files.filter((f) => f.file.engine === engine)
    return own.length > 0 && own.every((f) => f.status === "ready")
  }

  function snapshotOf(): ModelsSnapshot {
    const groups = new Map<string, FileState[]>()
    for (const f of files) groups.set(f.file.label, [...(groups.get(f.file.label) ?? []), f])
    const items = [...groups].map(([label, group]): ModelItem => {
      const status = (s: FileStatus) => group.some((f) => f.status === s)
      return {
        label,
        optional: group.every((f) => f.file.engine !== "stt"),
        bytes: group.reduce((n, f) => n + f.file.bytes, 0),
        loadedBytes: group.reduce((n, f) => n + f.loadedBytes, 0),
        storedBytes: group.reduce((n, f) => n + (f.status === "ready" ? f.file.bytes : 0), 0),
        phase: group.every((f) => f.status === "ready") ? "ready" : status("error") ? "error" : status("downloading") ? "downloading" : phase === "checking" ? "checking" : "missing",
      }
    })
    const totalBytes = items.reduce((n, i) => n + i.bytes, 0)
    const loadedBytes = items.reduce((n, i) => n + i.loadedBytes, 0)
    const elapsed = performance.now() - startedAt
    const pace = busy && elapsed > PACE_AFTER_MS ? ((loadedBytes - startBytes) / elapsed) * 1000 : 0
    return {
      phase,
      items,
      totalBytes,
      loadedBytes,
      storedBytes: items.reduce((n, i) => n + i.storedBytes, 0),
      inUse: services.modelsInUse ?? false,
      etaSeconds: pace > 0 ? Math.ceil((totalBytes - loadedBytes) / pace) : null,
      message,
      ready: phase === "ready",
      installed: {
        stt: engineInstalled("stt"),
        tts: engineInstalled("tts"),
        turn: engineInstalled("turn"),
      },
      callReady: phase === "ready" || (phase === "missing" && files.every((f) => f.file.engine !== "stt" || f.status === "ready")),
    }
  }

  function publish(throttle = false) {
    const now = performance.now()
    if (throttle && now - lastNotify < PROGRESS_EVERY_MS) return
    lastNotify = now
    snapshot = snapshotOf()
    for (const l of listeners) l()
  }

  function setFile(id: string, change: Partial<FileState>, throttle = false) {
    files = files.map((f) => (f.file.id === id ? { ...f, ...change } : f))
    publish(throttle)
  }

  /** True when the file is cached whole: a size that disagrees with the published one means a damaged or foreign entry. */
  async function cached(file: ModelFile): Promise<boolean> {
    try {
      const hit = await (await host.openCache(file.cache)).match(file.url)
      if (!hit) return false
      const length = Number(hit.headers.get("content-length"))
      return !length || length === file.bytes
    } catch {
      return false
    }
  }

  /** Streams `file` into its cache bucket under its own URL, which is where the engine looks first. */
  async function fetchFile(file: ModelFile) {
    const part = partials.get(file.url) ?? new Interrupted()
    partials.set(file.url, part)
    const received = (bytes: number) => setFile(file.id, { loadedBytes: Math.min(bytes, file.bytes) }, true)
    setFile(file.id, { status: "downloading", loadedBytes: part.bytes })
    let res: Response
    for (let attempt = 0; ; attempt++) {
      const headers = new Headers()
      if (part.bytes) {
        headers.set("Range", `bytes=${part.bytes}-`)
        if (part.etag) headers.set("If-Range", part.etag)
      }
      res = await host.fetch(file.url, { headers })
      // A server that ignores the range sends the whole file again; a stale range is refused.
      if (part.bytes && res.status === 200) part.reset()
      if (res.status === 416 && attempt === 0) {
        part.reset()
        continue
      }
      break
    }
    if (!res.ok) throw new Error(`${fileName(file.url)}: the server answered ${res.status}.`)
    if (res.status === 206 && !new RegExp(`^bytes ${part.bytes}-`).test(res.headers.get("content-range") ?? "")) {
      part.reset()
      throw new Error(`${fileName(file.url)}: the server resumed from the wrong place. Try again.`)
    }
    part.etag ??= res.headers.get("etag")
    const reader = res.body?.getReader()
    if (reader) {
      for (let r = await reader.read(); !r.done; r = await reader.read()) {
        part.chunks.push(r.value)
        part.bytes += r.value.length
        received(part.bytes)
      }
    } else {
      const all = new Uint8Array(await res.arrayBuffer())
      part.chunks.push(all)
      part.bytes += all.length
      received(part.bytes)
    }
    if (part.bytes !== file.bytes) {
      const got = part.bytes
      part.reset()
      throw new Error(`${fileName(file.url)} came down as ${got} bytes, expected ${file.bytes}. Try again.`)
    }
    const body = new Blob(part.chunks as BlobPart[])
    partials.delete(file.url)
    const cache = await host.openCache(file.cache)
    await cache.put(file.url, new Response(body, { headers: { "content-type": "application/octet-stream", "content-length": String(body.size) } }))
    setFile(file.id, { status: "ready", loadedBytes: file.bytes })
  }

  /** Free space is checked on what is still to fetch, so a half-finished download does not demand its whole size again. */
  async function lackOfSpace(bytes: number): Promise<string | null> {
    const est = await host.estimate().catch(() => undefined)
    if (!est?.quota) return null
    const free = est.quota - (est.usage ?? 0)
    return free < bytes * SPACE_MARGIN
      ? `Not enough free space: the models need about ${mb(bytes * SPACE_MARGIN)} and this browser has about ${mb(Math.max(0, free))} left. Free up disk space, then retry.`
      : null
  }

  const explain = (e: unknown) =>
    !host.online() ? "You are offline. Reconnect and retry; files already downloaded are kept." : e instanceof Error ? e.message : "The download failed. Try again."

  /** Reads which files are on the device. Interrupted files keep the bytes already received. */
  async function scan() {
    const list = await services.modelFiles()
    const found = await Promise.all(list.map((file) => cached(file)))
    files = list.map((file, i): FileState => ({ file, status: found[i] ? "ready" : "missing", loadedBytes: found[i] ? file.bytes : (partials.get(file.url)?.bytes ?? 0) }))
  }

  async function refresh() {
    if (busy) return
    await scan()
    phase = files.every((f) => f.status === "ready") ? "ready" : "missing"
    message = undefined
    publish()
  }

  /** Loads each engine once so a bad download shows up here, not in the first call. A file set that will not load is cleared so a retry starts clean. */
  async function warmUp() {
    const loads = { stt: services.loadStt, tts: services.loadTts } as const
    const engines = Object.keys(loads) as (keyof typeof loads)[]
    const results = await Promise.allSettled(engines.map((e) => loads[e](() => {})))
    const broken = engines.filter((_, i) => results[i]!.status === "rejected")
    for (const engine of broken) {
      const bad = files.filter((f) => f.file.engine === engine)
      await Promise.all(bad.map(async (f) => (await host.openCache(f.file.cache)).delete(f.file.url)))
      for (const f of bad) setFile(f.file.id, { status: "missing", loadedBytes: 0 })
    }
    if (!broken.length) return
    const reason = results.find((r): r is PromiseRejectedResult => r.status === "rejected")!.reason
    throw new Error(`A download did not load (${reason instanceof Error ? reason.message : "unknown error"}). It was cleared, so Retry starts clean.`)
  }

  /** Everything that is not on the device yet, in parallel, then a warm-up load. Safe to call again after a failure: only what is missing is fetched, from where it stopped. */
  async function download() {
    if (busy) return
    busy = true
    message = undefined
    phase = "downloading"
    startedAt = performance.now()
    publish()
    try {
      await scan()
      startBytes = files.reduce((n, f) => n + f.loadedBytes, 0)
      const todo = files.filter((f) => f.status !== "ready")
      if (todo.length) {
        if (!host.online()) throw new Error(explain(null))
        const noSpace = await lackOfSpace(todo.reduce((n, f) => n + f.file.bytes - f.loadedBytes, 0))
        if (noSpace) throw new Error(noSpace)
        host.persist()
        const failMarked = (f: FileState) =>
          fetchFile(f.file).catch((e) => {
            setFile(f.file.id, { status: "error" })
            throw e
          })
        const results = await Promise.allSettled(todo.map(failMarked))
        const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected")
        if (failed) throw new Error(explain(failed.reason))
      }
      phase = "verifying"
      publish()
      await warmUp()
      phase = "ready"
    } catch (e) {
      phase = "error"
      message = e instanceof Error ? e.message : "The download failed. Try again."
    } finally {
      busy = false
      publish()
    }
  }

  /** Removes one row's files, or every file without a label. Loaded engines are disposed first so nothing is left reading a deleted file. Throws while a call or a download is using the models. */
  async function remove(label?: string) {
    if (busy) throw new Error("Wait for the download to finish.")
    if (services.modelsInUse) throw new Error("End the call first.")
    busy = true
    try {
      const gone = files.filter((f) => label === undefined || f.file.label === label)
      await services.unloadEngines([...new Set(gone.map((f) => f.file.engine))])
      await Promise.all(
        gone.map(async (f) => {
          partials.delete(f.file.url)
          await (await host.openCache(f.file.cache)).delete(f.file.url)
        }),
      )
    } finally {
      busy = false
      await refresh()
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(l: () => void) {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    refresh,
    download,
    remove,
  }
}

export type ModelManager = ReturnType<typeof createModelManager>

const managers = new WeakMap<Services, ModelManager>()

/** One manager per set of services, so a download keeps going when the person moves between pages. */
function modelManagerFor(services: Services): ModelManager {
  let m = managers.get(services)
  if (!m) managers.set(services, (m = createModelManager(services)))
  return m
}

/** The model download state and its one action. Checks what is already on the device on mount. */
export function useModels() {
  const manager = modelManagerFor(useServices())
  useEffect(() => void manager.refresh(), [manager])
  const snapshot = useSyncExternalStore(manager.subscribe, manager.getSnapshot, manager.getSnapshot)
  return { ...snapshot, download: manager.download, remove: manager.remove }
}
