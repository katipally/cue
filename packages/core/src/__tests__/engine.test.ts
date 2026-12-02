import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthError, TimeoutError } from '../llm/errors'
import { MockLlmClient, type MockTiming } from '../llm/mock'
import type { LlmRequest } from '../types'
import { cueJson, seg, setup, tick } from './helpers'

const TIMING: MockTiming = { firstTokenMs: 100, tokenMs: 10 }

/** Mock that records start times and peak concurrency. */
class ProbeLlm extends MockLlmClient {
  active = 0
  maxActive = 0
  starts: number[] = []
  override async *stream(req: LlmRequest) {
    this.starts.push(Date.now())
    this.active++
    this.maxActive = Math.max(this.maxActive, this.active)
    try {
      yield* super.stream(req)
    } finally {
      this.active--
    }
  }
}

const PRICE = 'That is too expensive for us'
const QUESTION = 'When can we get started on this?'
const NEXT_STEPS = 'Let us plan the next steps'
const CONTRACT = 'Send the contract over'
const PROPOSAL = 'We need a proposal'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
})
afterEach(() => vi.useRealTimers())

describe('cue emission', () => {
  it('warms the cached system prompt at creation', () => {
    const llm = new MockLlmClient(() => cueJson())
    setup(llm)
    expect(llm.warmed).toHaveLength(1)
    expect(llm.warmed[0]).toContain('Playbook digest')
  })

  it('emits a cue from a final prospect segment, with latency fields', async () => {
    const llm = new MockLlmClient(() => cueJson(), TIMING)
    const { engine, cues } = setup(llm)
    engine.ingest(seg('prospect', PRICE, { vadMs: 30, sttMs: 200 }))
    await tick(2000)
    expect(new Set(cues.map((x) => x.seq)).size).toBe(1)
    const c = cues[0]!
    expect(cues.at(-1)).toMatchObject({ seq: 1, type: 'objection', title: 'Offer the pilot', priority: 86, source: { doc: 'pricing.md', chunk: 'pricing-1' } })
    expect(c.trigger.text).toBe(PRICE)
    expect(c.latency).toMatchObject({ vad: 30, stt: 200, llmFirstToken: 100 })
    expect(c.latency.trigger).toBeGreaterThanOrEqual(0)
    expect(c.latency.trigger).toBeLessThan(5)
    expect(c.latency.total).toBeGreaterThan(100)
    expect(cues.at(-1)!.source?.excerpt).toMatch(/pilot/)
  })

  it('emits as soon as say completes, then fills title and why under the same seq', async () => {
    const llm = new MockLlmClient(() => cueJson({ meddpicc: ['champion'] }), TIMING)
    const { engine, cues } = setup(llm)
    const stamps: number[] = []
    engine.onCue(() => stamps.push(Date.now()))
    const t0 = Date.now()
    engine.ingest(seg('prospect', PRICE))
    await tick(5000)
    expect(new Set(cues.map((c) => c.seq)).size).toBe(1)
    expect(cues[0]).toMatchObject({ title: 'Suggested reply', why: 'Detected objection cue' })
    expect(cues.at(-1)).toMatchObject({ title: 'Offer the pilot', why: 'Proof beats discounting.' })
    expect(stamps[0]! - t0).toBeLessThan(stamps.at(-1)! - t0 - 100)
  })

  it('drops invalid JSON and empty fields', async () => {
    const bad = ['not json at all', cueJson({ say: '' })]
    for (const body of bad) {
      const llm = new MockLlmClient(() => body, TIMING)
      const { engine, cues, thinking } = setup(llm)
      engine.ingest(seg('prospect', PRICE))
      await tick(3000)
      expect(cues).toEqual([])
      expect(thinking).toEqual([true, false])
    }
  })

  it('tolerates an unknown type by falling back to the trigger type', async () => {
    const llm = new MockLlmClient(() => cueJson({ type: 'weird' }), TIMING)
    const { engine, cues } = setup(llm)
    engine.ingest(seg('prospect', PRICE))
    await tick(2000)
    expect(cues[0]!.type).toBe('objection')
  })

  it('resolves sources: known id, unknown id falls back to retrieval, empty id stays empty', async () => {
    const run = async (chunk: string) => {
      const llm = new MockLlmClient(() => cueJson({ chunk }), TIMING)
      const { engine, cues } = setup(llm)
      engine.ingest(seg('prospect', 'We looked at Acme and the pilot option'))
      await tick(2000)
      return cues.at(-1)!.source
    }
    expect((await run('bc-1'))?.chunk).toBe('bc-1')
    expect((await run('nope'))?.chunk).toMatch(/pricing-1|bc-1/)
    expect(await run('')).toBeUndefined()
  })

  it('builds a cached system prompt and a user prompt with transcript, trigger, and chunk ids', async () => {
    const llm = new MockLlmClient(() => cueJson(), TIMING)
    const { engine } = setup(llm)
    engine.ingest(seg('rep', 'Tell me about your pilot plans'))
    await tick(5000)
    engine.ingest(seg('prospect', PRICE))
    await tick(5000)
    const req = llm.calls.at(-1)!
    expect(req.cacheSystem).toBe(true)
    expect(req.system).toContain('MEDDPICC')
    expect(req.system).toContain('[pricing-1]')
    const user = req.messages[0]!.content
    expect(user).toContain('Rep: Tell me about your pilot plans')
    expect(user).toContain(`Trigger (objection): "${PRICE}"`)
    expect(user).toMatch(/\[pricing-1\] \(pricing\.md\)/)
  })

  it('ignores empty text and nothing triggers on neutral speech', async () => {
    const llm = new MockLlmClient(() => cueJson(), TIMING)
    const { engine, cues } = setup(llm)
    engine.ingest(seg('prospect', '   '))
    engine.ingest(seg('prospect', 'We run two depots with fourteen dispatchers'))
    await tick(5000)
    expect(llm.calls).toHaveLength(0)
    expect(cues).toEqual([])
  })
})

