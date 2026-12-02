import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCallSession, type CallSessionOptions } from './session'
import { computeCallStats, percentile } from './stats'
import { FakeCueEngine, FakePractice, FakeSource, FakeStt, memoryStore } from './__tests__/fakes'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
})
afterEach(() => vi.useRealTimers())

function setup(over: Partial<CallSessionOptions> = {}) {
  const stt = new FakeStt()
  const engine = new FakeCueEngine()
  const origin = performance.now()
  const session = createCallSession({ mode: 'live', store: memoryStore(), stt, cueEngine: engine, sources: [new FakeSource('rep'), new FakeSource('prospect')], ...over })
  return { stt, engine, session, origin }
}

const coach = () => Object.assign(new FakePractice(), { bot: { id: 'cue-coach', role: 'coach' as const } })
const buyer = () => Object.assign(new FakePractice(), { bot: { id: 'tough', role: 'buyer' as const } })

describe('meddpicc tracking', () => {
  it('covers an item from a prospect line with its quote, line id and call-clock time', async () => {
    const { session, stt, origin } = setup()
    await session.start()
    stt.streams.prospect!.final('Honestly the manual spreadsheets are the headache for us.', origin + 2000, origin + 4000)
    expect(session.getState().meddpicc.identify_pain).toEqual({
      covered: true,
      evidence: 'Honestly the manual spreadsheets are the headache for us.',
      segmentId: 'prospect-0',
      t: 2000,
    })
    expect(session.getState().meddpicc.metrics).toBeUndefined()
  })

  it('does not count what the rep says, and ignores partials', async () => {
    const { session, stt } = setup()
    await session.start()
    stt.streams.prospect!.partials.emit('the budget owner is')
    stt.streams.rep!.final('Who is the budget owner on this?', 0, 1000)
    expect(session.getState().meddpicc).toEqual({})
  })

  it('tracks buyer practice from the buyer bot lines', async () => {
    const practice = buyer()
    const { session } = setup({ mode: 'practice', practice, sources: [new FakeSource('rep')] })
    await session.start()
    practice.utterances.emit({ id: 'prospect-0', text: 'Our CFO signs off on anything over 50k.', isFinal: true })
    expect(session.getState()).toMatchObject({ callType: 'buyer', meddpicc: { economic_buyer: { covered: true, segmentId: 'prospect-0' } } })
  })

  it('merges the engine tags with a call-clock time and lets the first heuristic hit stand', async () => {
    const { session, stt, engine, origin } = setup()
    await session.start()
    stt.streams.prospect!.final('We are already using Acme today.', origin + 1000, origin + 2000)
    engine.coverage = {
      champion: { covered: true, evidence: 'Dana will push it', segmentId: 'prospect-0' },
      competition: { covered: true, evidence: 'engine copy', segmentId: 'prospect-0' },
    }
    engine.thinkEm.emit(false)
    const { meddpicc } = session.getState()
    expect(meddpicc.champion).toEqual({ covered: true, evidence: 'Dana will push it', segmentId: 'prospect-0', t: 1000 })
    expect(meddpicc.competition?.evidence).toBe('We are already using Acme today.')
  })

  it('records the tracked coverage on the saved call', async () => {
    const { session, stt } = setup()
    await session.start()
    stt.streams.prospect!.final('The security review and legal paperwork take weeks.', 0, 1000)
    expect((await session.end()).meddpicc.paper_process?.covered).toBe(true)
  })

  it('tracks the chosen methodology: BANT items, not MEDDPICC', async () => {
    const { session, stt } = setup({ methodology: 'bant' })
    await session.start()
    stt.streams.prospect!.final('We need a decision maker to sign off by Q3.', 0, 1000)
    const { meddpicc, methodology } = session.getState()
    expect(methodology).toBe('bant')
    expect(meddpicc.authority?.covered).toBe(true)
    expect(meddpicc.champion).toBeUndefined()
  })

  it('defaults to MEDDPICC', () => {
    expect(setup().session.getState().methodology).toBe('meddpicc')
  })

  it('stays empty on a coach call even when the coach talks about problems', async () => {
    const practice = coach()
    const { session } = setup({ mode: 'practice', practice, sources: [new FakeSource('rep')] })
    await session.start()
    practice.utterances.emit({ id: 'prospect-0', text: 'The problem is you skip the budget owner.', isFinal: true })
    expect(session.getState()).toMatchObject({ callType: 'coach', meddpicc: {} })
  })
})

