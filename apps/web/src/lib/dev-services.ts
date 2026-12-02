import { builtInBots, generateDebrief, isBuiltInBot, LIVE_COPILOT, type LlmRequest, MockLlmClient, MockSttEngine, MockTtsEngine, parseDoc, PhononEngine, type Store, type SttEngine, type TtsEngine } from "@cue/core"
import { samplePlaybook } from "@cue/core/fixtures"
import { loadSampleDoc } from "./sample-doc"
import { type Bot, type CallRecord, DEFAULT_SETTINGS, LIVE_COPILOT_ID, type PlaybookDoc, type ProviderId, type Settings } from "@cue/shared"
import { clearModelCaches } from "./real-services"
import type { ModelFile, ModelHost } from "./models"
import type { Capabilities, Services } from "./services"

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export interface MemoryStoreSeed {
  settings?: Partial<Settings>
  calls?: CallRecord[]
  /** Custom bots, and the live copilot as last saved. The other built-in ones are always present. */
  bots?: Bot[]
  /** Builds the product document the built-in bots know. Without it they know nothing. */
  loadSampleDoc?: () => Promise<PlaybookDoc>
}

/** A Map-backed Store with the same contract as the persistent one. Values are cloned so callers cannot mutate stored state. */
export function createMemoryStore(seed: MemoryStoreSeed = {}): Store {
  let settings: Settings = { ...DEFAULT_SETTINGS, ...seed.settings }
  const keys = new Map<ProviderId, string>()
  const calls = new Map((seed.calls ?? []).map((c) => [c.id, structuredClone(c)]))
  const bots = new Map((seed.bots ?? []).map((b) => [b.id, structuredClone(b)]))
  let sampleDocs: Promise<PlaybookDoc[]> | undefined
  const builtIns = async () => {
    sampleDocs ??= seed.loadSampleDoc
      ? seed.loadSampleDoc().then((d) => [d], () => {
          sampleDocs = undefined
          return []
        })
      : Promise.resolve([])
    const docs = await sampleDocs
    return builtInBots(docs, bots.get(LIVE_COPILOT_ID))
  }
  return {
    getSettings: async () => ({ ...settings }),
    saveSettings: async (s) => void (settings = { ...s }),
    setApiKey: async (p, key) => void keys.set(p, key),
    getApiKey: async (p) => keys.get(p) ?? null,
    listCalls: async () => structuredClone([...calls.values()]),
    getCall: async (id) => structuredClone(calls.get(id) ?? null),
    saveCall: async (c) => void calls.set(c.id, structuredClone(c)),
    deleteCall: async (id) => void calls.delete(id),
    deleteCalls: async (ids) => void ids.map((id) => calls.delete(id)),
    deleteAll: async () => {
      settings = { ...DEFAULT_SETTINGS }
      keys.clear()
      calls.clear()
      bots.clear()
    },
    listBots: async () => structuredClone([...(await builtIns()), ...[...bots.values()].filter((b) => !isBuiltInBot(b.id)).sort((a, b) => a.createdAt - b.createdAt)]),
    getBot: async (id) => structuredClone((await builtIns()).find((b) => b.id === id) ?? bots.get(id) ?? null),
    saveBot: async (b) => {
      if ((b.builtIn || isBuiltInBot(b.id)) && b.id !== LIVE_COPILOT_ID) throw new Error("Built-in bots cannot be changed. Duplicate it to make your own.")
      bots.set(b.id, structuredClone(b))
    },
    deleteBot: async (id) => {
      if (isBuiltInBot(id)) throw new Error("Built-in bots cannot be deleted.")
      bots.delete(id)
    },
  }
}

const DEV_DEBRIEF = JSON.stringify({
  summary: {
    overview: "Discovery call with a clear pain and no named budget owner.",
    keyPoints: ["Manual routing costs the team hours each week.", "A competitor is already in the evaluation.", "Timeline is the end of the quarter."],
    nextSteps: [{ owner: "rep", text: "Send the pricing overview." }],
  },
  followUp: { subject: "Following up on today's call", body: "Thanks for the time today. I will send the pricing overview by tomorrow." },
  crm: [{ field: "Stage", before: null, after: "Discovery" }],
  meddpicc: [],
})