describe('thinking, errors, dispose', () => {
  it('toggles thinking true while a request is in flight and false after', async () => {
    const llm = new MockLlmClient(() => cueJson(), TIMING)
    const { engine, thinking } = setup(llm)
    engine.ingest(seg('prospect', PRICE))
    await tick(10)
    expect(thinking).toEqual([true])
    await tick(2000)
    expect(thinking).toEqual([true, false])
  })

  it('reports LLM errors through onError and recovers', async () => {
    const llm = new MockLlmClient(() => '', TIMING)
    vi.spyOn(llm, 'stream').mockImplementation(() => {
      throw new AuthError('bad key', 401)
    })
    const { engine, errors, thinking, cues } = setup(llm)
    engine.ingest(seg('prospect', PRICE))
    await tick(1000)
    expect(errors[0]).toBeInstanceOf(AuthError)
    expect(cues).toEqual([])
    expect(thinking).toEqual([true, false])
  })

  it('dispose aborts the in-flight call and stops all further work', async () => {
    const llm = new MockLlmClient(() => cueJson(), { firstTokenMs: 1000 })
    const { engine, cues } = setup(llm)
    engine.ingest(seg('prospect', PRICE))
    await tick(50)
    engine.dispose()
    expect(llm.calls[0]!.signal!.aborted).toBe(true)
    engine.ingest(seg('prospect', QUESTION))
    await tick(10_000)
    expect(llm.calls).toHaveLength(1)
    expect(cues).toEqual([])
  })

  it('a stalled stream times out, reports TimeoutError, and frees the engine', async () => {
    const fast = new MockLlmClient(() => cueJson(), TIMING)
    const stalled = new MockLlmClient(() => cueJson(), { firstTokenMs: 60_000 })
    let stall = true
    const mixed = new MockLlmClient(() => cueJson(), TIMING)
    mixed.stream = (req) => (stall ? stalled : fast).stream(req)
    const { engine, cues, thinking, errors } = setup(mixed)
    engine.ingest(seg('prospect', PRICE))
    await tick(4500)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toBeInstanceOf(TimeoutError)
    expect(thinking).toEqual([true, false])
    expect(cues).toEqual([])

    stall = false
    await tick(5000)
    engine.ingest(seg('prospect', QUESTION))
    await tick(3000)
    expect(cues.length).toBeGreaterThan(0)
  })

  it('does not time out a stream that keeps producing tokens', async () => {
    const llm = new MockLlmClient(() => cueJson(), { firstTokenMs: 3000, tokenMs: 10 })
    const { engine, cues, errors } = setup(llm)
    engine.ingest(seg('prospect', PRICE))
    await tick(5000)
    expect(errors).toEqual([])
    expect(cues.length).toBeGreaterThan(0)
  })

  it('truncates an over-long title and say instead of dropping the cue', async () => {
    const title = 'one two three four five six seven eight nine ten'
    const say = Array.from({ length: 40 }, (_, i) => `w${i}`).join(' ')
    const llm = new MockLlmClient(() => cueJson({ title, say }), TIMING)
    const { engine, cues, errors } = setup(llm)
    engine.ingest(seg('prospect', PRICE))
    await tick(2000)
    expect(errors).toEqual([])
    expect(cues.at(-1)!.title).toBe('one two three four five six seven eight')
    expect(cues[0]!.say.split(' ')).toHaveLength(32)
  })

  it('reports an unusable draft instead of dropping it silently', async () => {
    const llm = new MockLlmClient(() => cueJson({ say: '   ' }), TIMING)
    const { engine, cues, errors } = setup(llm)
    engine.ingest(seg('prospect', PRICE))
    await tick(2000)
    expect(cues).toEqual([])
    expect(errors).toHaveLength(1)
  })

  it('omits source when nothing in the playbook applies', async () => {
    const llm = new MockLlmClient(() => cueJson({ chunk: '' }), TIMING)
    const { engine, cues } = setup(llm, { playbook: [] })
    engine.ingest(seg('prospect', PRICE))
    await tick(2000)
    expect(cues[0]).toBeDefined()
    expect('source' in cues[0]!).toBe(false)
  })

  it('unsubscribe stops delivery', async () => {
    const llm = new MockLlmClient(() => cueJson(), TIMING)
    const { engine } = setup(llm)
    const got: unknown[] = []
    const off = engine.onCue((c) => got.push(c))
    off()
    engine.ingest(seg('prospect', PRICE))
    await tick(2000)
    expect(got).toEqual([])
  })
})

