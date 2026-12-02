import { LATENCY_STAGES as STAGES, type BotRole, type CallRecord, type Cue, type CueStatus, type LatencyStage, type MeddpiccCoverage, type Methodology, type Speaker, type TranscriptSegment } from '@cue/shared'
import { NoTabAudioError } from '../audio/display-source'
import type { AudioSource, CueEngine, DisplaySurface, SttEngine, SttFinal, SttStream, Store } from '../types'
import { createEchoFilter } from '../practice/echo'
import { saidCue } from './cue-match'
import { createCoverageTracker } from '../cue/meddpicc'
import type { LessonMemo, PracticeProspect } from '../practice/prospect'
import { computeCallStats, percentile } from './stats'

export type SessionStatus = 'idle' | 'preparing' | 'live' | 'ending' | 'ended' | 'error'
export type SessionErrorCode = 'mic-denied' | 'no-tab-audio' | 'stt-load-failed' | 'llm-auth' | 'save-failed'

/** 'source-ended' is a capture that stopped on its own (Stop sharing, unplugged mic); the others are a source that failed to start. */
export type SourceErrorCode = 'mic-denied' | 'no-tab-audio' | 'share-cancelled' | 'source-ended'
export interface SourceError { speaker: Speaker; code: SourceErrorCode; surface?: DisplaySurface; cause?: unknown }

export interface LatencySeries { samples: number[]; p50: number; p95: number }

/** A buyer call is practice against a buyer bot; a coach call is practice with a teacher, which runs no cue engine. */
export type CallType = 'live' | 'buyer' | 'coach'

/** The coach's latest memo, plus every concept it has taught so far on this call. */
export interface Lesson extends LessonMemo { skills: string[] }

export interface TalkStats {
  repMs: number
  prospectMs: number
  longestRepTurnMs: number
  /** 0 until there is enough speech to quote a pace. */
  wordsPerMinute: number
  questions: number
}

export interface SessionState {
  status: SessionStatus
  /** Set with status 'error', or with status 'ended' when only saving failed (the record is still returned by end()). */
  error: SessionErrorCode | null
  paused: boolean
  /** The rep's microphone is not listened to; the call and the clock keep running. */
  muted: boolean
  /** Call clock in ms. */
  elapsedMs: number
  loadProgress: number
  /** Windowed tail for the UI. The full list goes into the saved record. */
  segments: TranscriptSegment[]
  totalSegments: number
  partials: Record<Speaker, string>
  currentCue: Cue | null
  queuedCues: Cue[]
  cueStatus: Record<number, CueStatus>
  thinking: boolean
  levels: Record<Speaker, number>
  /** False on a live call with only the mic, or while the shared surface has no audio: nothing can hear the prospect. */
  hearsProspect: boolean
  /** What each channel captures right now. A channel with no source is absent. */
  sources: {
    rep?: { label: string; deviceId?: string; fellBack?: boolean }
    prospect?: { label: string; surface: DisplaySurface; hasAudio: boolean }
  }
  /** The latest add, replace or end that failed. The call keeps running without the failed source. Cleared by the next successful change. */
  sourceError: SourceError | null
  callType: CallType
  /** The checklist `meddpicc` is keyed by. */
  methodology: Methodology
  latency: Record<LatencyStage, LatencySeries>
  /** Practice calls: ms from the rep's last word to the first sound of the prospect's reply. */
  replyLatency: LatencySeries
  /** ms from the end of a spoken turn to its final transcript, one sample per final. */
  sttLatency: LatencySeries
  talkRatio: number
  talk: TalkStats
  /** Coach calls: null until the coach's first valid memo. */
  lesson: Lesson | null
  /** Evidence is tracked from every final segment, with or without a cue engine. Always empty on a coach call. */
  meddpicc: MeddpiccCoverage
  /** The raw store failure behind error 'save-failed', e.g. StoreQuotaError or StoreValidationError. */
  saveError?: unknown
}

