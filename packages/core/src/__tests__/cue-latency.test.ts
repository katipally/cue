import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Cue } from '@cue/shared'
import { callSegments, samplePlaybook } from '../fixtures'
import { createCueEngine } from '../cue/engine'
import { MockLlmClient } from '../llm/mock'
import type { IngestSegment } from '../types'

// Provider model: 300 ms to first token, 15 ms per ~4-char token. Speech model: partials trail each spoken word by
// STT_LAG_MS, and the final lands HANGOVER_MS (VAD end-of-speech wait) plus the segment's own sttMs after speech end.
const FIRST_TOKEN_MS = 300
const TOKEN_MS = 15
const CHUNK_CHARS = 4
const STT_LAG_MS = 250
const HANGOVER_MS = 250
const BASE = 1_000_000

interface Event { at: number; seg: IngestSegment }

function replay(partials: boolean): Event[] {
  const events: Event[] = []
  for (const s of callSegments) {
    const words = s.text.split(/\s+/)
    if (partials && s.speaker === 'prospect') {
      words.forEach((_, i) => {
        const at = s.tStart + ((i + 1) / words.length) * (s.tEnd - s.tStart) + STT_LAG_MS
        events.push({ at, seg: { ...s, text: words.slice(0, i + 1).join(' '), isFinal: false, tEnd: at, vadMs: undefined, sttMs: undefined } })
      })
    }
    events.push({ at: s.tEnd + HANGOVER_MS + (s.sttMs ?? 0), seg: s })
  }
  return events.sort((a, b) => a.at - b.at)
}

const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.ceil(p * xs.length) - 1]!

const reply = (c: { type: string; title: string; say: string; why: string }) =>
  JSON.stringify({ type: c.type, say: c.say, title: c.title, source: { doc: 'pricing.md', chunk: 'pricing-1' }, meddpicc: [], why: c.why })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(BASE)
})
afterEach(() => vi.useRealTimers())

describe('cue latency on the fixture call', () => {
  // Speech end to first card, per cue. A negative value is a card that appeared while the prospect was still talking.
  it.each([
    { name: 'finals only (no speculation)', partials: false, maxP50: 1300 },
    { name: 'with prospect partials', partials: true, maxP50: 600 },
  ])('$name', async ({ name, partials, maxP50 }) => {
    const llm = new MockLlmClient(
      (req) => {
        const type = /Trigger \((\w+)\)/.exec(req.messages[0]!.content)![1]!
        return reply({ type, title: 'Offer the pilot first', say: 'Totally fair, so let us run a sixty day pilot on thirty trucks and compare the savings first.', why: 'Proof beats discounting.' })
      },
      { firstTokenMs: FIRST_TOKEN_MS, tokenMs: TOKEN_MS, chunkChars: CHUNK_CHARS },
    )
    const firstSeen = new Map<number, Cue>()
    const engine = createCueEngine({ llm, playbook: samplePlaybook, methodology: 'meddpicc' })
    engine.onCue((c) => firstSeen.has(c.seq) || firstSeen.set(c.seq, c))

    let t = 0
    for (const { at, seg } of replay(partials)) {
      await vi.advanceTimersByTimeAsync(at - t)
      t = at
      engine.ingest(seg)
    }
    await vi.advanceTimersByTimeAsync(15_000)
    engine.dispose()

    const speechEnd = new Map(callSegments.map((s) => [s.id, s.tEnd]))
    const cues = [...firstSeen.values()]
    const signed = cues.map((c) => c.createdAt - BASE - speechEnd.get(c.trigger.segmentId)!)
    const shown = signed.map((m) => Math.max(0, m))
    console.log(
      `${name}: cues=${cues.length} requests=${llm.calls.length} p50=${pct(shown, 0.5)}ms p95=${pct(shown, 0.95)}ms signed p50=${pct(signed, 0.5)}ms\n` +
        cues.map((c, i) => `  #${c.seq} ${c.type.padEnd(9)} ${String(signed[i]).padStart(6)}ms  ${c.trigger.text.slice(0, 50)}`).join('\n'),
    )
    expect(cues.length).toBeGreaterThanOrEqual(8)
    expect(llm.calls).toHaveLength(cues.length)
    expect(pct(shown, 0.5)).toBeLessThan(maxP50)
  })
})
