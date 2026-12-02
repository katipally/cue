"use client"

import type { AudioSource, CueEngine, DisplaySource, DisplaySurface, EngineConfig, LlmClient, PracticeProspect, SttEngine, TtsEngine } from "@cue/core"
import { type Bot, type CallMode, DEFAULT_BOT_ID, LIVE_COPILOT_ID, type Methodology } from "@cue/shared"
import { useCallback, useEffect, useRef, useState } from "react"
import { cueConfigFor, soloCueConfig } from "@/lib/cue-config"
import { describeFailure } from "@/lib/real-services"
import { type ConnectionErrorReason, NoKeyError, useServices } from "@/lib/services"
import type { ModelsSnapshot } from "@/lib/models"
import { useBots } from "@/lib/use-bots"
import { useSettings } from "@/lib/use-settings"

/** What live and practice calls need beyond the store. */
export interface EngineDeps {
  stt?: SttEngine
  /** Microphone for the rep, plus tab audio for the prospect when sharing a tab. */
  sources?: AudioSource[]
  /** Absent on a coach call: the coach is the one giving advice, so no copilot cards run beside it. */
  cueEngine?: CueEngine
  /** Practice mode only: the bot you are talking to. */
  practice?: PracticeProspect
  /** The bot the call uses, recorded on the call. */
  bot?: Pick<Bot, "id" | "role">
  /** The checklist the call tracks, from the bot the call uses. */
  methodology?: Methodology
  /** Rejects when the model key is missing or invalid. */
  verifyLlm?: () => Promise<void>
}

export type PrepStage = "loading" | "ready" | "needs-key" | "failed"
export type TabState = "off" | "asking" | "shared" | "no-audio" | "cancelled"
export interface LlmIssue {
  reason: ConnectionErrorReason
  message: string
}

interface Loaded {
  core: typeof import("@cue/core")
  llm: LlmClient
  stt: SttEngine
  tts?: TtsEngine
  model: string
  cueConfig: Partial<EngineConfig>
}

/**
 * Loads what a live or practice call shares (key, speech models) and builds the single-use parts
 * (mic, cue engine, practice bot) when the user starts. The speech engine is held for the page's life and released on unmount; the voice is shared and never disposed here.
 * Nothing loads until the speech models are on this device, and only the installed engines load: a removed voice or turn model is never fetched, the call runs on text (silent bot, text turn rule). The mic and turn pace are read at start, so the setup screen can still change them.
 * The call talks to the chosen bot (`initialBotId`, else the default coach; a live call, the live copilot). Its documents, competitors and methodology configure the cue engine and the speech model's key terms.
 */
