import { z } from 'zod'
import { CueTypeSchema, type Cue, type CueStatus, type TranscriptSegment } from '@cue/shared'
import { ApiError, TimeoutError } from '../llm/errors'
import type { CueEngine, CueEngineOptions, EngineConfig, IngestSegment, LlmRequest } from '../types'
import { createCoverageTracker } from './meddpicc'
import { buildSystemPrompt, buildUserPrompt } from './prompt'
import { buildIndex, type Hit } from './retrieval'
import { PartialJson } from './stream-json'
import { buildTriggerConfig, detectTriggers, priority, type Trigger } from './triggers'

const DEFAULTS: EngineConfig = {
  windowSize: 12,
  partialStableMs: 1200,
  debounceMs: 4000,
  minRequestGapMs: 2500,
  threshold: 0.5,
  pendingMaxAgeMs: 10_000,
  maxTokens: 260,
  processAfter: 20,
  processEvery: 10,
  processQuietMs: 10_000,
  firstTokenTimeoutMs: 4000,
  totalTimeoutMs: 10_000,
}
const SKIP_PENALTY = 0.1
const EXCERPT_CHARS = 160

const maxWords = (n: number) => z.string().trim().min(1).transform((s) => s.split(/\s+/).slice(0, n).join(' '))
const Draft = z.object({
  type: CueTypeSchema.optional().catch(undefined),
  source: z.object({ doc: z.string(), chunk: z.string() }).optional().catch(undefined),
  title: maxWords(8),
  say: maxWords(32),
  why: z.string().trim().min(1).max(240).optional().catch(undefined),
  meddpicc: z.array(z.string()).optional().catch(undefined),
})

interface Run { ctrl: AbortController; priority: number; done: Promise<void>; emitted: boolean; onFirstToken: () => void }
interface Pending { trigger: Trigger; arrivedAt: number; detectMs: number }