describe('call type', () => {
  it('is live, buyer or coach', () => {
    expect(setup().session.getState().callType).toBe('live')
    expect(setup({ mode: 'practice', practice: buyer(), sources: [] }).session.getState().callType).toBe('buyer')
    expect(setup({ mode: 'practice', practice: coach(), sources: [] }).session.getState().callType).toBe('coach')
    expect(setup({ mode: 'practice', practice: new FakePractice(), sources: [] }).session.getState().callType).toBe('buyer')
  })
})

describe('lesson', () => {
  it('is null until the coach sends a valid memo', async () => {
    const { session } = setup({ mode: 'practice', practice: coach(), sources: [] })
    await session.start()
    expect(session.getState().lesson).toBeNull()
  })

  it('follows the memo each turn and collects the concepts taught', async () => {
    const practice = coach()
    const { session } = setup({ mode: 'practice', practice, sources: [] })
    await session.start()
    practice.lessons.emit({ concept: 'Open questions', drills: 0, scores: [] })
    expect(session.getState().lesson).toEqual({ concept: 'Open questions', drills: 0, scores: [], skills: ['Open questions'] })
    practice.lessons.emit({ concept: 'Open questions', drills: 1, scores: [4], feedback: 'Good, but ask one question at a time.' })
    practice.lessons.emit({ concept: 'Next steps', drills: 2, scores: [4, 2] })
    expect(session.getState().lesson).toEqual({ concept: 'Next steps', drills: 2, scores: [4, 2], skills: ['Open questions', 'Next steps'] })
  })
})

describe('talk metrics', () => {
  it('starts at zero', () => {
    expect(setup().session.getState().talk).toEqual({ repMs: 0, prospectMs: 0, longestRepTurnMs: 0, wordsPerMinute: 0, questions: 0 })
  })

  it('measures speaking time, the longest rep turn, pace and questions', async () => {
    const { session, stt, origin } = setup()
    await session.start()
    const rep = stt.streams.rep!
    rep.final('one two three four five six seven eight nine ten?', origin, origin + 6000)
    rep.final('eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty. Why now?', origin + 6000, origin + 12_000)
    stt.streams.prospect!.final('Fine.', origin + 12_000, origin + 14_000)
    rep.final('Okay.', origin + 14_000, origin + 15_000)
    const { talk, talkRatio } = session.getState()
    expect(talk).toMatchObject({ repMs: 13_000, prospectMs: 2000, longestRepTurnMs: 12_000, questions: 2 })
    expect(talk.wordsPerMinute).toBeCloseTo(23 / (13 / 60), 5)
    expect(talkRatio).toBeCloseTo(13 / 15)
  })

  it('leaves typed turns out of the pace', async () => {
    const { session, stt, origin } = setup()
    await session.start()
    stt.streams.rep!.final('a b c d e f g h i j', origin, origin + 6000)
    session.sendText('a long typed message with many words in it')
    expect(session.getState().talk.wordsPerMinute).toBeCloseTo(10 / (6 / 60), 5)
  })

  it('reports no pace for under five seconds of speech', () => {
    const seg = (tEnd: number) => ({ id: 'a', speaker: 'rep' as const, text: 'one two three', isFinal: true, tStart: 0, tEnd, seq: 0 })
    expect(computeCallStats({ segments: [seg(4000)], cues: [], cueStatus: {} }).repWordsPerMinute).toBe(0)
    expect(computeCallStats({ segments: [seg(6000)], cues: [], cueStatus: {} }).repWordsPerMinute).toBeCloseTo(30)
  })
})

describe('latency series', () => {
  it('collects stt final latency from each final with the percentiles', async () => {
    const { session, stt } = setup()
    await session.start()
    for (let i = 0; i < 10; i++) stt.streams.rep!.finals.emit({ text: `line ${i}`, tStart: 0, tEnd: 1, vadMs: 1, sttMs: (i + 1) * 10 })
    const { sttLatency } = session.getState()
    expect(sttLatency.samples).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90, 100])
    expect(sttLatency.p50).toBe(percentile(sttLatency.samples, 0.5))
    expect(sttLatency.p95).toBe(100)
  })

  it('keeps only the newest samples of reply latency', async () => {
    const practice = coach()
    const { session } = setup({ mode: 'practice', practice, sources: [] })
    await session.start()
    for (let i = 1; i <= 120; i++) practice.latencies.emit(i)
    const { replyLatency } = session.getState()
    expect(replyLatency.samples).toHaveLength(100)
    expect(replyLatency.samples[0]).toBe(21)
    expect(replyLatency.p50).toBe(70)
  })
})