export function useEngineDeps(mode: CallMode, initialBotId: string | null, models: Pick<ModelsSnapshot, "callReady" | "installed">) {
  const { callReady: enabled, installed } = models
  const services = useServices()
  const { settings: prefs } = useSettings()
  const [stage, setStage] = useState<PrepStage>("loading")
  const [progress, setProgress] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const { bots } = useBots()
  const botId = initialBotId ?? (mode === "live" ? LIVE_COPILOT_ID : DEFAULT_BOT_ID)
  const bot = bots.find((b) => b.id === botId) ?? bots[0]
  const [tab, setTab] = useState<TabState>("off")
  const [issue, setIssue] = useState<LlmIssue | null>(null)
  const [attempt, setAttempt] = useState(0)
  const loaded = useRef<Loaded | undefined>(undefined)
  const [noAudioSurface, setNoAudioSurface] = useState<DisplaySurface>("browser")
  const tabSource = useRef<DisplaySource | undefined>(undefined)
  const picking = useRef(false)

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` re-runs the load on retry
  useEffect(() => {
    if (!enabled) return
    let current = true
    setStage("loading")
    setProgress(0)
    setNotice(null)
    ;(async () => {
      try {
        const [core, settings, knowledge] = await Promise.all([import("@cue/core"), services.store.getSettings(), services.store.getBot(botId)])
        const llm = await services.llm()
        const wantTts = mode === "practice" && installed.tts
        const fraction = { stt: 0, tts: 0 }
        const report = (key: keyof typeof fraction) => (f: number) => {
          fraction[key] = f
          if (current) setProgress(wantTts ? (fraction.stt + fraction.tts) / 2 : fraction.stt)
        }
        if (mode === "practice" && !installed.tts) setNotice("The practice voice is not installed, so the bot will reply in text only. Install voice models in Settings to hear it.")
        const [stt, tts] = await Promise.all([
          services.loadStt(report("stt"), knowledge ?? undefined).then(() => services.stt(knowledge ?? undefined)),
          wantTts
            ? services
                .loadTts(report("tts"))
                .then(() => services.tts())
                .catch((e) => {
                  console.error("[practice] voice failed to load", e)
                  report("tts")(1)
                  if (current) setNotice(`Practice voice unavailable: ${e instanceof Error ? e.message : String(e)}. The bot will reply in text only.`)
                  return undefined
                })
            : undefined,
        ])
        if (!current) {
          stt.dispose()
          return
        }
        loaded.current = {
          core,
          llm,
          stt,
          tts,
          model: settings.model,
          cueConfig: cueConfigFor(settings),
        }
        setStage("ready")
      } catch (e) {
        if (current) setStage(e instanceof NoKeyError ? "needs-key" : "failed")
      }
    })()
    return () => {
      current = false
      loaded.current?.stt.dispose()
      loaded.current = undefined
    }
  }, [services, mode, botId, attempt, enabled, installed.tts])

  const dropTab = useCallback(() => {
    tabSource.current?.stop()
    tabSource.current = undefined
    setTab("off")
  }, [])

  useEffect(() => dropTab, [dropTab])

  /** Must run inside the click: the browser only opens the share picker for a user gesture. */
  const shareTab = useCallback(async (surface: DisplaySurface = "browser") => {
    const core = loaded.current?.core
    if (!core || picking.current) return
    tabSource.current?.stop()
    const source = new core.DisplaySource({ surface })
    // Registered before the picker opens so a drop or unmount while it is open can find it.
    tabSource.current = source
    picking.current = true
    setTab("asking")
    try {
      await source.start()
      if (tabSource.current !== source) return source.stop()
      source.onEnded(() => {
        if (tabSource.current === source) dropTab()
      })
      setTab("shared")
    } catch (e) {
      source.stop()
      if (tabSource.current !== source) return
      tabSource.current = undefined
      if (e instanceof core.NoTabAudioError) setNoAudioSurface(e.surface)
      setTab(e instanceof core.NoTabAudioError ? "no-audio" : "cancelled")
    } finally {
      picking.current = false
    }
  }, [dropTab])

  const build = useCallback((): EngineDeps => {
    const { core, llm, stt, tts, model, cueConfig } = loaded.current!
    const report = (e: unknown) =>
      setIssue(e instanceof core.LlmError ? describeFailure(e, model) : { reason: "other", message: "The model request failed." })
    const mic = new core.MicSource({ deviceId: prefs?.micDeviceId, label: prefs?.micLabel })
    const prospectTab = tabSource.current
    tabSource.current = undefined
    setTab("off")
    setIssue(null)
    const config = mode === "live" && !prospectTab ? soloCueConfig(cueConfig) : cueConfig
    const { docs = [], competitors = [], methodology = "meddpicc" } = bot ?? {}
    const system = core.buildSystemPrompt(methodology, docs)
    const practice = mode === "practice" && bot ? core.createPracticeProspect({ llm, tts, bot, voice: bot.voice, turnPace: prefs?.turnPace, turnModel: installed.turn ? undefined : null }) : undefined
    practice?.onError(report)
    return {
      // The engine is already loaded; a second load() would reload the shared model.
      stt: { load: async (onProgress) => onProgress?.(1), createStream: (speaker) => stt.createStream(speaker), dispose() {} },
      sources: prospectTab ? [mic, prospectTab] : [mic],
      cueEngine: mode === "practice" && bot?.role === "coach" ? undefined : core.createCueEngine({ llm, playbook: docs, methodology, competitors, config, onError: report }),
      bot: bot && { id: bot.id, role: bot.role },
      methodology,
      practice,
      verifyLlm: async () => {
        try {
          await llm.warm(system)
        } catch (e) {
          if (e instanceof core.AuthError) throw e
        }
      },
    }
  }, [mode, bot, prefs, installed.turn])

  return {
    stage,
    progress,
    notice,
    bot,
    tab,
    noAudioSurface,
    shareTab,
    dropTab,
    issue,
    dismissIssue: () => setIssue(null),
    retry: () => setAttempt((n) => n + 1),
    build,
  }
}

export type Prep = ReturnType<typeof useEngineDeps>
