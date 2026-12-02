import {
  ApiError,
  AuthError,
  type CueStore,
  CorsError,
  createLlmClient,
  BUILT_IN_BOTS,
  createSttEngine,
  createStore,
  detectCapabilities,
  generateDebrief,
  type LlmClient,
  type LlmError,
  NetworkError,
  parseDoc,
  PHONON_CACHE,
  PhononEngine,
  phononFiles,
  phononVoiceFile,
  knowledgeKeyterms,
  RateLimitError,
  SMART_TURN_BYTES,
  SMART_TURN_CACHE,
  SMART_TURN_URL,
  speechModelFiles,
  type SttEngine,
  testConnection,
} from "@cue/core"
import { LIVE_COPILOT_ID } from "@cue/shared"
import type { ModelFile } from "./models"
import { loadSampleDoc } from "./sample-doc"
import { type BotKnowledge, type Capabilities, type ConnectionErrorReason, NoKeyError, type Services } from "./services"

const NO_CAPABILITIES: Capabilities = { webgpu: false, threads: false, tabAudio: false, documentPip: false }

export function describeFailure(error: LlmError, model: string): { reason: ConnectionErrorReason; message: string } {
  if (error instanceof AuthError)
    return { reason: "invalid_key", message: "The provider rejected this key. Check that you copied all of it and that it belongs to this provider." }
  if (error instanceof RateLimitError)
    return { reason: "rate_limited", message: "The provider is rate limiting this key. Wait a minute and try again." }
  if (error instanceof CorsError)
    return { reason: "network", message: "Could not reach the provider. Check your connection, VPN, or any extension that blocks requests." }
  if (error instanceof NetworkError)
    return { reason: "network", message: "No answer from the provider. Check your connection and try again." }
  if (error instanceof ApiError && (error.status === 404 || (error.status === 400 && /model/i.test(error.message))))
    return { reason: "model_not_found", message: `This provider has no model called "${model}". Pick another model.` }
  return { reason: "other", message: error.message }
}

/** Cache buckets of earlier versions, cleared with the rest so their space comes back. */
const LEGACY_CACHES = ["moonshine-models-v1", "transformers-cache"]

const STT_ROWS: Record<string, string> = { whisper: "Speech recognition", vad: "Voice activity", denoise: "Noise filter" }

/** Every file the models need, with the bucket each engine reads it from. Every built-in bot's voice file is included, so a first practice call needs no download. */
async function listModelFiles(): Promise<ModelFile[]> {
  const voiceFiles = [...new Set(BUILT_IN_BOTS.map((b) => b.voice))].flatMap((v) => phononVoiceFile(v) ?? [])
  return [
    ...(await speechModelFiles()).map((f) => ({ ...f, label: STT_ROWS[f.id.split(":")[0]!] ?? f.label, engine: "stt" as const })),
    ...[...phononFiles(), ...voiceFiles].map((f) => ({ ...f, label: "Voice", cache: PHONON_CACHE, engine: "tts" as const })),
    { id: "smart-turn", label: "Turn detection", url: SMART_TURN_URL, bytes: SMART_TURN_BYTES, cache: SMART_TURN_CACHE, engine: "turn" as const },
  ]
}

/** Deletes every model bucket and fails loudly if one survives, instead of reporting a clean slate it did not reach. */
export async function clearModelCaches(files?: ModelFile[]): Promise<void> {
  if (typeof caches === "undefined") return
  const names = [...new Set([...LEGACY_CACHES, ...(files ?? (await listModelFiles().catch(() => []))).map((f) => f.cache)])]
  await Promise.all(names.map((name) => caches.delete(name)))
  for (const name of names) if (await caches.has(name)) throw new Error(`Could not remove the ${name} cache`)
}

interface Loadable {
  load(onProgress?: (p: number) => void): Promise<void>
  dispose?(): void
}

/**
 * One engine per key, created on first use. Concurrent loads share one download; a failed load is forgotten so a retry starts clean.
 * A replaced or dropped engine is disposed only once nobody holds it, so a call in progress keeps its engine.
 */
