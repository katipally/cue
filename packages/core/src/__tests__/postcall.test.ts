import { describe, expect, it, vi } from 'vitest'
import { TimeoutError } from '../llm/errors'
import type { Cue, TranscriptSegment } from '@cue/shared'
import { DebriefParseError, generateDebrief } from '../postcall/debrief'
import { callSegments } from '../fixtures'
import { MockLlmClient } from '../llm/mock'

const s = (speaker: 'rep' | 'prospect', tStart: number, tEnd: number, text = 'hello there'): TranscriptSegment => ({ id: `${tStart}`, seq: tStart, speaker, text, isFinal: true, tStart, tEnd })
const GOOD = {
  summary: {
    overview: 'Dana runs dispatch for 220 trucks and wants a pilot.',
    keyPoints: ['Pain is manual re-planning', 'Flexport demoed last month', 'Price pushback at nineteen per truck'],
    nextSteps: [{ owner: 'rep', text: 'Send proposal with pilot scope' }, { owner: 'prospect', text: 'Check Flexport quote details' }],
  },
  followUp: { subject: 'Pilot scope for Acme', body: 'Hi Dana,\nHere is the proposal.\n' },
  crm: [{ field: 'Stage', before: null, after: 'Discovery' }, { field: 'Competitor', after: 'Flexport' }],
  meddpicc: [{ key: 'identify_pain', covered: true, evidence: 'rebuilding routes in spreadsheets' }, { key: 'economic_buyer', covered: false, evidence: 'ignored' }],
}
const flexportCue: Cue = {
  seq: 1, type: 'competitor', title: 'Probe the Flexport demo', say: 'What did Flexport show for same-day re-planning?', why: 'Let the prospect surface the gap.',
  trigger: { segmentId: 's6', text: 'Flexport demoed their platform last month and it looked polished.' }, priority: 1, createdAt: 0, latency: { trigger: 20, llmFirstToken: 300, total: 500 },
}
const call = { segments: callSegments, cues: [flexportCue, { ...flexportCue, seq: 2, type: 'objection' as const, title: 'Offer the pilot, not a discount' }], cueStatus: { 1: 'used', 2: 'skipped' } as const }