export function createCueEngine(opts: CueEngineOptions): CueEngine {
  const cfg = { ...DEFAULTS, ...opts.config }
  const now = opts.now ?? Date.now
  const { llm } = opts
  const index = buildIndex(opts.playbook)
  const triggerCfg = buildTriggerConfig(opts.playbook, opts.competitors)
  const tracker = createCoverageTracker(opts.methodology, triggerCfg.competitorRe)
  const system = buildSystemPrompt(opts.methodology, opts.playbook)

  const cueSubs = new Set<(c: Cue) => void>()
  const thinkingSubs = new Set<(t: boolean) => void>()
  const cues = new Map<number, { cue: Cue; status: CueStatus }>()
  const handled = new Map<string, Trigger['type']>()
  const skips: Partial<Record<Trigger['type'], number>> = {}
  let recent: TranscriptSegment[] = []
  let partial: IngestSegment | undefined
  let partialTimer: ReturnType<typeof setTimeout> | undefined
  let drainTimer: ReturnType<typeof setTimeout> | undefined
  let inflight: Run | undefined
  let pending: Pending | undefined
  let finalCount = 0
  let lastProcessAt = -Infinity
  let cueSeq = 0
  let lastEmitAt = -Infinity
  let lastEmitPriority = 0
  let lastStartAt = -Infinity
  let latestEmittedSeq = -Infinity
  let disposed = false

  llm.warm(system).catch(() => {})

  const emit = (cue: Cue) => {
    for (const cb of cueSubs) cb(cue)
  }
  let thinking = false
  const setThinking = (v: boolean) => {
    if (v === thinking) return
    thinking = v
    for (const cb of thinkingSubs) cb(v)
  }

  function evaluate(seg: IngestSegment): void {
    const t0 = performance.now()
    const found = detectTriggers(seg, triggerCfg, { uncovered: tracker.uncovered(), finalCount, processAfter: cfg.processAfter })
    let top: Trigger | undefined
    for (const t of found) {
      if (t.score < cfg.threshold + SKIP_PENALTY * (skips[t.type] ?? 0)) continue
      if (t.type === 'process' && (finalCount - lastProcessAt < cfg.processEvery || now() - lastEmitAt < cfg.processQuietMs)) continue
      if (!top || priority(t) > priority(top)) top = t
    }
    const detectMs = performance.now() - t0
    if (!top || handled.get(seg.id) === top.type) return
    handled.set(seg.id, top.type)
    consider({ trigger: top, arrivedAt: now(), detectMs })
  }

  const waitMs = (prio: number) =>
    Math.max(0, prio > lastEmitPriority ? 0 : lastEmitAt + cfg.debounceMs - now(), lastStartAt + cfg.minRequestGapMs - now())

  function consider(p: Pending): void {
    const prio = priority(p.trigger)
    if (inflight && prio > inflight.priority) {
      start(p)
      return
    }
    if (!pending || prio >= priority(pending.trigger)) pending = p
    drain()
  }

  function drain(): void {
    clearTimeout(drainTimer)
    if (disposed || inflight || !pending) return
    const p = pending
    if (now() - p.arrivedAt > cfg.pendingMaxAgeMs || p.trigger.segment.seq < latestEmittedSeq) {
      pending = undefined
      return
    }
    const wait = waitMs(priority(p.trigger))
    if (wait > 0) drainTimer = setTimeout(drain, wait)
    else {
      pending = undefined
      start(p)
    }
  }

  function start(p: Pending): void {
    lastStartAt = now()
    if (p.trigger.type === 'process') lastProcessAt = finalCount
    const prev = inflight
    prev?.ctrl.abort()
    const ctrl = new AbortController()
    let timeout: TimeoutError | undefined
    const expire = (what: string) => () => {
      timeout = new TimeoutError(`No ${what} from the model`)
      ctrl.abort()
    }
    const firstTimer = setTimeout(expire('first token'), cfg.firstTokenTimeoutMs)
    const totalTimer = setTimeout(expire('complete cue'), cfg.totalTimeoutMs)
    const run: Run = { ctrl, priority: priority(p.trigger), done: Promise.resolve(), emitted: false, onFirstToken: () => clearTimeout(firstTimer) }
    inflight = run
    setThinking(true)
    // Wait for the aborted run to unwind so two LLM calls are never open at once.
    run.done = (async () => {
      await prev?.done
      if (!run.ctrl.signal.aborted) await execute(p, run)
    })()
      .catch((e) => {
        if (!ctrl.signal.aborted) opts.onError?.(e)
      })
      .finally(() => {
        clearTimeout(firstTimer)
        clearTimeout(totalTimer)
        if (timeout && !run.emitted) opts.onError?.(timeout)
        if (inflight !== run) return
        inflight = undefined
        setThinking(false)
        drain()
      })
  }

  function resolveSource(src: { doc: string; chunk: string } | undefined, hits: Hit[]): Cue['source'] {
    if (src?.chunk === '') return undefined
    const h = (src && index.chunk(src.chunk)) || hits[0]
    return h && { doc: h.doc, chunk: h.chunkId, excerpt: h.text.slice(0, EXCERPT_CHARS) }
  }

  async function execute({ trigger: t, detectMs }: Pending, run: Run): Promise<void> {
    const { signal } = run.ctrl
    const seg = t.segment as IngestSegment
    const transcript = recent.some((s) => s.id === seg.id) ? recent : [...recent, seg]
    const hits = index.search(`${seg.text} ${transcript.at(-2)?.text ?? ''} ${t.detail ?? ''}`, 3)
    const req: LlmRequest = {
      system,
      messages: [{ role: 'user', content: buildUserPrompt(transcript, t, hits) }],
      maxTokens: cfg.maxTokens,
      signal,
      cacheSystem: true,
    }
    const parser = new PartialJson()
    const t0 = now()
    let firstToken: number | undefined
    let cue: Cue | undefined

    for await (const delta of llm.stream(req)) {
      if (signal.aborted) return
      run.onFirstToken()
      firstToken ??= now() - t0
      parser.push(delta)
      const f = parser.fields
      if (cue || !('title' in f) || !('say' in f)) continue
      const draft = Draft.safeParse(f)
      if (t.segment.seq < latestEmittedSeq) return
      if (!draft.success) {
        opts.onError?.(new ApiError('The model returned an unusable cue'))
        return
      }
      const source = resolveSource(draft.data.source, hits)
      cue = {
        seq: ++cueSeq,
        type: draft.data.type ?? t.type,
        title: draft.data.title,
        say: draft.data.say,
        why: draft.data.why ?? `Detected ${t.type} cue`,
        ...(source && { source }),
        trigger: { segmentId: seg.id, text: seg.text },
        priority: priority(t),
        createdAt: now(),
        latency: { vad: seg.vadMs, stt: seg.sttMs, trigger: detectMs, llmFirstToken: firstToken, total: Math.max(0, now() - seg.tEnd) },
      }
      run.emitted = true
      latestEmittedSeq = seg.seq
      lastEmitAt = now()
      lastEmitPriority = cue.priority
      cues.set(cue.seq, { cue, status: 'open' })
      emit(cue)
    }
    if (!cue || signal.aborted) return

    const final = Draft.safeParse(parser.fields)
    if (!final.success) {
      opts.onError?.(new ApiError('The model returned an unusable cue'))
      return
    }
    tracker.mark(final.data.meddpicc ?? [], seg)
    if (final.data.why && final.data.why !== cue.why) {
      cue = { ...cue, why: final.data.why }
      cues.get(cue.seq)!.cue = cue
      emit(cue)
    }
  }

  function schedulePartial(seg: IngestSegment): void {
    if (partial?.id === seg.id && partial.text === seg.text) return
    clearTimeout(partialTimer)
    partial = seg
    partialTimer = setTimeout(() => {
      if (!disposed && partial) evaluate(partial)
    }, cfg.partialStableMs)
  }

  return {
    ingest(seg) {
      if (disposed || !seg.text.trim()) return
      if (!seg.isFinal) return schedulePartial(seg)
      if (partial?.id === seg.id) {
        clearTimeout(partialTimer)
        partial = undefined
      }
      recent = [...recent.filter((s) => s.id !== seg.id), seg].slice(-cfg.windowSize)
      finalCount++
      tracker.update(seg)
      evaluate(seg)
    },
    onCue(cb) {
      cueSubs.add(cb)
      return () => cueSubs.delete(cb)
    },
    onThinking(cb) {
      thinkingSubs.add(cb)
      return () => thinkingSubs.delete(cb)
    },
    setStatus(seq, status) {
      const entry = cues.get(seq)
      if (!entry) return
      if (status === 'skipped' && entry.status !== 'skipped') skips[entry.cue.type] = (skips[entry.cue.type] ?? 0) + 1
      entry.status = status
    },
    meddpicc: () => tracker.snapshot(),
    dispose() {
      disposed = true
      clearTimeout(partialTimer)
      clearTimeout(drainTimer)
      inflight?.ctrl.abort()
      cueSubs.clear()
      thinkingSubs.clear()
    },
  }
}
