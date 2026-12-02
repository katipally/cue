"use client"

import type { Debrief, LlmClient, Store, SttEngine, TtsEngine } from "@cue/core"
import type { Bot, CallRecord, PlaybookDoc, ProviderId } from "@cue/shared"
import { createContext, useContext, useSyncExternalStore } from "react"
import type { ModelFile, ModelHost } from "./models"

export interface Capabilities {
  webgpu: boolean
  threads: boolean
  tabAudio: boolean
  documentPip: boolean
}

export type ConnectionErrorReason = "invalid_key" | "model_not_found" | "rate_limited" | "network" | "other"

export type ConnectionResult =
  | { ok: true; firstTokenMs: number }
  | { ok: false; reason: ConnectionErrorReason; message: string }

/** Thrown by `Services.llm()` when no API key is saved for the chosen provider. Route the user to /settings. */
export class NoKeyError extends Error {
  constructor(readonly provider: ProviderId) {
    super(`No API key saved for ${provider}.`)
    this.name = "NoKeyError"
  }
}

/** What a bot knows. */
export type BotKnowledge = Pick<Bot, "docs" | "competitors">

export interface Services {
  store: Store
  /** Set only by in-memory services: which parts are scripted stand-ins, such as "voice", so the UI can say so. */
  readonly mocks?: readonly string[]
  /** Latest snapshot. Replaced, never mutated, so it can be a store snapshot. */
  readonly capabilities: Capabilities
  /** Fires when `capabilities` is replaced after an async probe. Omit when the value never changes. */
  subscribeCapabilities?(onChange: () => void): () => void
  /** Loads the speech-to-text engine, from the device once downloaded. `onProgress` gets a fraction from 0 to 1. `knowledge` is the active bot's, whose names and terms the model learns to spell. */
  loadStt(onProgress: (fraction: number) => void, knowledge?: BotKnowledge): Promise<void>
  /** Same contract as `loadStt`, for the practice voice. */
  loadTts(onProgress: (fraction: number) => void): Promise<void>
  /** Every file the models need, with exact sizes and the cache each engine reads it from. The download manager fetches the ones that are missing. */
  modelFiles(): Promise<ModelFile[]>
  /** Set only by in-memory services: the storage and network the download manager uses instead of the browser's. */
  readonly modelHost?: ModelHost
  /** True while a call holds the speech engine. Omit when nothing can hold it. */
  readonly modelsInUse?: boolean
  /** Fires when `modelsInUse` changes. */
  subscribeModelsInUse?(onChange: () => void): () => void
  /** Disposes the loaded engines of these kinds so their files can be deleted. A held engine is disposed when its call releases it. */
  unloadEngines(engines: ModelFile["engine"][]): Promise<void>
  /** Disposes loaded engines and removes the downloaded models, so `modelFiles` all read as missing. */
  reset(): Promise<void>
  /** Sends a one-token request with the given key and reports time to first token, or why it failed. Never throws. */
  testConnection(provider: ProviderId, model: string, key: string): Promise<ConnectionResult>
  /** The shared speech-to-text engine, loaded, kept alive while you hold it. `dispose()` only releases your hold; a model or key term change applies to the next `stt()`. */
  stt(knowledge?: BotKnowledge): Promise<SttEngine>
  /** The one shared practice voice, loaded. */
  tts(): Promise<TtsEngine>
  /** A client for the saved provider, model and key. Rejects with `NoKeyError` when there is no key. */
  llm(): Promise<LlmClient>
  /** Writes the post-call summary, follow-up, CRM changes and methodology coverage for a finished call. */
  generateDebrief(call: CallRecord, signal?: AbortSignal): Promise<Debrief>
  /** Turns an uploaded file into chunks. Rejects when the type cannot be read. */
  parseDoc(file: File): Promise<PlaybookDoc>
}

const ServicesContext = createContext<Services | null>(null)

export function ServicesProvider({ services, children }: { services: Services; children: React.ReactNode }) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>
}

export function useServices(): Services {
  const services = useContext(ServicesContext)
  if (!services) throw new Error("useServices needs a <ServicesProvider> above it. Wrap the app in providers.tsx.")
  return services
}

const NO_CAPABILITIES: Capabilities = { webgpu: false, threads: false, tabAudio: false, documentPip: false }
const noSubscription = () => () => {}

/** Capabilities that are safe to render: all false during server render and hydration, then the real values. */
export function useCapabilities(): Capabilities {
  const services = useServices()
  return useSyncExternalStore(services.subscribeCapabilities ?? noSubscription, () => services.capabilities, () => NO_CAPABILITIES)
}