const DEV_CUE = JSON.stringify({
  type: "objection",
  source: { doc: "", chunk: "" },
  title: "Anchor on the cost of waiting",
  say: "Fair point. What does a missed delivery window cost you today?",
  why: "Price pushback eases once the cost of the status quo is on the table.",
})
const DEV_LEARNING = JSON.stringify({
  skills: ["Open questions", "Qualifying budget"],
  drills: [
    { skill: "Open questions", reason: "Asked what the delay costs before pitching.", score: 4 },
    { skill: "Qualifying budget", reason: "Named the budget owner only after a prompt.", score: 3 },
  ],
  bestMoment: { quote: "What does a missed delivery window cost you today?" },
  improvements: [{ point: "Ask who signs off earlier.", example: "Who else needs to agree before this moves forward?" }],
  nextLesson: "Qualify the decision process in the first ten minutes.",
})
const DEV_COACH_LINE = "Good start. Try one open question about what the delay costs them, then stop and listen."
const DEV_PROSPECT_LINE = "We already run SAP, so the integration is my main worry."

/** One scripted model for every job: the system prompt says whether this is a cue, a prospect or coach reply, a learning report or a debrief. */
const devScript = ({ system }: LlmRequest) =>
  system.includes("call copilot")
    ? DEV_CUE
    : system.includes("real buyer")
      ? DEV_PROSPECT_LINE
      : system.includes("sales teacher")
        ? DEV_COACH_LINE
        : system.includes("learning reports")
          ? DEV_LEARNING
          : DEV_DEBRIEF

function detectCapabilities(): Capabilities {
  if (typeof window === "undefined") return { webgpu: false, threads: false, tabAudio: false, documentPip: false }
  return {
    webgpu: "gpu" in navigator,
    threads: typeof crossOriginIsolated !== "undefined" && crossOriginIsolated,
    tabAudio: typeof navigator.mediaDevices?.getDisplayMedia === "function" && !/Mobi|Android/i.test(navigator.userAgent),
    documentPip: "documentPictureInPicture" in window,
  }
}

export interface DevServicesOptions extends MemoryStoreSeed {
  /** Scales every simulated delay. Use 0 in tests. */
  speed?: number
  /** Runs the real speech-to-text engine instead of the scripted one. Defaults to `?stt=real` in the URL. */
  realStt?: boolean
  /** Runs the real Phonon practice voice instead of the scripted one. Defaults to `?tts=real` in the URL. */
  realTts?: boolean
  /** What the live copilot knows. Defaults to the sample playbook. */
  copilotDocs?: PlaybookDoc[]
  /** Starts with no models on the device, so the download flow can be tried. Defaults to `?models=missing` in the URL. */
  modelsMissing?: boolean
}

const MB = 1_000_000
const DEV_MODEL_FILES: ModelFile[] = [
  { id: "stt", label: "Speech recognition", bytes: 24 * MB, engine: "stt" },
  { id: "vad", label: "Voice activity", bytes: 2 * MB, engine: "stt" },
  { id: "denoise", label: "Noise filter", bytes: 1 * MB, engine: "stt" },
  { id: "voice", label: "Voice", bytes: 16 * MB, engine: "tts" },
  { id: "turn", label: "Turn detection", bytes: 9 * MB, engine: "turn" },
].map((f) => ({ ...f, url: `https://dev.cue/${f.id}`, cache: "dev" }) as ModelFile)

/** An in-memory device: files stream in at a simulated pace and are kept in a Map, so the real download manager runs against it. */
function createDevModels(speed: number, present: boolean) {
  const stored = new Map<string, Response>()
  if (present) for (const f of DEV_MODEL_FILES) stored.set(f.url, new Response(null, { headers: { "content-length": String(f.bytes) } }))
  const host: ModelHost = {
    online: () => true,
    persist: () => {},
    estimate: async () => undefined,
    openCache: async () =>
      ({
        match: async (url: string) => stored.get(url)?.clone(),
        put: async (url: string, res: Response) => void stored.set(url, res),
        delete: async (url: string) => stored.delete(url),
      }) as unknown as Cache,
    fetch: (async (url: string) => {
      const size = DEV_MODEL_FILES.find((f) => f.url === url)?.bytes ?? 0
      let sent = 0
      return new Response(
        new ReadableStream<Uint8Array>({
          async pull(c) {
            if (sent >= size) return c.close()
            await sleep(100 * speed)
            const n = Math.min(MB, size - sent)
            c.enqueue(new Uint8Array(n))
            sent += n
          },
        }),
      )
    }) as typeof fetch,
  }
  return { host, clear: () => stored.clear() }
}