export interface CallSessionOptions {
  mode: CallRecord['mode']
  store: Store
  cueEngine: CueEngine
  stt?: SttEngine
  sources?: AudioSource[]
  practice?: PracticeProspect
  /** The bot whose methodology this call follows, recorded so its debrief uses it. A practice call's own bot wins. */
  bot?: { id?: string; role: BotRole }
  /** The qualification checklist to track. Absent means MEDDPICC. */
  methodology?: Methodology
  now?: () => number
  title?: string
  account?: string
  /** Rejects when the LLM key is missing or invalid; mapped to 'llm-auth'. */
  verifyLlm?: () => Promise<void>
  tailSize?: number
}

export interface CallSession {
  getState(): SessionState
  subscribe(cb: () => void): () => void
  start(): Promise<void>
  end(): Promise<CallRecord>
  pause(): void
  resume(): void
  /** Stops (or resumes) listening to the rep's microphone without pausing the call. An open utterance is committed. */
  setMuted(muted: boolean): void
  /** Adds a typed rep turn as a final segment, feeding the cue engine and the practice prospect like spoken words. Ignored unless live and not paused. */
  sendText(text: string): void
  useCue(seq: number): void
  skipCue(seq: number): void
  /**
   * Starts `source` and makes it the speaker's channel, e.g. the prospect's tab shared after the call began.
   * Call it straight from a click: a display source opens the browser's picker. The previous source keeps running until the new one is
   * up, then its open utterance is committed and a fresh speech stream takes over, on the same call clock and transcript.
   * Resolves false when the source could not start (see `sourceError`; the previous source is untouched) or the call is not live.
   */
  addSource(speaker: Speaker, source: AudioSource): Promise<boolean>
  /** Same as `addSource`; reads better when a channel already has a source. */
  replaceSource(speaker: Speaker, source: AudioSource): Promise<boolean>
  /** Stops the speaker's source without ending the call. */
  removeSource(speaker: Speaker): void
  /** Show the next queued cue; the current one goes to the back of the queue, still open. */
  nextQueued(): void
  /**
   * Saves the in-progress call under its final id. Autosave calls it every 10 s; call it again on pagehide.
   * Coalesces with a save already running, never rejects, and does nothing before the call goes live or after end().
   */
  checkpoint(): Promise<void>
  /** Tears down timers and subscriptions. A live call with content gets a best-effort final checkpoint. */
  dispose(): void
}

class SessionError extends Error {
  constructor(readonly code: SessionErrorCode, cause?: unknown) {
    super(code, { cause })
  }
}

const TICK_MS = 33
const MAX_QUEUE = 10
/** A cue is a moment, not a to-do: it lapses after this long, or after this many turns that moved past it. */
const CUE_TTL_MS = 25_000
const CUE_MAX_TURNS = 2
const MAX_SAMPLES = 100
const AUTOSAVE_MS = 10_000
const SPEAKERS = ['rep', 'prospect'] as const

const series = (samples: number[]): LatencySeries => ({ samples, p50: percentile(samples, 0.5), p95: percentile(samples, 0.95) })

const latencyState = (samples: Record<LatencyStage, number[]>) =>
  Object.fromEntries(STAGES.map((s) => [s, series(samples[s])])) as Record<LatencyStage, LatencySeries>

async function step<T>(code: SessionErrorCode, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (cause) {
    throw new SessionError(code, cause)
  }
}

const isAuthError = (err: unknown) => /\b(401|403)\b|unauthori[sz]ed|api[- ]key/i.test(`${(err as { status?: number })?.status ?? ''} ${(err as Error)?.message ?? ''}`)