describe('generateDebrief', () => {
  it('parses fenced JSON, normalizes nulls, and fills every methodology item', async () => {
    const llm = new MockLlmClient(() => '```json\n' + JSON.stringify(GOOD) + '\n```')
    const d = await generateDebrief(llm, call, 'meddpicc')
    expect(d.summary.keyPoints).toHaveLength(3)
    expect(d.summary.nextSteps[1]).toEqual({ owner: 'prospect', text: 'Check Flexport quote details' })
    expect(d.crm!.fields[0]).toEqual({ field: 'Stage', before: null, after: 'Discovery' })
    expect(d.crm!.fields[1]).toEqual({ field: 'Competitor', before: null, after: 'Flexport' })
    expect(Object.keys(d.meddpicc)).toHaveLength(8)
    expect(d.meddpicc.identify_pain).toEqual({ covered: true, evidence: 'rebuilding routes in spreadsheets' })
    expect(d.meddpicc.economic_buyer).toEqual({ covered: false })
    expect(d.meddpicc.champion).toEqual({ covered: false })
    expect(llm.calls).toHaveLength(1)
  })

  it('puts the transcript and cue statuses in the prompt', async () => {
    const llm = new MockLlmClient(() => JSON.stringify(GOOD))
    await generateDebrief(llm, call, 'meddpicc')
    const user = llm.calls[0]!.messages[0]!.content
    expect(user).toContain('Prospect: Great. Send me a proposal')
    expect(user).toContain('[used] competitor: Probe the Flexport demo')
    expect(llm.calls[0]!.system).toContain('"Stage"')
  })

  it('retries once on a parse failure, showing the model its bad output and the error', async () => {
    let n = 0
    const llm = new MockLlmClient(() => (n++ === 0 ? 'Sure! here is your debrief' : JSON.stringify(GOOD)))
    const d = await generateDebrief(llm, call, 'meddpicc')
    expect(d.followUp!.subject).toBe('Pilot scope for Acme')
    expect(llm.calls).toHaveLength(2)
    const retry = llm.calls[1]!.messages
    expect(retry.map((m) => m.role)).toEqual(['user', 'assistant', 'user'])
    expect(retry[1]!.content).toBe('Sure! here is your debrief')
    expect(retry[2]!.content).toContain('invalid')
  })

  it('retries on a schema violation too', async () => {
    let n = 0
    const llm = new MockLlmClient(() => JSON.stringify(n++ === 0 ? { ...GOOD, summary: { ...GOOD.summary, keyPoints: ['only one'] } } : GOOD))
    await generateDebrief(llm, call, 'meddpicc')
    expect(llm.calls).toHaveLength(2)
  })

  it('throws DebriefParseError after the single retry fails', async () => {
    const llm = new MockLlmClient(() => '{"summary": []}')
    const err = await generateDebrief(llm, call, 'meddpicc').catch((e) => e)
    expect(err).toBeInstanceOf(DebriefParseError)
    expect(err.raw).toBe('{"summary": []}')
    expect(llm.calls).toHaveLength(2)
  })

  it('truncates an enormous transcript from the front', async () => {
    const big = { ...call, segments: Array.from({ length: 5000 }, (_, i) => s(i % 2 ? 'rep' : 'prospect', i, i + 1, `line ${i} with some filler words`)) }
    const llm = new MockLlmClient(() => JSON.stringify(GOOD))
    await generateDebrief(llm, big, 'meddpicc')
    const user = llm.calls[0]!.messages[0]!.content
    expect(user).toContain('[earlier transcript truncated]')
    expect(user).toContain('line 4999')
    expect(user.length).toBeLessThan(45_000)
  })

  it('uses BANT keys for the BANT methodology', async () => {
    const llm = new MockLlmClient(() => JSON.stringify({ ...GOOD, meddpicc: [{ key: 'budget', covered: true, evidence: 'budget is tight' }] }))
    const d = await generateDebrief(llm, call, 'bant')
    expect(Object.keys(d.meddpicc)).toEqual(['budget', 'authority', 'need', 'timeline'])
  })

  it('passes the signal through and aborts with the caller', async () => {
    const llm = new MockLlmClient(() => JSON.stringify(GOOD), { firstTokenMs: 60_000 })
    const ctrl = new AbortController()
    const run = generateDebrief(llm, call, 'meddpicc', ctrl.signal).catch((e) => e)
    ctrl.abort(new Error('cancelled'))
    expect(await run).toMatchObject({ message: 'cancelled' })
    expect(llm.calls[0]!.signal!.aborted).toBe(true)
  })

  it('times out with TimeoutError', async () => {
    const real = AbortSignal.timeout.bind(AbortSignal)
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => real(20))
    const llm = new MockLlmClient(() => JSON.stringify(GOOD), { firstTokenMs: 60_000 })
    expect(await generateDebrief(llm, call, 'meddpicc').catch((e) => e)).toBeInstanceOf(TimeoutError)
    vi.restoreAllMocks()
  })

  describe('coach calls', () => {
    const LEARNING = {
      skills: ['Discovery questions'],
      drills: [{ skill: 'Implication question', score: 4, reason: 'Linked the pain to a cost.' }, { skill: 'Next step', score: 2, reason: 'No date proposed.' }],
      bestMoment: { quote: 'What does an outage cost you per hour?' },
      improvements: [{ point: 'Ask for a dated next step', example: 'Can we book Thursday to review the pilot?' }],
      nextLesson: 'Closing with a mutual action plan.',
    }
    const coachCall = { ...call, botRole: 'coach' as const }

    it('writes a learning report instead of a CRM debrief, in one model call', async () => {
      const llm = new MockLlmClient(() => JSON.stringify(LEARNING))
      const d = await generateDebrief(llm, coachCall, 'meddpicc')
      expect(d.learning).toEqual(LEARNING)
      expect(d.followUp).toBeUndefined()
      expect(d.crm).toBeUndefined()
      expect(d.summary.keyPoints).toEqual(['Implication question: 4/5, Linked the pain to a cost.', 'Next step: 2/5, No date proposed.'])
      expect(d.summary.nextSteps).toEqual([{ owner: 'rep', text: 'Ask for a dated next step' }])
      expect(llm.calls).toHaveLength(1)
      expect(llm.calls[0]!.system).toMatch(/learning reports/)
      expect(llm.calls[0]!.messages[0]!.content).toContain('Coach: ')
    })

    it('rejects a score outside 1 to 5 and repairs once', async () => {
      let n = 0
      const llm = new MockLlmClient(() => JSON.stringify(n++ ? LEARNING : { ...LEARNING, drills: [{ skill: 'x', score: 9, reason: 'y' }] }))
      const d = await generateDebrief(llm, coachCall, 'meddpicc')
      expect(d.learning).toEqual(LEARNING)
      expect(llm.calls).toHaveLength(2)
    })

    it('a session with no drills still produces a report', async () => {
      const llm = new MockLlmClient(() => JSON.stringify({ ...LEARNING, skills: [], drills: [], improvements: [] }))
      const d = await generateDebrief(llm, coachCall, 'meddpicc')
      expect(d.summary.overview).toMatch(/No drills/)
    })
  })
})