function sharedEngine<E extends Loadable, K>(create: (key: K) => E | Promise<E>, onHoldsChange?: () => void) {
  interface Slot {
    key: K
    done: boolean
    ready: Promise<E>
    listeners: Set<(p: number) => void>
    holds: number
    retired: boolean
  }
  let slot: Slot | undefined
  let held = 0

  const disposeSlot = (old: Slot) => old.ready.then((e) => e.dispose?.(), () => {})
  const retire = (old: Slot) => {
    old.retired = true
    return old.holds ? undefined : disposeSlot(old)
  }

  function load(key: K, onProgress?: (p: number) => void): Promise<E> {
    if (slot?.key !== key) {
      if (slot) void retire(slot)
      const listeners = new Set<(p: number) => void>()
      const ready = (async () => {
        const engine = await create(key)
        await engine.load((p) => {
          for (const l of listeners) l(p)
        })
        return engine
      })()
      const next: Slot = { key, listeners, ready, done: false, holds: 0, retired: false }
      ready.then(
        () => void (next.done = true),
        () => {
          if (slot === next) slot = undefined
        },
      )
      slot = next
    }
    const current = slot
    if (current.done) onProgress?.(1)
    else if (onProgress) {
      current.listeners.add(onProgress)
      current.ready.then(() => current.listeners.delete(onProgress), () => current.listeners.delete(onProgress))
    }
    return current.ready
  }

  return {
    load,
    /** The loaded engine and a `release` that lets it be disposed again once it has been replaced. */
    async hold(key: K): Promise<{ engine: E; release(): void }> {
      const ready = load(key)
      const mine = slot!
      mine.holds++
      held++
      onHoldsChange?.()
      let mineHeld = true
      return {
        engine: await ready,
        release() {
          if (!mineHeld) return
          mineHeld = false
          held--
          onHoldsChange?.()
          if (--mine.holds === 0 && mine.retired) void disposeSlot(mine)
        },
      }
    },
    /** True while any caller holds an engine, replaced ones included. */
    get held() {
      return held > 0
    },
    /** Drops the engine and resolves once it is disposed, or its load has failed. A held engine is disposed when released. */
    async dispose() {
      const old = slot
      slot = undefined
      await (old && retire(old))
    },
  }
}

/** The key is the active bot's key terms: the engine takes them at load, so a changed list means a fresh engine (from cache). */
const sttUseListeners = new Set<() => void>()
const sttEngines = sharedEngine<SttEngine, string>(
  (key) => createSttEngine({ keyterms: JSON.parse(key) as string[] }),
  () => {
    for (const l of sttUseListeners) l()
  },
)
const ttsEngines = sharedEngine((_: "default") => new PhononEngine())

export function createRealServices(): Services {
  const store: CueStore = createStore(undefined, { loadSampleDoc })
  const browser = typeof window !== "undefined"
  let capabilities = NO_CAPABILITIES
  const listeners = new Set<() => void>()

  if (browser) {
    void store.requestPersist().catch(() => {})
    detectCapabilities().then((c) => {
      capabilities = { webgpu: c.webgpu, threads: c.threads, tabAudio: c.displayAudio, documentPip: c.documentPip }
      for (const l of listeners) l()
    }, () => {})
  }

  const sttKey = (knowledge?: BotKnowledge) => JSON.stringify(knowledge ? knowledgeKeyterms(knowledge) : [])

  async function llm(): Promise<LlmClient> {
    const { provider, model } = await store.getSettings()
    const apiKey = await store.getApiKey(provider)
    if (!apiKey) throw new NoKeyError(provider)
    return createLlmClient({ provider, apiKey, model: model || undefined })
  }

  return {
    store,
    get capabilities() {
      return capabilities
    },
    subscribeCapabilities(onChange) {
      listeners.add(onChange)
      return () => void listeners.delete(onChange)
    },
    async loadStt(onProgress, knowledge) {
      await sttEngines.load(sttKey(knowledge), onProgress)
    },
    async loadTts(onProgress) {
      await ttsEngines.load("default", onProgress)
    },
    modelFiles: listModelFiles,
    get modelsInUse() {
      return sttEngines.held
    },
    subscribeModelsInUse(onChange) {
      sttUseListeners.add(onChange)
      return () => void sttUseListeners.delete(onChange)
    },
    async unloadEngines(engines) {
      await Promise.all([engines.includes("stt") && sttEngines.dispose(), engines.includes("tts") && ttsEngines.dispose()])
    },
    async stt(knowledge) {
      const { engine, release } = await sttEngines.hold(sttKey(knowledge))
      return { load: (onProgress) => engine.load(onProgress), createStream: (speaker) => engine.createStream(speaker), dispose: release }
    },
    tts: () => ttsEngines.load("default"),
    async reset() {
      await Promise.all([sttEngines.dispose(), ttsEngines.dispose()])
      await clearModelCaches()
    },
    async testConnection(provider, model, key) {
      if (!key.trim()) return { ok: false, reason: "invalid_key", message: "Paste your API key first." }
      const result = await testConnection(createLlmClient({ provider, apiKey: key.trim(), model: model || undefined }))
      if (result.ok) return result
      return { ok: false, ...describeFailure(result.error, model) }
    },
    llm,
    async generateDebrief(call, signal) {
      const bot = await store.getBot(call.botId ?? LIVE_COPILOT_ID)
      return generateDebrief(await llm(), call, bot?.methodology ?? "meddpicc", signal)
    },
    parseDoc,
  }
}
