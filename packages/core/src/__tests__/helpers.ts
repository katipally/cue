import { vi } from 'vitest'
import type { Cue, PlaybookDoc } from '@cue/shared'
import { createCueEngine } from '../cue/engine'
import type { MockLlmClient } from '../llm/mock'
import type { CueEngine, CueEngineOptions, IngestSegment } from '../types'

let n = 0
export function seg(speaker: 'rep' | 'prospect', text: string, extra: Partial<IngestSegment> = {}): IngestSegment {
  n++
  const t = Date.now()
  return { id: `x${n}`, seq: n, speaker, text, isFinal: true, tStart: t - 2000, tEnd: t, ...extra }
}

export const cueJson = (o: Partial<{ type: string; title: string; say: string; why: string; chunk: string; meddpicc: string[] }> = {}) =>
  JSON.stringify({
    type: o.type ?? 'objection',
    source: { doc: 'pricing.md', chunk: o.chunk ?? 'pricing-1' },
    title: o.title ?? 'Offer the pilot',
    say: o.say ?? 'Let us run a sixty day pilot so you see the savings first.',
    why: o.why ?? 'Proof beats discounting.',
    ...(o.meddpicc && { meddpicc: o.meddpicc }),
  })

const tinyPlaybook: PlaybookDoc[] = [
  { id: 'pricing', name: 'pricing.md', kind: 'pricing', size: 40, chunks: [{ id: 'pricing-1', text: 'Pilot option: sixty day pilot for a flat fee.' }] },
  { id: 'battlecard-acme', name: 'battlecard-acme.md', kind: 'battlecard', size: 20, chunks: [{ id: 'bc-1', text: 'Acme is strong in freight but weak in dispatch.' }] },
]

export function setup(llm: MockLlmClient, opts: Partial<CueEngineOptions> = {}) {
  const cues: Cue[] = []
  const thinking: boolean[] = []
  const errors: unknown[] = []
  const engine: CueEngine = createCueEngine({ llm, playbook: tinyPlaybook, methodology: 'meddpicc', onError: (e) => errors.push(e), ...opts })
  engine.onCue((c) => cues.push(c))
  engine.onThinking((t) => thinking.push(t))
  return { engine, cues, thinking, errors }
}

export const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms)