export function createCallSession(opts: CallSessionOptions): CallSession {
  const { mode, store, cueEngine, stt, practice, methodology = 'meddpicc', now = Date.now, tailSize = 200 } = opts
  const initialSources = opts.sources ?? []

  const all: TranscriptSegment[] = []
  const inFlight: Partial<Record<Speaker, string>> = {}
  const cues: Cue[] = []
  const cueStatus: Record<number, CueStatus> = {}
  const samples = Object.fromEntries(STAGES.map((s) => [s, [] as number[]])) as Record<LatencyStage, number[]>
  const talkMs = { rep: 0, prospect: 0 }
  const callBot = practice?.bot ?? opts.bot
  const callType: CallType = mode === 'live' ? 'live' : practice?.bot?.role === 'coach' ? 'coach' : 'buyer'
  const tracker = callType === 'coach' ? undefined : createCoverageTracker(methodology, undefined)
  const skills: string[] = []
  let sttSamples: number[] = []
  const cleanups: (() => void)[] = []
  const wired: Partial<Record<Speaker, { source: AudioSource; stream?: SttStream; off: () => void }>> = {}
  const swaps: Record<Speaker, number> = { rep: 0, prospect: 0 }
  const echo = createEchoFilter()
  const listeners = new Set<() => void>()

  let seq = 0
  let tick: ReturnType<typeof setInterval> | undefined
  let runStart = 0
  let elapsedBase = 0
  let startedAt = now()
  // Speech stamps frames on performance.now(). Segments are shown on the call clock; the cue engine gets them on the `now` clock because it measures latency as now() - tEnd.
  let frameStart = 0
  // Frame-clock pauses, oldest first. Speech after a pause sits `ms` later on the frame clock than on the call clock.
  const pauses: { frameAt: number; callAt: number; ms: number }[] = []
  let pausedAtFrame = 0
  let queue: Cue[] = []
  let current: Cue | null = null
  const cueAge = new Map<number, { at: number; prospect: number; rep: number }>()
  let lastRepText = ''
  let torn = false
  let record: CallRecord | undefined
  const recordId = crypto.randomUUID()
  let wentLive = false
  let unsaved = false
  let lastSaveAt = 0
  let saving: Promise<void> | undefined

  let state: SessionState = {
    status: 'idle', error: null, paused: false, muted: false, elapsedMs: 0, loadProgress: 0,
    segments: [], totalSegments: 0, partials: { rep: '', prospect: '' },
    currentCue: null, queuedCues: [], cueStatus: {}, thinking: false,
    levels: { rep: 0, prospect: 0 }, hearsProspect: !!practice || initialSources.some((s) => s.speaker === 'prospect'), sources: {}, sourceError: null,
    callType, methodology, latency: latencyState(samples), replyLatency: series([]), sttLatency: series([]), talkRatio: 0, lesson: null, meddpicc: {},
    talk: { repMs: 0, prospectMs: 0, longestRepTurnMs: 0, wordsPerMinute: 0, questions: 0 },
  }

  const getState = () => state

  const set = (patch: Partial<SessionState>) => {
    state = { ...state, ...patch }
    listeners.forEach((l) => { l() })
  }

  const toCallTime = (t: number) => Math.max(0, t - frameStart - pauses.reduce((sum, p) => (p.frameAt < t ? sum + p.ms : sum), 0))
  const toEngineTime = (t: number) => now() - performance.now() + t + frameStart + pauses.reduce((sum, p) => (p.callAt < t ? sum + p.ms : sum), 0)

  const elapsed = () => (state.paused || !runStart ? elapsedBase : elapsedBase + (now() - runStart))

  const publishSegments = () =>
    set({
      segments: all.slice(-tailSize),
      totalSegments: all.length,
      partials: {
        rep: all.find((s) => s.id === inFlight.rep)?.text ?? '',
        prospect: all.find((s) => s.id === inFlight.prospect)?.text ?? '',
      },
      talkRatio: talkMs.rep + talkMs.prospect ? talkMs.rep / (talkMs.rep + talkMs.prospect) : 0,
    })

  // In-flight segments sit at the tail, so scanning backwards is O(1) in practice.
  const indexOf = (id: string | undefined) => (id ? all.findLastIndex((s) => s.id === id) : -1)

  function showPartial(speaker: Speaker, text: string, id?: string) {
    if (!text.trim()) return
    const i = indexOf(inFlight[speaker])
    let segment: TranscriptSegment
    if (i >= 0) segment = all[i] = { ...all[i]!, text, tEnd: elapsed() }
    else {
      const t = elapsed()
      segment = { id: id ?? `${speaker}-${seq}`, speaker, text, isFinal: false, tStart: t, tEnd: t, seq: seq++ }
      inFlight[speaker] = segment.id
      all.push(segment)
    }
    publishSegments()
    return segment
  }

  /** A prospect partial lets the cue engine start on a clear trigger before the sentence is final. */
  function hearPartial(speaker: Speaker, text: string, id?: string) {
    const segment = showPartial(speaker, text, id)
    if (segment && speaker === 'prospect') cueEngine.ingest({ ...segment, tStart: toEngineTime(segment.tStart), tEnd: toEngineTime(segment.tEnd) })
  }

  /** Drops what the mic heard of the prospect's own voice, including any partial of it already shown. */
  function isEcho(speaker: Speaker, text: string, at: number) {
    if (speaker !== 'rep' || !practice || !echo.isEcho(text, at)) return false
    const i = indexOf(inFlight.rep)
    if (i >= 0) {
      all.splice(i, 1)
      delete inFlight.rep
      publishSegments()
    }
    return true
  }

  function finalize(speaker: Speaker, text: string, timing?: Partial<Omit<SttFinal, 'text'>> & { interrupted?: boolean }) {
    const i = indexOf(inFlight[speaker])
    const finalText = text.trim() || (i >= 0 ? all[i]!.text : '')
    if (!finalText) return
    if (i < 0) showPartial(speaker, finalText)
    const at = i < 0 ? all.length - 1 : i
    const base = all[at]!
    const segment: TranscriptSegment = { ...base, text: finalText, isFinal: true, tEnd: elapsed(), ...timing }
    all[at] = segment
    delete inFlight[speaker]
    unsaved = true
    talkMs[speaker] += Math.max(0, segment.tEnd - segment.tStart)
    if (timing?.sttMs !== undefined) sttSamples = [...sttSamples, timing.sttMs].slice(-MAX_SAMPLES)
    publishSegments()
    const stats = computeCallStats({ segments: all, cues, cueStatus })
    set({
      sttLatency: series(sttSamples),
      talk: { repMs: talkMs.rep, prospectMs: talkMs.prospect, longestRepTurnMs: stats.longestMonologueSec * 1000, wordsPerMinute: stats.repWordsPerMinute, questions: stats.questionsAsked },
    })
    tracker?.update(segment)
    refreshMeddpicc()
    if (state.status === 'ending') return
    settleCues(speaker, segment)
    cueEngine.ingest({ ...segment, tStart: toEngineTime(segment.tStart), tEnd: toEngineTime(segment.tEnd) })
    if (speaker === 'rep') practice?.hear(finalText)
  }

  /** The session's own tracker wins where it has a hit; the cue engine adds what its model tagged. Each hit is stamped with its line's call-clock start. */
  function refreshMeddpicc() {
    const merged: MeddpiccCoverage = { ...cueEngine.meddpicc() }
    for (const [key, item] of Object.entries(tracker?.snapshot() ?? {})) if (item.covered) merged[key] = item
    const next = Object.fromEntries(
      Object.entries(merged).map(([key, item]) => {
        const t = item.covered ? all[indexOf(item.segmentId)]?.tStart : undefined
        return [key, t === undefined ? item : { ...item, t }]
      }),
    )
    if (JSON.stringify(next) !== JSON.stringify(state.meddpicc)) {
      unsaved = true
      set({ meddpicc: next })
    }
  }

  function addCue(cue: Cue) {
    const known = cues.findLastIndex((c) => c.seq === cue.seq)
    if (known >= 0) {
      cues[known] = cue
      if (current?.seq === cue.seq) current = cue
      else queue = queue.map((q) => (q.seq === cue.seq ? cue : q))
      publishCues()
      return
    }
    cues.push(cue)
    cueStatus[cue.seq] = 'open'
    cueAge.set(cue.seq, { at: elapsed(), prospect: 0, rep: 0 })
    for (const stage of STAGES) {
      const v = cue.latency[stage]
      if (v === undefined) continue
      samples[stage] = [...samples[stage], v].slice(-MAX_SAMPLES)
    }
    if (current && cue.priority > current.priority) {
      cueStatus[current.seq] = 'expired'
      cueEngine.setStatus(current.seq, 'expired')
      cueAge.delete(current.seq)
      current = cue
    } else if (!current) current = cue
    else {
      const at = queue.findIndex((q) => q.priority < cue.priority)
      queue = [...queue.slice(0, at < 0 ? queue.length : at), cue, ...(at < 0 ? [] : queue.slice(at))].slice(0, MAX_QUEUE)
    }
    publishCues()
  }

  function publishCues() {
    unsaved = true
    set({
      currentCue: current,
      queuedCues: queue,
      cueStatus: { ...cueStatus },
      latency: latencyState(samples),
    })
  }

  function resolveCue(seq: number, status: CueStatus) {
    if (cueStatus[seq] !== 'open') return
    cueStatus[seq] = status
    cueAge.delete(seq)
    cueEngine.setStatus(seq, status)
    if (current?.seq === seq) {
      current = queue[0] ?? null
      queue = queue.slice(1)
    } else queue = queue.filter((c) => c.seq !== seq)
    publishCues()
  }

  /** Auto-resolves open cues against what was just said: delivered lines are used, and cues the conversation has moved past expire. O(open cues * words). */
  function settleCues(speaker: Speaker, segment: TranscriptSegment) {
    const said = speaker === 'rep' ? `${lastRepText} ${segment.text}` : ''
    if (speaker === 'rep') lastRepText = segment.text
    for (const cue of [current, ...queue]) {
      const age = cue && cueAge.get(cue.seq)
      if (!cue || !age || cue.trigger.segmentId === segment.id) continue
      if (speaker === 'rep' && saidCue(said, cue.say)) resolveCue(cue.seq, 'used')
      else if (++age[speaker] >= CUE_MAX_TURNS) resolveCue(cue.seq, 'expired')
    }
  }

  function expireStaleCues() {
    const t = elapsed()
    for (const cue of [current, ...queue]) if (cue && t - (cueAge.get(cue.seq)?.at ?? t) >= CUE_TTL_MS) resolveCue(cue.seq, 'expired')
  }

  const levelOf = (speaker: Speaker) => {
    if (speaker === 'rep' && state.muted) return 0
    const level = wired[speaker]?.source.level() ?? (speaker === 'prospect' ? practice?.level() : 0) ?? 0
    return Math.min(1, Math.max(0, level))
  }

  function onTick() {
    const t = elapsed()
    const levels = { rep: levelOf('rep'), prospect: levelOf('prospect') }
    if (current) expireStaleCues()
    if (unsaved && now() - lastSaveAt >= AUTOSAVE_MS) void checkpoint()
    if (t !== state.elapsedMs || levels.rep !== state.levels.rep || levels.prospect !== state.levels.prospect) {
      set({ elapsedMs: t, levels })
    }
  }

  function teardown() {
    if (torn) return
    torn = true
    clearInterval(tick)
    tick = undefined
    for (const fn of cleanups.splice(0)) fn()
    for (const speaker of SPEAKERS) unwire(speaker)
    practice?.dispose()
    cueEngine.dispose()
  }

  const hasContent = () => cues.length > 0 || all.some((s) => s.isFinal)

  function checkpoint(): Promise<void> {
    if (!wentLive || record) return Promise.resolve()
    unsaved = true
    return (saving ??= (async () => {
      try {
        while (unsaved && !record && hasContent()) {
          unsaved = false
          lastSaveAt = now()
          await store.saveCall(buildRecord())
        }
      } catch {
        unsaved = true
      } finally {
        saving = undefined
      }
    })())
  }

  function fail(code: SessionErrorCode) {
    void checkpoint()
    teardown()
    set({ status: 'error', error: code })
  }

  function wire(source: AudioSource) {
    const { speaker } = source
    const stream = stt?.createStream(speaker)
    const offs = [source.onEnded?.(() => dropEnded(source)), source.onChange?.(() => publishSources())]
    if (stream) {
      if (speaker === 'rep') stream.echoLevel = practice?.level
      offs.push(
        source.onFrame((frame, t) => {
          if (state.paused || (speaker === 'rep' && state.muted)) return
          stream.push(frame, t)
          if (speaker === 'rep') practice?.hearFrame(frame)
        }),
        stream.onPartial((text) => {
          if (isEcho(speaker, text, elapsed())) return
          hearPartial(speaker, text)
          if (speaker === 'rep') practice?.hearPartial(text)
        }),
        stream.onFinal(({ text, ...timing }) => {
          const tStart = toCallTime(timing.tStart)
          if (!isEcho(speaker, text, tStart)) finalize(speaker, text, { ...timing, tStart, tEnd: toCallTime(timing.tEnd) })
        }),
      )
    }
    wired[speaker] = { source, stream, off: () => offs.forEach((off) => { off?.() }) }
  }

  function unwire(speaker: Speaker) {
    const w = wired[speaker]
    if (!w) return
    delete wired[speaker]
    w.off()
    w.source.stop()
    w.stream?.close()
  }

  /** Commits the speaker's open utterance from its partial text, since the closing stream's own final would arrive late. */
  function release(speaker: Speaker) {
    finalize(speaker, '')
    unwire(speaker)
  }

  function publishSources(sourceError?: SourceError | null) {
    const rep = wired.rep?.source.info?.()
    const prospect = wired.prospect?.source.info?.()
    const prospectState = wired.prospect && { label: prospect?.label || 'Shared audio', surface: prospect?.surface ?? 'browser', hasAudio: prospect?.hasAudio ?? true }
    set({
      sources: {
        ...(wired.rep && { rep: { label: rep?.label || 'Microphone', deviceId: rep?.deviceId, ...(rep?.fellBack && { fellBack: true }) } }),
        ...(prospectState && { prospect: prospectState }),
      },
      hearsProspect: !!practice || !!prospectState?.hasAudio,
      ...(sourceError !== undefined && { sourceError }),
    })
  }

  function dropEnded(source: AudioSource) {
    if (wired[source.speaker]?.source !== source) return
    swaps[source.speaker]++
    release(source.speaker)
    publishSources({ speaker: source.speaker, code: 'source-ended' })
  }

  const startFailure = (speaker: Speaker, cause: unknown): SourceError =>
    speaker === 'rep'
      ? { speaker, code: 'mic-denied', cause }
      : cause instanceof NoTabAudioError
        ? { speaker, code: 'no-tab-audio', surface: cause.surface, cause }
        : { speaker, code: 'share-cancelled', cause }

  async function setSource(speaker: Speaker, source: AudioSource): Promise<boolean> {
    if (source.speaker !== speaker) throw new TypeError(`A ${source.speaker} source cannot serve the ${speaker} channel`)
    if (torn || state.status !== 'live') {
      source.stop()
      return false
    }
    const mine = ++swaps[speaker]
    try {
      // Nothing may be awaited before this call: the browser's share picker needs the click's user activation.
      await source.start()
    } catch (cause) {
      source.stop()
      if (mine === swaps[speaker] && !torn) publishSources(startFailure(speaker, cause))
      return false
    }
    if (torn || mine !== swaps[speaker]) {
      source.stop()
      return false
    }
    release(speaker)
    wire(source)
    publishSources(null)
    return true
  }

  async function prepare() {
    cleanups.push(cueEngine.onCue((cue) => { addCue(cue); refreshMeddpicc() }))
    cleanups.push(cueEngine.onThinking((thinking) => { set({ thinking }); if (!thinking) refreshMeddpicc() }))
    if (practice) {
      cleanups.push(practice.onUtterance((u) => {
        echo.spoke(u.id, u.text, elapsed())
        return u.isFinal ? finalize('prospect', u.text, u.interrupted ? { interrupted: true } : undefined) : hearPartial('prospect', u.text, u.id)
      }))
      cleanups.push(practice.onError((err) => { if (isAuthError(err)) fail('llm-auth') }))
      cleanups.push(practice.onLatency((ms) => set({ replyLatency: series([...state.replyLatency.samples, ms].slice(-MAX_SAMPLES)) })))
      cleanups.push(practice.onLesson((memo) => {
        if (memo.concept && !skills.includes(memo.concept)) skills.push(memo.concept)
        set({ lesson: { ...memo, skills: [...skills] } })
      }))
    }

    await Promise.all([
      opts.verifyLlm && step('llm-auth', opts.verifyLlm),
      stt && step('stt-load-failed', () => stt.load((p) => set({ loadProgress: p }))),
    ])
    if (torn) return

    for (const source of initialSources) wire(source)
    for (const source of initialSources) await step(source.speaker === 'rep' ? 'mic-denied' : 'no-tab-audio', () => source.start())
    if (torn) for (const source of initialSources) source.stop()
    else if (initialSources.length) publishSources()
  }

  return {
    getState,
    subscribe(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },

    async start() {
      if (state.status !== 'idle') return
      set({ status: 'preparing' })
      try {
        await prepare()
      } catch (err) {
        if (getState().status === 'preparing') fail(err instanceof SessionError ? err.code : 'stt-load-failed')
        return
      }
      if (torn || getState().status !== 'preparing') return
      startedAt = now()
      runStart = startedAt
      lastSaveAt = startedAt
      wentLive = true
      frameStart = performance.now()
      tick = setInterval(onTick, TICK_MS)
      set({ status: 'live' })
      onTick()
      practice?.open()
    },

    async end() {
      if (record) return record
      set({ status: 'ending', elapsedMs: elapsed() })
      for (const speaker of SPEAKERS) finalize(speaker, '')
      refreshMeddpicc()
      teardown()
      record = buildRecord()
      let error: SessionErrorCode | null = null
      let saveError: unknown
      // A call that never went live has nothing worth keeping. An in-flight checkpoint settles first so the final write is the last.
      if (wentLive) {
        await saving
        try {
          await store.saveCall(record)
        } catch (e) {
          error = 'save-failed'
          saveError = e
        }
      }
      set({ status: 'ended', error, saveError })
      return record
    },

    addSource: setSource,
    replaceSource: setSource,
    removeSource(speaker) {
      if (torn || state.status !== 'live') return
      swaps[speaker]++
      release(speaker)
      publishSources(null)
    },

    pause() {
      if (state.status !== 'live' || state.paused) return
      elapsedBase += now() - runStart
      pausedAtFrame = performance.now()
      pauses.push({ frameAt: pausedAtFrame, callAt: toCallTime(pausedAtFrame), ms: 0 })
      set({ paused: true, elapsedMs: elapsedBase })
      practice?.interrupt()
      for (const w of Object.values(wired)) w.stream?.pause()
      void checkpoint()
    },
    resume() {
      if (!state.paused) return
      runStart = now()
      pauses.at(-1)!.ms = performance.now() - pausedAtFrame
      set({ paused: false })
      void checkpoint()
    },
    setMuted(muted) {
      if (state.muted === muted) return
      set({ muted })
      if (muted) wired.rep?.stream?.pause()
    },
    sendText(text) {
      const typed = text.trim()
      if (!typed || state.status !== 'live' || state.paused) return
      finalize('rep', '')
      finalize('rep', typed)
    },
    checkpoint,

    useCue: (seq) => resolveCue(seq, 'used'),
    skipCue: (seq) => resolveCue(seq, 'skipped'),
    nextQueued() {
      if (!queue.length) return
      const [next, ...rest] = queue
      queue = current ? [...rest, current] : rest
      current = next!
      publishCues()
    },

    dispose() {
      void checkpoint()
      teardown()
      listeners.clear()
    },
  }

  function buildRecord(): CallRecord {
    return {
      id: recordId,
      title: opts.title ?? `${mode === 'practice' ? 'Practice' : 'Call'} ${new Date(startedAt).toLocaleString()}`,
      ...(opts.account && { account: opts.account }),
      mode,
      startedAt,
      endedAt: now(),
      segments: all.filter((s) => s.isFinal),
      cues,
      cueStatus: Object.fromEntries(Object.entries(cueStatus)),
      meddpicc: state.meddpicc,
      ...(callBot && { botRole: callBot.role, ...(callBot.id && { botId: callBot.id }) }),
    }
  }
}
