import type { Bot, CallRecord, Cue, CueStatus, Methodology, PlaybookDoc, ProviderId, Settings, Speaker, TranscriptSegment } from '@cue/shared'

export type Frame = Float32Array // 16 kHz mono
export const SAMPLE_RATE = 16000
export const FRAME_SAMPLES = 512
export const FRAME_MS = (FRAME_SAMPLES / SAMPLE_RATE) * 1000
export type DisplaySurface = 'browser' | 'window' | 'monitor'
/** What a source is capturing right now. `surface` and `hasAudio` are set for shared screens, tabs and windows. */
export interface SourceInfo { label: string; deviceId?: string; surface?: DisplaySurface; hasAudio?: boolean; fellBack?: boolean }
export interface AudioSource {
  readonly speaker: Speaker
  /** Idempotent once started. A display source opens the browser's share picker, so call it straight from a click. */
  start(): Promise<void>
  stop(): void
  onFrame(cb: (frame: Frame, t: number) => void): () => void
  level(): number
  /** Fires when the capture ends on its own: Stop sharing, an unplugged microphone. Never after `stop()`. */
  onEnded?(cb: () => void): () => void
  /** Fires when `info()` changes while running, e.g. after switching the shared tab. */
  onChange?(cb: () => void): () => void
  info?(): SourceInfo
}
export interface SttFinal { text: string; tStart: number; tEnd: number; vadMs: number; sttMs: number }
/** `pause` completes any utterance in progress (its final still arrives) and starts a fresh timeline at the next push. */
export interface SttStream { push(frame: Frame, t: number): void; /** Practice calls: the prospect's playback loudness 0..1, which raises the speech bar because the mic hears it as echo. */ echoLevel?: () => number; pause(): void; onPartial(cb: (text: string) => void): () => void; onFinal(cb: (f: SttFinal) => void): () => void; close(): void }
export interface SttEngine { load(onProgress?: (p: number) => void): Promise<void>; createStream(speaker: Speaker): SttStream; dispose(): void }
export interface TtsEngine { load(onProgress?: (p: number) => void): Promise<void>; speak(text: string, opts?: { voice?: string; signal?: AbortSignal }): AsyncIterable<Float32Array>; readonly sampleRate: number }
export interface LlmMessage { role: 'user' | 'assistant'; content: string }
export interface LlmRequest { system: string; messages: LlmMessage[]; maxTokens: number; temperature?: number; signal?: AbortSignal; cacheSystem?: boolean }
export interface LlmClient { stream(req: LlmRequest): AsyncIterable<string>; warm(system: string): Promise<void> }
/** tStart/tEnd are ms on the same clock as `CueEngineOptions.now`. vadMs/sttMs are pipeline latencies passed through to Cue.latency. */
export type IngestSegment = TranscriptSegment & { vadMs?: number; sttMs?: number }
export interface EngineConfig {
  windowSize: number
  partialStableMs: number
  /** Stability window for a partial that already carries a clear objection, competitor or question. */
  fastPartialMs: number
  debounceMs: number
  minRequestGapMs: number
  threshold: number
  pendingMaxAgeMs: number
  maxTokens: number
  processAfter: number
  processEvery: number
  /** Discovery-gap cues wait for this much silence after the last cue so they never interrupt a live response. */
  processQuietMs: number
  /** A run with no token this long is aborted and reported as TimeoutError. */
  firstTokenTimeoutMs: number
  /** A run still open after this long is aborted and reported as TimeoutError (unless a cue already went out). */
  totalTimeoutMs: number
}
export interface CueEngineOptions {
  llm: LlmClient
  playbook: PlaybookDoc[]
  methodology: Methodology
  now?: () => number
  competitors?: string[]
  config?: Partial<EngineConfig>
  /** LLM failures (AuthError, RateLimitError, CorsError, ...) that dropped a cue. */
  onError?: (error: unknown) => void
}
/** onCue may fire twice for one cue.seq: first as soon as title+say stream in, then once more with the final `why`. Consumers upsert by seq. */
export interface CueEngine { ingest(seg: IngestSegment): void; onCue(cb: (cue: Cue) => void): () => void; onThinking(cb: (thinking: boolean) => void): () => void; setStatus(seq: number, status: CueStatus): void; meddpicc(): Record<string, { covered: boolean; evidence?: string; segmentId?: string }>; dispose(): void }
export interface Store { getSettings(): Promise<Settings>; saveSettings(s: Settings): Promise<void>; setApiKey(p: ProviderId, key: string): Promise<void>; getApiKey(p: ProviderId): Promise<string | null>; listCalls(): Promise<CallRecord[]>; getCall(id: string): Promise<CallRecord | null>; saveCall(c: CallRecord): Promise<void>; deleteCall(id: string): Promise<void>; deleteCalls(ids: readonly string[]): Promise<void>; deleteAll(): Promise<void>
  /** Built-in bots first, then custom ones oldest first. */
  listBots(): Promise<Bot[]>; getBot(id: string): Promise<Bot | null>
  /** Rejects built-in bots except the live copilot: duplicate one to get an editable copy. */
  saveBot(b: Bot): Promise<void>; deleteBot(id: string): Promise<void> }