describe('debounce and rate cap', () => {
  it('holds a same-priority trigger until 4 s after the last cue', async () => {
    const llm = new ProbeLlm(() => cueJson(), TIMING)
    const { engine, cues } = setup(llm)
    engine.ingest(seg('prospect', NEXT_STEPS))
    await tick(1000)
    engine.ingest(seg('prospect', CONTRACT))
    await tick(1000)
    expect(llm.calls).toHaveLength(1)
    await tick(5000)
    const firsts = cues.filter((c, i) => i === 0 || c.seq !== cues[i - 1]!.seq)
    expect(firsts.map((c) => c.seq)).toEqual([1, 2])
    expect(firsts[1]!.createdAt - firsts[0]!.createdAt).toBeGreaterThanOrEqual(4000)
  })

  it('lets a higher-priority trigger through early, but never faster than one request per 2.5 s', async () => {
    const llm = new ProbeLlm(() => cueJson(), TIMING)
    const { engine, cues } = setup(llm)
    engine.ingest(seg('prospect', PROPOSAL))
    await tick(1000)
    engine.ingest(seg('prospect', NEXT_STEPS))
    await tick(5000)
    expect(llm.starts).toHaveLength(2)
    expect(llm.starts[1]! - llm.starts[0]!).toBeGreaterThanOrEqual(2500)
    const second = cues.find((c) => c.seq === 2)!
    expect(second.createdAt - cues[0]!.createdAt).toBeLessThan(4000)
  })

  it('starts a clear objection or question at once when idle, skipping the debounce and request gap', async () => {
    const llm = new ProbeLlm(() => cueJson(), TIMING)
    const { engine } = setup(llm)
    engine.ingest(seg('prospect', NEXT_STEPS))
    await tick(1000)
    engine.ingest(seg('prospect', PRICE))
    await tick(5)
    expect(llm.starts).toHaveLength(2)
    expect(llm.starts[1]! - llm.starts[0]!).toBeLessThan(2500)
  })

  it('drops a pending trigger that waited past its max age', async () => {
    const llm = new ProbeLlm(() => cueJson(), TIMING)
    const { engine } = setup(llm, { config: { debounceMs: 60_000, pendingMaxAgeMs: 5000 } })
    engine.ingest(seg('prospect', NEXT_STEPS))
    await tick(1000)
    engine.ingest(seg('prospect', CONTRACT))
    await tick(30_000)
    expect(llm.calls).toHaveLength(1)
  })
})