/** One real engine per page, loaded on first use; a failed load is forgotten so a retry starts clean. */
function lazyEngine<E extends { load(onProgress?: (fraction: number) => void): Promise<void>; dispose?(): void }>(create: () => Promise<E>) {
  let engine: Promise<E> | undefined
  const load = (onProgress?: (fraction: number) => void) =>
    (engine ??= (async () => {
      const e = await create()
      await e.load(onProgress)
      return e
    })().catch((e) => {
      engine = undefined
      throw e
    }))
  const dispose = async () => {
    const old = engine
    engine = undefined
    await old?.then((e) => e.dispose?.(), () => {})
  }
  return { load, dispose }
}

const param = (name: string) => (typeof location !== "undefined" ? new URLSearchParams(location.search).get(name) : null)
const wantsReal = (flag: "stt" | "tts") => param(flag) === "real"

/**
 * In-memory services with simulated model downloads and connection tests.
 * Keys that start with "bad" fail as invalid_key, an empty key too; any other key connects.
 */
export function createDevServices({
  speed = 1,
  realStt = wantsReal("stt"),
  realTts = wantsReal("tts"),
  modelsMissing = param("models") === "missing",
  copilotDocs = samplePlaybook,
  ...seed
}: DevServicesOptions = {}): Services {
  const realEngine = lazyEngine<SttEngine>(async () => (await import("@cue/core")).createSttEngine())
  const realVoice = lazyEngine<PhononEngine>(async () => new PhononEngine())
  const models = createDevModels(speed, !modelsMissing)
  const ready = { stt: false, tts: false }
  const load = (which: keyof typeof ready, steps: number) => async (onProgress: (fraction: number) => void) => {
    if (!ready[which]) {
      for (let i = 1; i < steps; i++) {
        await sleep(120 * speed)
        onProgress(i / steps)
      }
      ready[which] = true
    }
    onProgress(1)
  }
  return {
    store: createMemoryStore({ ...seed, bots: [{ ...LIVE_COPILOT, docs: copilotDocs }, ...(seed.bots ?? [])], loadSampleDoc }),
    mocks: ["LLM", ...(realTts ? [] : ["voice"]), ...(realStt ? [] : ["speech-to-text"])],
    capabilities: detectCapabilities(),
    loadStt: realStt ? async (onProgress) => void (await realEngine.load(onProgress)) : load("stt", 18),
    loadTts: realTts ? async (onProgress) => void (await realVoice.load(onProgress)) : load("tts", 24),
    modelFiles: async () => DEV_MODEL_FILES,
    modelHost: models.host,
    unloadEngines: async (engines) => {
      if (engines.includes("stt")) ready.stt = false
      if (engines.includes("tts")) ready.tts = false
      await Promise.all([engines.includes("stt") && realEngine.dispose(), engines.includes("tts") && realVoice.dispose()])
    },
    reset: async () => {
      ready.stt = ready.tts = false
      models.clear()
      await Promise.all([realEngine.dispose(), realVoice.dispose()])
      await clearModelCaches()
    },
    testConnection: async (_provider, _model, key) => {
      await sleep(700 * speed)
      if (!key.trim() || key.startsWith("bad"))
        return { ok: false, reason: "invalid_key", message: "The provider rejected this key." }
      return { ok: true, firstTokenMs: 340 }
    },
    stt: async () => {
      if (!realStt) return new MockSttEngine()
      const engine = await realEngine.load()
      return { load: (onProgress) => engine.load(onProgress), createStream: (speaker) => engine.createStream(speaker), dispose() {} }
    },
    tts: (): Promise<TtsEngine> => (realTts ? realVoice.load() : Promise.resolve(new MockTtsEngine())),
    llm: async () => new MockLlmClient(devScript),
    generateDebrief: (call, signal) => generateDebrief(new MockLlmClient(devScript), call, "meddpicc", signal),
    parseDoc,
  }
}
