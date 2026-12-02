import type { CallRecord } from '@cue/shared'

export interface CallStats {
  talkRatioRep: number
  longestMonologueSec: number
  questionsAsked: number
  /** Spoken rep turns only; 0 until there is enough speech to mean something. */
  repWordsPerMinute: number
  cuesShown: number
  cuesUsed: number
  cuesSkipped: number
  latencyAvg: number
  latencyP50: number
  latencyP95: number
}

// Typed turns carry no speaking time, and a few seconds of speech is too little to quote a pace from.
const MIN_SPOKEN_MS = 400
const MIN_PACE_MS = 5000

type StatsInput = Pick<CallRecord, 'segments' | 'cues' | 'cueStatus'>

/** Nearest-rank percentile, q in [0,1]. O(n log n). */
export function percentile(values: readonly number[], q: number): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)]!
}

/** Segment times are milliseconds on the call clock. Only final segments count. */
export function computeCallStats({ segments, cues, cueStatus }: StatsInput): CallStats {
  let repMs = 0
  let totalMs = 0
  let longestMs = 0
  let questions = 0
  let spokenMs = 0
  let spokenWords = 0
  let runStart: number | undefined

  for (const s of segments) {
    if (!s.isFinal) continue
    totalMs += Math.max(0, s.tEnd - s.tStart)
    if (s.speaker !== 'rep') {
      runStart = undefined
      continue
    }
    const ms = Math.max(0, s.tEnd - s.tStart)
    repMs += ms
    if (ms >= MIN_SPOKEN_MS) {
      spokenMs += ms
      spokenWords += s.text.trim().split(/\s+/).length
    }
    questions += s.text.match(/\?/g)?.length ?? 0
    runStart ??= s.tStart
    longestMs = Math.max(longestMs, s.tEnd - runStart)
  }

  const statuses = Object.values(cueStatus)
  const totals = cues.map((c) => c.latency.total)
  return {
    talkRatioRep: totalMs ? repMs / totalMs : 0,
    longestMonologueSec: longestMs / 1000,
    questionsAsked: questions,
    repWordsPerMinute: spokenMs >= MIN_PACE_MS ? spokenWords / (spokenMs / 60000) : 0,
    cuesShown: cues.length,
    cuesUsed: statuses.filter((s) => s === 'used').length,
    cuesSkipped: statuses.filter((s) => s === 'skipped').length,
    latencyAvg: totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : 0,
    latencyP50: percentile(totals, 0.5),
    latencyP95: percentile(totals, 0.95),
  }
}