describe('supersede and stale drop', () => {
  it('aborts a lower-priority request when a higher-priority trigger arrives and never overlaps calls', async () => {
    const llm = new ProbeLlm((req) => cueJson({ title: req.messages[0]!.content.includes('too expensive') ? 'Offer the pilot' : 'Pin down timeline' }), { firstTokenMs: 2000, tokenMs: 10 })
    const { engine, cues, thinking } = setup(llm)
    engine.ingest(seg('prospect', QUESTION))
    await tick(500)
    engine.ingest(seg('prospect', PRICE))
    await tick(10_000)
    expect(llm.calls).toHaveLength(2)
    expect(llm.calls[0]!.signal!.aborted).toBe(true)
    expect(llm.maxActive).toBe(1)
    expect(new Set(cues.map((c) => c.seq)).size).toBe(1)
    expect(cues.at(-1)!.title).toBe('Offer the pilot')
    expect(thinking).toEqual([true, false])
  })

  it('does not supersede for an equal or lower priority trigger', async () => {
    const llm = new ProbeLlm(() => cueJson(), { firstTokenMs: 1000, tokenMs: 10 })
    const { engine } = setup(llm)
    engine.ingest(seg('prospect', PRICE))
    await tick(200)
    engine.ingest(seg('prospect', QUESTION))
    await tick(200)
    expect(llm.calls[0]!.signal!.aborted).toBe(false)
  })

  it('drops a pending trigger from an older segment once a newer segment has emitted', async () => {
    const llm = new ProbeLlm(() => cueJson(), { firstTokenMs: 2000, tokenMs: 10 })
    const { engine, cues } = setup(llm)
    engine.ingest(seg('prospect', 'We rely on SSO tooling'))
    await tick(100)
    engine.ingest(seg('prospect', 'We also need an API'))
    engine.ingest(seg('prospect', PRICE))
    await tick(20_000)
    expect(llm.calls).toHaveLength(2)
    expect(cues.every((c) => c.trigger.text === PRICE)).toBe(true)
  })

  it('does not emit a cue for a superseded run even if its stream was already underway', async () => {
    const llm = new ProbeLlm(() => cueJson({ title: 'First cue title' }), { firstTokenMs: 10, tokenMs: 100 })
    const { engine, cues } = setup(llm)
    engine.ingest(seg('prospect', QUESTION))
    await tick(300)
    expect(cues).toEqual([])
    engine.ingest(seg('prospect', PRICE))
    await tick(20_000)
    expect(cues.every((c) => c.trigger.text === PRICE)).toBe(true)
  })
})

