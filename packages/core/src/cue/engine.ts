import { z } from 'zod'
import { CueTypeSchema, type Cue, type CueStatus, type TranscriptSegment } from '@cue/shared'
import { ApiError, TimeoutError } from '../llm/errors'
import type { CueEngine, CueEngineOptions, EngineConfig, IngestSegment, LlmRequest } from '../types'
import { createCoverageTracker } from './meddpicc'
import { buildSystemPrompt, buildUserPrompt } from './prompt'
import { buildIndex, type Hit } from './retrieval'
import { PartialJson } from './stream-json'
import { buildTriggerConfig, detectTriggers, isFast, priority, type Trigger } from './triggers'

const DEFAULTS: EngineConfig = {
  windowSize: 12,
  partialStableMs: 1200,
  fastPartialMs: 600,
  debounceMs: 4000,
  minRequestGapMs: 2500,
  threshold: 0.5,
  pendingMaxAgeMs: 10_000,
  maxTokens: 100,
  processAfter: 20,
  processEvery: 10,
  processQuietMs: 10_000,
  firstTokenTimeoutMs: 4000,
  totalTimeoutMs: 10_000,
}
const SKIP_PENALTY = 0.1
const EXCERPT_CHARS = 160
const PENDING_TITLE = 'Suggested reply'

const maxWords = (n: number) => z.string().trim().min(1).transform((s) => s.split(/\s+/).slice(0, n).join(' '))
const Draft = z.object({
  type: CueTypeSchema.optional().catch(undefined),
  source: z.object({ doc: z.string(), chunk: z.string() }).optional().catch(undefined),
  title: maxWords(8).optional(),
  say: maxWords(32),
  why: z.string().trim().min(1).max(240).optional().catch(undefined),
  meddpicc: z.array(z.string()).optional().catch(undefined),
})

interface Run { ctrl: AbortController; priority: number; type: Trigger['type']; seg: IngestSegment; done: Promise<void>; emitted: boolean; onFirstToken: () => void }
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
  const handled = new Map<string, number>()
  const skips: Partial<Record<Trigger['type'], number>> = {}
  let recent: TranscriptSegment[] = []
  let partial: IngestSegment | undefined
  let partialTimer: ReturnType<typeof setTimeout> | undefined
  let armed: { id: string; type: Trigger['type'] } | undefined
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

  function detect(seg: IngestSegment): { found: Trigger[]; top?: Trigger } {
    const found = detectTriggers(seg, triggerCfg, { uncovered: tracker.uncovered(), finalCount, processAfter: cfg.processAfter }).filter(
      (t) =>
        t.score >= cfg.threshold + SKIP_PENALTY * (skips[t.type] ?? 0) &&
        !(t.type === 'process' && (finalCount - lastProcessAt < cfg.processEvery || now() - lastEmitAt < cfg.processQuietMs)),
    )
    return { found, top: found.reduce<Trigger | undefined>((top, t) => (!top || priority(t) > priority(top) ? t : top), undefined) }
  }

  /** A final decides the fate of the cue started on its partial: it keeps running if the final still carries the trigger, otherwise it is dropped. */
  function settleSpeculation(final: IngestSegment, found: Trigger[]): void {
    const supports = (type: Trigger['type']) => found.some((t) => t.type === type)
    if (inflight?.seg.id === final.id) {
      if (supports(inflight.type)) inflight.seg = final
      else if (!inflight.emitted) {
        inflight.ctrl.abort()
        handled.delete(final.id)
      }
    }
    if (pending?.trigger.segment.id === final.id && !supports(pending.trigger.type)) {
      pending = undefined
      handled.delete(final.id)
    }
  }

  function evaluate(seg: IngestSegment): void {
    const t0 = performance.now()
    const { found, top } = detect(seg)
    const detectMs = performance.now() - t0
    if (seg.isFinal) settleSpeculation(seg, found)
    if (!top || priority(top) <= (handled.get(seg.id) ?? 0)) return
    handled.set(seg.id, priority(top))
    consider({ trigger: top, arrivedAt: now(), detectMs })
  }

  const waitMs = (t: Trigger) =>
    isFast(t) ? 0 : Math.max(0, priority(t) > lastEmitPriority ? 0 : lastEmitAt + cfg.debounceMs - now(), lastStartAt + cfg.minRequestGapMs - now())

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
    const wait = waitMs(p.trigger)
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
    const run: Run = { ctrl, priority: priority(p.trigger), type: p.trigger.type, seg: p.trigger.segment as IngestSegment, done: Promise.resolve(), emitted: false, onFirstToken: () => clearTimeout(firstTimer) }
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
    let meta: Pick<Cue, 'seq' | 'trigger' | 'priority' | 'createdAt' | 'latency'>
    let seen = 0

    const compose = (d: z.output<typeof Draft>): Cue => {
      const source = resolveSource(d.source, hits)
      return { ...meta, type: d.type ?? t.type, title: d.title ?? PENDING_TITLE, say: d.say, why: d.why ?? `Detected ${t.type} cue`, ...(source && { source }) }
    }

    for await (const delta of llm.stream(req)) {
      if (signal.aborted) return
      run.onFirstToken()
      firstToken ??= now() - t0
      parser.push(delta)
      const f = parser.fields
      const size = Object.keys(f).length
      if (!('say' in f) || size === seen) continue
      seen = size
      if (!cue && seg.seq < latestEmittedSeq) return
      const draft = Draft.safeParse(f)
      if (!draft.success) {
        if (cue) continue
        opts.onError?.(new ApiError('The model returned an unusable cue'))
        return
      }
      if (!cue) {
        const at = run.seg
        meta = {
          seq: ++cueSeq,
          trigger: { segmentId: at.id, text: at.text },
          priority: priority(t),
          createdAt: now(),
          latency: { vad: at.vadMs, stt: at.sttMs, trigger: detectMs, llmFirstToken: firstToken, total: Math.max(0, now() - at.tEnd) },
        }
        run.emitted = true
        latestEmittedSeq = seg.seq
        lastEmitAt = now()
        lastEmitPriority = meta.priority
        cue = compose(draft.data)
        cues.set(cue.seq, { cue, status: 'open' })
        emit(cue)
        continue
      }
      const next = compose(draft.data)
      if (JSON.stringify(next) === JSON.stringify(cue)) continue
      cue = next
      cues.get(cue.seq)!.cue = cue
      emit(cue)
    }
    if (!cue || signal.aborted) return

    const final = Draft.safeParse(parser.fields)
    if (final.success) tracker.mark(final.data.meddpicc ?? [], run.seg)
  }

  function schedulePartial(seg: IngestSegment): void {
    if (partial?.id === seg.id && partial.text === seg.text) return
    const { top } = detect(seg)
    const fast = top && isFast(top) ? top.type : undefined
    const keepClock = fast !== undefined && armed?.id === seg.id && armed.type === fast
    partial = seg
    if (keepClock) return
    clearTimeout(partialTimer)
    armed = fast && { id: seg.id, type: fast }
    partialTimer = setTimeout(() => {
      armed = undefined
      if (!disposed && partial) evaluate(partial)
    }, fast ? cfg.fastPartialMs : cfg.partialStableMs)
  }

  return {
    ingest(seg) {
      if (disposed || !seg.text.trim()) return
      if (!seg.isFinal) return schedulePartial(seg)
      if (partial?.id === seg.id) {
        clearTimeout(partialTimer)
        partial = undefined
        armed = undefined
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