describe('partial segments', () => {
  const partial = (id: string, text: string) => seg('prospect', text, { id, isFinal: false })

  it('starts early once a weak partial has been stable for 1.2 s, and the final does not repeat it', async () => {
    const llm = new MockLlmClient(() => cueJson(), TIMING)
    const { engine } = setup(llm)
    engine.ingest(partial('p1', NEXT_STEPS))
    await tick(1100)
    expect(llm.calls).toHaveLength(0)
    await tick(200)
    expect(llm.calls).toHaveLength(1)
    engine.ingest(seg('prospect', `${NEXT_STEPS} please`, { id: 'p1' }))
    await tick(10_000)
    expect(llm.calls).toHaveLength(1)
  })

  it('starts a clear objection after 0.6 s of stability, and the final does not repeat it', async () => {
    const llm = new MockLlmClient(() => cueJson(), TIMING)
    const { engine } = setup(llm)
    engine.ingest(partial('p1', 'That is too expensive'))
    await tick(550)
    expect(llm.calls).toHaveLength(0)
    await tick(100)
    expect(llm.calls).toHaveLength(1)
    engine.ingest(seg('prospect', 'That is too expensive for us', { id: 'p1' }))
    await tick(10_000)
    expect(llm.calls).toHaveLength(1)
  })

  it('does not restart the fast clock while the partial keeps growing around the same trigger', async () => {
    const llm = new MockLlmClient(() => cueJson(), TIMING)
    const { engine } = setup(llm)
    engine.ingest(partial('p1', 'That is too expensive'))
    await tick(400)
    engine.ingest(partial('p1', 'That is too expensive and honestly we'))
    await tick(250)
    expect(llm.calls).toHaveLength(1)
    expect(llm.calls[0]!.messages[0]!.content).toContain('and honestly we')
  })

  it('restarts the stability clock when the partial text changes', async () => {
    const llm = new MockLlmClient(() => cueJson(), TIMING)
    const { engine } = setup(llm)
    engine.ingest(partial('p1', 'Let us plan'))
    await tick(1000)
    engine.ingest(partial('p1', NEXT_STEPS))
    await tick(1000)
    expect(llm.calls).toHaveLength(0)
    await tick(300)
    expect(llm.calls).toHaveLength(1)
  })

  it('a repeated identical partial does not postpone the timer', async () => {
    const llm = new MockLlmClient(() => cueJson(), TIMING)
    const { engine } = setup(llm)
    engine.ingest(partial('p1', 'That is too expensive'))
    await tick(400)
    engine.ingest(partial('p1', 'That is too expensive'))
    await tick(250)
    expect(llm.calls).toHaveLength(1)
  })

  it('a final that arrives first cancels the partial timer', async () => {
    const llm = new MockLlmClient(() => cueJson(), TIMING)
    const { engine } = setup(llm)
    engine.ingest(partial('p1', 'That is too expensive'))
    engine.ingest(seg('prospect', 'That is too expensive for us', { id: 'p1' }))
    await tick(5000)
    expect(llm.calls).toHaveLength(1)
  })

  it('includes the partial text in the prompt even though it is not in the final window', async () => {
    const llm = new MockLlmClient(() => cueJson(), TIMING)
    const { engine } = setup(llm)
    engine.ingest(partial('p1', 'That is too expensive'))
    await tick(700)
    expect(llm.calls[0]!.messages[0]!.content).toContain('Prospect: That is too expensive')
  })

  it('keeps the in-flight cue when the final still carries the trigger, and reports the final text', async () => {
    const llm = new MockLlmClient(() => cueJson(), { firstTokenMs: 1000, tokenMs: 10 })
    const { engine, cues } = setup(llm)
    engine.ingest(partial('p1', 'That is too expensive'))
    await tick(800)
    engine.ingest(seg('prospect', 'That is too expensive for us', { id: 'p1' }))
    await tick(5000)
    expect(llm.calls).toHaveLength(1)
    expect(llm.calls[0]!.signal!.aborted).toBe(false)
    expect(cues[0]!.trigger.text).toBe('That is too expensive for us')
  })

  it('aborts the speculative cue when the final no longer carries the trigger', async () => {
    const llm = new MockLlmClient(() => cueJson(), { firstTokenMs: 1000, tokenMs: 10 })
    const { engine, cues, thinking } = setup(llm)
    engine.ingest(partial('p1', 'That is too expensive'))
    await tick(800)
    engine.ingest(seg('prospect', 'That is too exciting', { id: 'p1' }))
    await tick(5000)
    expect(llm.calls[0]!.signal!.aborted).toBe(true)
    expect(cues).toEqual([])
    expect(thinking).toEqual([true, false])
  })
})

describe('coverage and status', () => {
  it('fills MEDDPICC from keywords, and from LLM tags with the trigger as evidence', async () => {
    const llm = new MockLlmClient(() => cueJson({ meddpicc: ['champion', 'bogus'] }), TIMING)
    const { engine } = setup(llm)
    engine.ingest(seg('prospect', 'We lose about 3 hours per dispatcher every day on manual spreadsheets'))
    await tick(100)
    let m = engine.meddpicc()
    expect(m.identify_pain!.covered).toBe(true)
    expect(m.metrics!.covered).toBe(true)
    expect(m.economic_buyer!.covered).toBe(false)
    expect(m.champion!.covered).toBe(false)

    engine.ingest(seg('prospect', PRICE))
    await tick(3000)
    m = engine.meddpicc()
    expect(m.champion).toMatchObject({ covered: true, evidence: PRICE })
    expect('bogus' in m).toBe(false)
    expect(Object.keys(m)).toHaveLength(8)
  })

  it('does not count rep speech as coverage', () => {
    const { engine } = setup(new MockLlmClient(() => cueJson(), TIMING))
    engine.ingest(seg('rep', 'Who is the economic buyer and what is the budget owner like?'))
    expect(engine.meddpicc().economic_buyer!.covered).toBe(false)
  })

  it('uses BANT items for the BANT methodology', () => {
    const { engine } = setup(new MockLlmClient(() => cueJson(), TIMING), { methodology: 'bant' })
    expect(Object.keys(engine.meddpicc())).toEqual(['budget', 'authority', 'need', 'timeline'])
  })

  it('suggests a discovery question once the call is long enough and quiet', async () => {
    const llm = new MockLlmClient(() => cueJson({ type: 'process', title: 'Ask who signs off', say: 'Who else would weigh in on this?' }), TIMING)
    const { engine, cues } = setup(llm, { config: { processAfter: 3, processQuietMs: 0 } })
    for (const t of ['Hello there', 'Thanks for joining', 'Glad to be here']) engine.ingest(seg('rep', t))
    await tick(2000)
    expect(cues[0]!.type).toBe('process')
    expect(llm.calls[0]!.messages[0]!.content).toContain('Gap: metrics')
  })

  it('stays quiet on a process cue right after another cue', async () => {
    const llm = new MockLlmClient(() => cueJson(), TIMING)
    const { engine } = setup(llm, { config: { processAfter: 2, debounceMs: 0, minRequestGapMs: 0 } })
    engine.ingest(seg('prospect', PRICE))
    await tick(1000)
    engine.ingest(seg('rep', 'Understood, let me explain'))
    await tick(1000)
    expect(llm.calls).toHaveLength(1)
  })

  it('raises the threshold for a cue type the rep keeps skipping', async () => {
    const llm = new MockLlmClient(() => cueJson(), TIMING)
    const { engine, cues } = setup(llm)
    engine.ingest(seg('prospect', 'The price matters to us'))
    await tick(5000)
    engine.ingest(seg('prospect', 'Pricing is a topic for us'))
    await tick(5000)
    const seqs = [...new Set(cues.map((c) => c.seq))]
    expect(seqs).toEqual([1, 2])
    for (const s of seqs) engine.setStatus(s, 'skipped')
    engine.setStatus(999, 'used')
    engine.ingest(seg('prospect', 'The cost matters to us'))
    await tick(5000)
    expect(llm.calls).toHaveLength(2)
    engine.ingest(seg('prospect', PRICE))
    await tick(5000)
    expect(llm.calls).toHaveLength(3)
  })
})
