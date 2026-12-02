import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCallSession, type CallSessionOptions } from './session'
import { computeCallStats, percentile } from './stats'
import { NoTabAudioError } from '../audio/display-source'
import { cue, FakeCueEngine, FakePractice, FakeSource, FakeStt, memoryStore } from './__tests__/fakes'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
})
afterEach(() => vi.useRealTimers())

function setup(over: Partial<CallSessionOptions> = {}) {
  const store = memoryStore()
  const stt = new FakeStt()
  const engine = new FakeCueEngine()
  const rep = new FakeSource('rep')
  const prospect = new FakeSource('prospect')
  const session = createCallSession({ mode: 'live', store, stt, cueEngine: engine, sources: [rep, prospect], ...over })
  return { store, stt, engine, rep, prospect, session }
}

describe('state machine', () => {
  it('goes idle -> preparing -> live -> ending -> ended and saves the record', async () => {
    const { session, store, stt, rep, prospect, engine } = setup({ title: 'Acme intro', account: 'Acme' })
    const seen: string[] = []
    session.subscribe(() => {
      const s = session.getState().status
      if (seen.at(-1) !== s) seen.push(s)
    })
    expect(session.getState().status).toBe('idle')

    const started = session.start()
    expect(session.getState().status).toBe('preparing')
    await started
    expect(session.getState()).toMatchObject({ status: 'live', loadProgress: 1 })
    expect(rep.started && prospect.started).toBe(true)

    await vi.advanceTimersByTimeAsync(1000)
    expect(session.getState().elapsedMs).toBeGreaterThan(960)

    stt.streams.rep!.final('Hello there.', 100, 900)
    const record = await session.end()

    expect(seen).toEqual(['preparing', 'live', 'ending', 'ended'])
    expect(store.saved).toEqual([record])
    expect(record).toMatchObject({ title: 'Acme intro', account: 'Acme', mode: 'live', startedAt: 1_000_000, endedAt: 1_001_000 })
    expect(record.segments).toHaveLength(1)
    expect(computeCallStats(record).talkRatioRep).toBe(1)
    expect(rep.stopped && prospect.stopped).toBe(true)
    expect(stt.streams.rep!.closed).toBe(true)
    expect(stt.disposed).toBe(false)
    expect(engine.disposed).toBe(true)
    expect(await session.end()).toBe(record)
    expect(store.saved).toHaveLength(1)
  })

  it('ignores start when not idle and pause/resume outside live', async () => {
    const { session } = setup()
    session.pause()
    expect(session.getState().paused).toBe(false)
    await session.start()
    await session.start()
    expect(session.getState().status).toBe('live')
  })

  it('leaves no timers or listeners behind after end', async () => {
    const { session, rep, stt } = setup()
    await session.start()
    expect(vi.getTimerCount()).toBe(1)
    await session.end()
    expect(vi.getTimerCount()).toBe(0)
    expect(rep.frames.size()).toBe(0)
    expect(stt.streams.rep!.partials.size()).toBe(0)
    expect(stt.streams.rep!.finals.size()).toBe(0)
  })

  it('dispose tears down; an empty live call is not saved', async () => {
    const { session, store, engine } = setup()
    await session.start()
    session.dispose()
    expect(vi.getTimerCount()).toBe(0)
    expect(engine.cueEm.size()).toBe(0)
    expect(store.saved).toHaveLength(0)
  })

  it('dispose checkpoints a live call that has content', async () => {
    const { session, store, stt } = setup()
    await session.start()
    stt.streams.rep!.final('We run forty trucks.', 100, 900)
    session.dispose()
    await vi.advanceTimersByTimeAsync(0)
    expect(store.saved).toHaveLength(1)
    expect(store.saved[0]!.segments).toHaveLength(1)
  })

  it('end during preparing stops everything, does not go live, and saves nothing', async () => {
    const { session, rep, store } = setup()
    const started = session.start()
    const ended = session.end()
    await started
    await ended
    expect(session.getState().status).toBe('ended')
    expect(rep.started).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    expect(store.saved).toEqual([])
  })

  it('end does not feed the closing segments to the cue engine or the prospect', async () => {
    const { session, stt, engine } = setup()
    await session.start()
    stt.streams.rep!.partials.emit('and one last thing')
    await session.end()
    expect(engine.ingested).toEqual([])
  })

  it('reports save failures but still returns the record', async () => {
    const { session, store } = setup()
    store.failSave = true
    await session.start()
    const record = await session.end()
    expect(record.id).toBeTruthy()
    expect(session.getState()).toMatchObject({ status: 'ended', error: 'save-failed' })
  })
})

describe('errors', () => {
  it('mic-denied when the rep source cannot start', async () => {
    const { session, rep, prospect } = setup()
    rep.startError = new DOMException('denied', 'NotAllowedError')
    await session.start()
    expect(session.getState()).toMatchObject({ status: 'error', error: 'mic-denied' })
    expect(rep.stopped && prospect.stopped).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('no-tab-audio when the prospect source cannot start', async () => {
    const { session, prospect } = setup()
    prospect.startError = new Error('no audio track')
    await session.start()
    expect(session.getState()).toMatchObject({ status: 'error', error: 'no-tab-audio' })
  })

  it('stt-load-failed', async () => {
    const { session, stt, rep } = setup()
    stt.loadError = new Error('offline')
    await session.start()
    expect(session.getState()).toMatchObject({ status: 'error', error: 'stt-load-failed' })
    expect(rep.started).toBe(false)
  })

  it('llm-auth from verifyLlm', async () => {
    const { session } = setup({ verifyLlm: () => Promise.reject(new Error('401')) })
    await session.start()
    expect(session.getState()).toMatchObject({ status: 'error', error: 'llm-auth' })
  })

  it('llm-auth when the practice prospect hits an auth error, and the call can still be saved', async () => {
    const practice = new FakePractice()
    const { session, store } = setup({ mode: 'practice', practice, sources: [new FakeSource('rep')] })
    await session.start()
    practice.errors.emit(Object.assign(new Error('bad'), { status: 401 }))
    expect(session.getState()).toMatchObject({ status: 'error', error: 'llm-auth' })
    await session.end()
    expect(store.saved).toHaveLength(1)
  })

  it('records which bot a practice call was with', async () => {
    const practice = Object.assign(new FakePractice(), { bot: { id: 'cue-coach', role: 'coach' as const } })
    const { session } = setup({ mode: 'practice', practice, sources: [new FakeSource('rep')] })
    await session.start()
    expect(await session.end()).toMatchObject({ botId: 'cue-coach', botRole: 'coach' })
  })

  it('records the bot a live call follows', async () => {
    const { session } = setup({ mode: 'live', bot: { id: 'live-copilot', role: 'copilot' } })
    expect(await session.end()).toMatchObject({ botId: 'live-copilot', botRole: 'copilot' })
  })

  it('ignores non-auth practice errors', async () => {
    const practice = new FakePractice()
    const { session } = setup({ mode: 'practice', practice, sources: [] })
    await session.start()
    practice.errors.emit(new Error('timeout'))
    expect(session.getState().status).toBe('live')
  })
})

describe('transcript', () => {
  it('merges partials into one segment, keeps seq monotonic, and sends the cue engine finals plus prospect partials', async () => {
    const { session, stt, engine } = setup()
    await session.start()
    const rep = stt.streams.rep!
    const prospect = stt.streams.prospect!

    rep.partials.emit('we help')
    rep.partials.emit('we help dispatch teams')
    prospect.partials.emit('okay')
    expect(session.getState().partials).toEqual({ rep: 'we help dispatch teams', prospect: 'okay' })
    expect(session.getState().segments.map((s) => [s.id, s.seq, s.isFinal])).toEqual([['rep-0', 0, false], ['prospect-1', 1, false]])
    expect(engine.ingested).toHaveLength(0)
    expect(engine.partials).toMatchObject([{ id: 'prospect-1', text: 'okay', isFinal: false }])

    rep.final('We help dispatch teams move faster.', 10, 2000)
    const [first, second] = session.getState().segments
    expect(first).toMatchObject({ id: 'rep-0', seq: 0, isFinal: true, text: 'We help dispatch teams move faster.', tStart: expect.any(Number), tEnd: 2000, vadMs: 5, sttMs: 40 })
    expect(second!.isFinal).toBe(false)
    expect(session.getState().partials).toEqual({ rep: '', prospect: 'okay' })
    expect(engine.ingested).toHaveLength(1)

    rep.final('A segment with no partial.')
    prospect.final('Okay, tell me more.')
    const segs = session.getState().segments
    expect(segs.map((s) => s.seq)).toEqual([0, 1, 2])
    expect(new Set(segs.map((s) => s.id)).size).toBe(3)
    expect(engine.ingested).toHaveLength(3)
  })

  it('ignores empty finals and keeps the last partial when a final comes back empty', async () => {
    const { session, stt, engine } = setup()
    await session.start()
    stt.streams.rep!.final('  ')
    expect(session.getState().segments).toHaveLength(0)
    stt.streams.rep!.partials.emit('hmm')
    stt.streams.rep!.final('')
    expect(session.getState().segments[0]).toMatchObject({ text: 'hmm', isFinal: true })
    expect(engine.ingested).toHaveLength(1)
  })

  it('finalizes in-flight partials when the call ends', async () => {
    const { session, stt } = setup()
    await session.start()
    stt.streams.prospect!.partials.emit('and one more thing')
    const record = await session.end()
    expect(record.segments).toMatchObject([{ text: 'and one more thing', isFinal: true }])
  })

  it('routes frames to the matching stream and drops them while paused', async () => {
    const { session, stt, rep, prospect } = setup()
    await session.start()
    rep.frame(1)
    prospect.frame(2)
    session.pause()
    rep.frame(3)
    session.resume()
    rep.frame(4)
    expect(stt.streams.rep!.pushed).toEqual([1, 4])
    expect(stt.streams.prospect!.pushed).toEqual([2])
  })

  it('drops rep frames and zeroes the rep level while muted, and keeps the prospect flowing', async () => {
    const { session, stt, rep, prospect } = setup()
    await session.start()
    session.setMuted(true)
    rep.frame(1)
    prospect.frame(2)
    session.setMuted(false)
    rep.frame(3)
    expect(stt.streams.rep!.pushed).toEqual([3])
    expect(stt.streams.prospect!.pushed).toEqual([2])
    expect(session.getState().muted).toBe(false)
  })

  it('sendText adds a final rep segment and feeds the cue engine and the practice prospect', async () => {
    const practice = new FakePractice()
    const { session, engine } = setup({ practice })
    await session.start()
    session.sendText('  Hello there  ')
    session.sendText('   ')
    const { segments } = session.getState()
    expect(segments).toHaveLength(1)
    expect(segments[0]).toMatchObject({ speaker: 'rep', text: 'Hello there', isFinal: true })
    expect(practice.heard).toEqual(['Hello there'])
    expect(engine.ingested.map((g) => (g as { text: string }).text)).toEqual(['Hello there'])
    session.pause()
    session.sendText('ignored while paused')
    expect(session.getState().segments).toHaveLength(1)
  })

  it('exposes a windowed tail but saves every segment', async () => {
    const { session, stt } = setup({ tailSize: 3 })
    await session.start()
    for (let i = 0; i < 10; i++) stt.streams.rep!.final(`line ${i}`, i * 10, i * 10 + 5)
    expect(session.getState().segments.map((s) => s.text)).toEqual(['line 7', 'line 8', 'line 9'])
    expect(session.getState().totalSegments).toBe(10)
    expect((await session.end()).segments).toHaveLength(10)
  })

  it('tracks a running talk ratio', async () => {
    const { session, stt } = setup()
    await session.start()
    stt.streams.rep!.final('a', 0, 3000)
    stt.streams.prospect!.final('b', 3000, 4000)
    expect(session.getState().talkRatio).toBeCloseTo(0.75)
  })
})

describe('clock and levels', () => {
  it('samples levels at about 30 fps and only notifies on change', async () => {
    const { session, rep, prospect } = setup()
    await session.start()
    let notifications = 0
    session.subscribe(() => notifications++)
    rep.lvl = 0.4
    prospect.lvl = 2
    await vi.advanceTimersByTimeAsync(1000)
    expect(session.getState().levels).toEqual({ rep: 0.4, prospect: 1 })
    expect(notifications).toBeGreaterThan(25)
    expect(notifications).toBeLessThan(35)
  })

  it('maps frame-clock speech times onto the call clock and hands the engine times on the now clock', async () => {
    const { session, stt, engine } = setup()
    const origin = performance.now()
    await session.start()
    await vi.advanceTimersByTimeAsync(5000)
    stt.streams.rep!.final('We help dispatch teams.', origin + 1500, origin + 2500)
    session.pause()
    await vi.advanceTimersByTimeAsync(4000)
    session.resume()
    await vi.advanceTimersByTimeAsync(1000)
    stt.streams.prospect!.final('Price feels high.', origin + 10_000, origin + 10_800)

    const [rep, prospect] = session.getState().segments
    expect([rep!.tStart, rep!.tEnd]).toEqual([1500, 2500])
    expect([prospect!.tStart, prospect!.tEnd]).toEqual([6000, 6800])
    expect(engine.ingested).toMatchObject([{ tEnd: 1_002_500 }, { tEnd: 1_010_800 }])

    const record = await session.end()
    expect(computeCallStats(record).talkRatioRep).toBeCloseTo(1000 / 1800)
  })

  it('stamps practice prospect lines on the now clock for the engine', async () => {
    const practice = new FakePractice()
    const engine = new FakeCueEngine()
    const session = createCallSession({ mode: 'practice', store: memoryStore(), stt: new FakeStt(), cueEngine: engine, sources: [new FakeSource('rep')], practice })
    await session.start()
    await vi.advanceTimersByTimeAsync(3000)
    practice.utterances.emit({ id: 'prospect-0', text: 'Too expensive.', isFinal: true })
    expect(session.getState().segments[0]!.tEnd).toBe(3000)
    expect((engine.ingested[0] as { tEnd: number }).tEnd).toBe(1_003_000)
  })

  it('has the practice prospect open the call once it is live', async () => {
    const practice = new FakePractice()
    const session = createCallSession({ mode: 'practice', store: memoryStore(), stt: new FakeStt(), cueEngine: new FakeCueEngine(), sources: [new FakeSource('rep')], practice })
    expect(practice.opened).toBe(0)
    await session.start()
    expect(practice.opened).toBe(1)
  })

  it('reports no prospect on a mic-only call until a prospect source is added', async () => {
    const { session, stt } = setup({ sources: [new FakeSource('rep')] })
    await session.start()
    expect(session.getState().hearsProspect).toBe(false)
    const tab = new FakeSource('prospect')
    await session.addSource('prospect', tab)
    expect(session.getState().hearsProspect).toBe(true)
    tab.frame(100)
    stt.streams.prospect!.final('Too expensive for us.', 100, 900)
    expect(session.getState().segments.at(-1)).toMatchObject({ speaker: 'prospect', text: 'Too expensive for us.' })
    await session.end()
    expect(tab.stopped).toBe(true)
  })

  it('stops a source added after the call ended', async () => {
    const { session } = setup({ sources: [new FakeSource('rep')] })
    await session.start()
    await session.end()
    const tab = new FakeSource('prospect')
    expect(await session.addSource('prospect', tab)).toBe(false)
    expect(tab.stopped).toBe(true)
  })

  it('pauses and resumes the elapsed clock', async () => {
    const { session } = setup()
    await session.start()
    await vi.advanceTimersByTimeAsync(1000)
    session.pause()
    await vi.advanceTimersByTimeAsync(5000)
    expect(session.getState()).toMatchObject({ paused: true, elapsedMs: 1000 })
    session.resume()
    await vi.advanceTimersByTimeAsync(500)
    expect(session.getState().elapsedMs).toBeGreaterThan(1460)
    expect(session.getState().elapsedMs).toBeLessThanOrEqual(1500)
  })
})

describe('autosave', () => {
  it('checkpoints every 10 s while something changed, under the id end() uses', async () => {
    const { session, store, stt } = setup()
    await session.start()
    stt.streams.rep!.final('Hello there.', 100, 900)
    await vi.advanceTimersByTimeAsync(9000)
    expect(store.saved).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1500)
    expect(store.saved).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(store.saved).toHaveLength(1)

    stt.streams.prospect!.final('Sounds good.', 1000, 1500)
    await vi.advanceTimersByTimeAsync(10_500)
    expect(store.saved).toHaveLength(2)
    expect(store.saved[1]!.segments).toHaveLength(2)

    const record = await session.end()
    expect(store.saved).toHaveLength(3)
    expect(new Set(store.saved.map((c) => c.id))).toEqual(new Set([record.id]))
  })

  it('checkpoint() flushes on demand, coalesces overlapping calls, and never saves concurrently', async () => {
    const { session, store, stt } = setup()
    let active = 0
    let peak = 0
    store.saveCall = async function (c) {
      peak = Math.max(peak, ++active)
      await new Promise((r) => setTimeout(r, 50))
      active--
      this.saved.push(c)
    }
    await session.start()
    stt.streams.rep!.final('One.', 0, 100)
    const a = session.checkpoint()
    stt.streams.rep!.final('Two.', 100, 200)
    const b = session.checkpoint()
    await vi.advanceTimersByTimeAsync(500)
    await Promise.all([a, b])
    expect(peak).toBe(1)
    expect(store.saved.at(-1)!.segments).toHaveLength(2)
    expect(store.saved.length).toBeLessThanOrEqual(2)
  })

  it('checkpoint() never rejects, and is a no-op before live and after end', async () => {
    const { session, store, stt } = setup()
    await session.checkpoint()
    await session.start()
    stt.streams.rep!.final('Hi.', 0, 100)
    store.failSave = true
    await expect(session.checkpoint()).resolves.toBeUndefined()
    store.failSave = false
    await session.end()
    const n = store.saved.length
    await session.checkpoint()
    expect(store.saved).toHaveLength(n)
  })

  it('saves on pause so leaving while paused keeps the call', async () => {
    const { session, store, stt } = setup()
    await session.start()
    stt.streams.rep!.final('Hi.', 0, 100)
    session.pause()
    await vi.advanceTimersByTimeAsync(0)
    expect(store.saved).toHaveLength(1)
  })

  it('a mid-call llm-auth failure saves the call and keeps the error state', async () => {
    const practice = new FakePractice()
    const stt = new FakeStt()
    const { session, store } = setup({ mode: 'practice', practice, stt, sources: [new FakeSource('rep')] })
    await session.start()
    stt.streams.rep!.final('Hello.', 0, 500)
    practice.errors.emit(Object.assign(new Error('bad'), { status: 401 }))
    await vi.advanceTimersByTimeAsync(0)
    expect(session.getState()).toMatchObject({ status: 'error', error: 'llm-auth' })
    expect(store.saved).toHaveLength(1)
    const record = await session.end()
    expect(store.saved.at(-1)!.id).toBe(store.saved[0]!.id)
    expect(record.id).toBe(store.saved[0]!.id)
    expect(session.getState().status).toBe('ended')
  })

  it('exposes the raw store error when the final save fails', async () => {
    const { session, store } = setup()
    store.failSave = true
    await session.start()
    await session.end()
    expect(session.getState()).toMatchObject({ error: 'save-failed', saveError: expect.any(Error) })
  })
})

describe('pause and timestamps', () => {
  it('tells every stream to flush on pause', async () => {
    const { session, stt } = setup()
    await session.start()
    session.pause()
    expect(stt.streams.rep!.pauses).toBe(1)
    expect(stt.streams.prospect!.pauses).toBe(1)
  })

  it('a flushed final that arrives after resume keeps its pre-pause call time', async () => {
    const { session, stt } = setup()
    const origin = performance.now()
    await session.start()
    await vi.advanceTimersByTimeAsync(5000)
    session.pause()
    await vi.advanceTimersByTimeAsync(4000)
    session.resume()
    await vi.advanceTimersByTimeAsync(1000)
    stt.streams.rep!.final('Cut off by the pause.', origin + 3000, origin + 4800)
    stt.streams.rep!.final('After the pause.', origin + 10_000, origin + 10_500)
    const [flushed, after] = session.getState().segments
    expect([flushed!.tStart, flushed!.tEnd]).toEqual([3000, 4800])
    expect([after!.tStart, after!.tEnd]).toEqual([6000, 6500])
  })
})

describe('cues', () => {
  it('shows the first cue, queues the rest by priority, and advances on use or skip', async () => {
    const { session, engine } = setup()
    await session.start()
    engine.cueEm.emit(cue(1, 5))
    engine.cueEm.emit(cue(2, 1))
    engine.cueEm.emit(cue(3, 5))
    engine.cueEm.emit(cue(4, 1))
    let s = session.getState()
    expect(s.currentCue!.seq).toBe(1)
    expect(s.queuedCues.map((c) => c.seq)).toEqual([3, 2, 4])
    expect(s.cueStatus).toEqual({ 1: 'open', 2: 'open', 3: 'open', 4: 'open' })

    session.useCue(1)
    s = session.getState()
    expect(s.currentCue!.seq).toBe(3)
    expect(s.cueStatus[1]).toBe('used')

    session.skipCue(2)
    expect(session.getState().queuedCues.map((c) => c.seq)).toEqual([4])
    expect(session.getState().currentCue!.seq).toBe(3)

    session.skipCue(3)
    session.skipCue(4)
    expect(session.getState()).toMatchObject({ currentCue: null, queuedCues: [] })
    expect(engine.statuses).toEqual([[1, 'used'], [2, 'skipped'], [3, 'skipped'], [4, 'skipped']])
  })

  it('upserts a re-emitted cue by seq without duplicating it, wherever it sits', async () => {
    const { session, engine } = setup()
    await session.start()
    engine.cueEm.emit(cue(1, 5))
    engine.cueEm.emit(cue(2, 1))
    engine.cueEm.emit({ ...cue(1, 5), why: 'enriched' })
    engine.cueEm.emit({ ...cue(2, 1), why: 'enriched' })

    const s = session.getState()
    expect(s.currentCue).toMatchObject({ seq: 1, why: 'enriched' })
    expect(s.queuedCues).toMatchObject([{ seq: 2, why: 'enriched' }])
    expect(s.latency.total.samples).toHaveLength(2)

    session.useCue(1)
    engine.cueEm.emit({ ...cue(1, 5), why: 'late' })
    expect(session.getState()).toMatchObject({ currentCue: { seq: 2 }, queuedCues: [], cueStatus: { 1: 'used', 2: 'open' } })

    const record = await session.end()
    expect(record.cues.map((c) => [c.seq, c.why])).toEqual([[1, 'late'], [2, 'enriched']])
  })

  it('nextQueued rotates without resolving', async () => {
    const { session, engine } = setup()
    await session.start()
    session.nextQueued()
    for (const n of [1, 2, 3]) engine.cueEm.emit(cue(n))
    session.nextQueued()
    expect([session.getState().currentCue!.seq, ...session.getState().queuedCues.map((c) => c.seq)]).toEqual([2, 3, 1])
    session.nextQueued()
    expect(session.getState().currentCue!.seq).toBe(3)
    expect(Object.values(session.getState().cueStatus)).toEqual(['open', 'open', 'open'])
    expect(engine.statuses).toEqual([])
  })

  it('ignores unknown seq and caps the queue', async () => {
    const { session, engine } = setup()
    await session.start()
    session.useCue(99)
    for (let n = 0; n < 30; n++) engine.cueEm.emit(cue(n))
    expect(session.getState().queuedCues).toHaveLength(10)
    expect(engine.statuses).toEqual([])
  })

  it('records latency history with p50 and p95', async () => {
    const { session, engine } = setup()
    await session.start()
    for (let i = 1; i <= 20; i++) engine.cueEm.emit(cue(i, 1, i * 10))
    const { total, vad } = session.getState().latency
    expect(total.samples).toHaveLength(20)
    expect(total.p50).toBe(100)
    expect(total.p95).toBe(190)
    expect(vad.samples).toEqual([])
  })

  describe('lifecycle', () => {
    const SAY = "Happy to keep it tight, Dana, before I walk through the plan, what's the biggest challenge on your side"
    const withCue = async (over: Partial<ReturnType<typeof cue>> = {}) => {
      const t = setup()
      await t.session.start()
      t.engine.cueEm.emit({ ...cue(1, 3), say: SAY, ...over })
      return t
    }
    const state = (t: Awaited<ReturnType<typeof withCue>>) => t.session.getState()

    it('marks a cue used when the rep says its line, despite speech-to-text errors', async () => {
      const t = await withCue()
      t.stt.streams.rep!.final("Happy to keep it tight Dana before I walk threw the plan what's the biggest challenges on your side", 0, 4000)
      expect(state(t)).toMatchObject({ currentCue: null, cueStatus: { 1: 'used' } })
      expect(t.engine.statuses).toEqual([[1, 'used']])
    })

    it('matches a line split across two rep segments', async () => {
      const t = await withCue()
      t.stt.streams.rep!.final('Happy to keep it tight Dana', 0, 2000)
      expect(state(t).currentCue?.seq).toBe(1)
      t.stt.streams.rep!.final("through the plan what's the biggest", 2000, 3500)
      expect(state(t).cueStatus[1]).toBe('used')
    })

    it('also uses up queued cues the rep already said', async () => {
      const t = await withCue()
      t.engine.cueEm.emit({ ...cue(2, 1), say: 'Two saved late loads a month pays for the license' })
      t.stt.streams.rep!.final('Two saved late loads a month pays for the license', 0, 2000)
      expect(state(t).cueStatus[2]).toBe('used')
      expect(state(t).queuedCues).toEqual([])
      expect(state(t).currentCue?.seq).toBe(1)
    })

    it('expires after two rep turns that do not match', async () => {
      const t = await withCue()
      t.stt.streams.rep!.final('Thanks for making time today.', 0, 1000)
      expect(state(t).currentCue?.seq).toBe(1)
      t.stt.streams.rep!.final('I have been looking forward to this.', 1000, 2000)
      expect(state(t)).toMatchObject({ currentCue: null, cueStatus: { 1: 'expired' } })
      expect(t.engine.statuses).toEqual([[1, 'expired']])
    })

    it('expires after two prospect turns and promotes the next cue', async () => {
      const t = await withCue()
      t.engine.cueEm.emit({ ...cue(2, 1), say: 'unrelated words here' })
      t.stt.streams.prospect!.final('And also about the budget this year.', 2000, 4000)
      expect(state(t).currentCue?.seq).toBe(1)
      t.stt.streams.prospect!.final('Anyway, back to the schedule.', 4000, 6000)
      expect(state(t).cueStatus).toEqual({ 1: 'expired', 2: 'expired' })
      expect(state(t)).toMatchObject({ currentCue: null, queuedCues: [] })
    })

    it('expires after 25 seconds and drops stale queued cues with it', async () => {
      const t = await withCue()
      t.engine.cueEm.emit(cue(2, 1))
      await vi.advanceTimersByTimeAsync(24_000)
      expect(state(t).currentCue?.seq).toBe(1)
      await vi.advanceTimersByTimeAsync(1100)
      expect(state(t)).toMatchObject({ currentCue: null, queuedCues: [], cueStatus: { 1: 'expired', 2: 'expired' } })
    })

    it('does not count paused time toward expiry', async () => {
      const t = await withCue()
      await vi.advanceTimersByTimeAsync(10_000)
      t.session.pause()
      await vi.advanceTimersByTimeAsync(60_000)
      t.session.resume()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(state(t).currentCue?.seq).toBe(1)
    })

    it('replaces the current cue with a newer higher-priority one', async () => {
      const t = await withCue()
      t.engine.cueEm.emit(cue(2, 9))
      expect(state(t)).toMatchObject({ currentCue: { seq: 2 }, queuedCues: [], cueStatus: { 1: 'expired', 2: 'open' } })
    })

    it('ignores a second resolve of the same cue', async () => {
      const t = await withCue()
      t.session.useCue(1)
      t.session.skipCue(1)
      expect(state(t).cueStatus[1]).toBe('used')
      expect(t.engine.statuses).toEqual([[1, 'used']])
    })
  })

  it('mirrors thinking and meddpicc coverage from the engine', async () => {
    const { session, engine } = setup()
    await session.start()
    engine.thinkEm.emit(true)
    expect(session.getState().thinking).toBe(true)
    engine.coverage = { metrics: { covered: true, evidence: '30% faster', segmentId: 'rep-0' } }
    engine.thinkEm.emit(false)
    expect(session.getState()).toMatchObject({ thinking: false, meddpicc: engine.coverage })
  })

  it('does not notify when meddpicc is unchanged', async () => {
    const { session, engine } = setup()
    await session.start()
    engine.coverage = { metrics: { covered: false } }
    engine.thinkEm.emit(false)
    const before = session.getState().meddpicc
    engine.coverage = { metrics: { covered: false } }
    engine.thinkEm.emit(false)
    expect(session.getState().meddpicc).toBe(before)
  })

  it('saves the engine coverage on the record', async () => {
    const { session, engine } = setup()
    await session.start()
    engine.coverage = { metrics: { covered: true, evidence: '10%' } }
    expect((await session.end()).meddpicc).toEqual(engine.coverage)
  })
})

describe('practice mode', () => {
  it('turns prospect utterances into segments and feeds rep finals to the prospect', async () => {
    const practice = new FakePractice()
    const rep = new FakeSource('rep')
    const stt = new FakeStt()
    const engine = new FakeCueEngine()
    const session = createCallSession({ mode: 'practice', store: memoryStore(), stt, cueEngine: engine, sources: [rep], practice })
    await session.start()

    stt.streams.rep!.final('Tell me about your SAP setup?', 0, 2000)
    expect(practice.heard).toEqual(['Tell me about your SAP setup?'])

    practice.utterances.emit({ id: 'prospect-0', text: 'We run', isFinal: false })
    practice.utterances.emit({ id: 'prospect-0', text: 'We run SAP S/4.', isFinal: false })
    expect(session.getState().partials.prospect).toBe('We run SAP S/4.')
    practice.utterances.emit({ id: 'prospect-0', text: 'We run SAP S/4.', isFinal: true })

    const segs = session.getState().segments
    expect(segs.map((s) => [s.id, s.speaker, s.seq, s.isFinal])).toEqual([['rep-0', 'rep', 0, true], ['prospect-0', 'prospect', 1, true]])
    expect(engine.ingested).toHaveLength(2)
    expect(practice.heard).toHaveLength(1)

    practice.lvl = 0.7
    await vi.advanceTimersByTimeAsync(100)
    expect(session.getState().levels.prospect).toBe(0.7)

    session.pause()
    expect(practice.interrupted).toBe(1)
    await session.end()
    expect(practice.disposed).toBe(true)
  })
})

describe('practice echo', () => {
  async function liveWithBotLine() {
    const practice = new FakePractice()
    const stt = new FakeStt()
    const engine = new FakeCueEngine()
    const session = createCallSession({ mode: 'practice', store: memoryStore(), stt, cueEngine: engine, sources: [new FakeSource('rep')], practice })
    await session.start()
    await vi.advanceTimersByTimeAsync(2000)
    practice.utterances.emit({ id: 'p0', text: 'Sounds simple, right? Walk me through the rollout.', isFinal: false })
    return { practice, stt, engine, session }
  }

  it('drops rep partials and finals that repeat the bot while it speaks', async () => {
    const { practice, stt, engine, session } = await liveWithBotLine()
    stt.streams.rep!.partials.emit('Sounds simple, right?')
    expect(session.getState().partials.rep).toBe('')
    stt.streams.rep!.final('Sounds simple, right? Walk me through the rollout.', 1500, 3500)
    expect(practice.heard).toEqual([])
    expect(engine.ingested).toHaveLength(0)
    expect(session.getState().segments.filter((s) => s.speaker === 'rep')).toHaveLength(0)
  })

  it('keeps a rep barge-in that says something else', async () => {
    const { practice, stt, session } = await liveWithBotLine()
    stt.streams.rep!.final('Hold on, what about pricing first?', 1500, 3500)
    expect(practice.heard).toEqual(['Hold on, what about pricing first?'])
    expect(session.getState().segments.some((s) => s.speaker === 'rep')).toBe(true)
  })
})

describe('stats', () => {
  const seg = (speaker: 'rep' | 'prospect', tStart: number, tEnd: number, text = 'x', isFinal = true) => ({ id: `${tStart}`, speaker, text, isFinal, tStart, tEnd, seq: tStart })

  it('computes talk ratio, monologue, questions, cues, latency', () => {
    const stats = computeCallStats({
      segments: [
        seg('rep', 0, 4000, 'Why now? And who signs?'),
        seg('rep', 4000, 10000, 'Right.'),
        seg('prospect', 10000, 20000),
        seg('rep', 20000, 22000, 'Got it?'),
        seg('rep', 22000, 23000, 'ignored partial?', false),
      ],
      cues: [cue(1, 1, 100), cue(2, 1, 200), cue(3, 1, 900)],
      cueStatus: { 1: 'used', 2: 'skipped', 3: 'open' },
    })
    expect(stats.talkRatioRep).toBeCloseTo(12 / 22)
    expect(stats.longestMonologueSec).toBe(10)
    expect(stats.questionsAsked).toBe(3)
    expect(stats).toMatchObject({ cuesShown: 3, cuesUsed: 1, cuesSkipped: 1, latencyAvg: 400, latencyP50: 200, latencyP95: 900 })
  })

  it('is all zeros on an empty call', () => {
    expect(computeCallStats({ segments: [], cues: [], cueStatus: {} })).toEqual({
      talkRatioRep: 0, longestMonologueSec: 0, questionsAsked: 0, repWordsPerMinute: 0, cuesShown: 0, cuesUsed: 0, cuesSkipped: 0, latencyAvg: 0, latencyP50: 0, latencyP95: 0,
    })
    expect(percentile([], 0.5)).toBe(0)
  })
})

describe('changing sources mid-call', () => {
  it('swaps the mic: commits the open utterance, keeps order and the clock, and serves a fresh stream', async () => {
    const { session, stt, rep } = setup()
    await session.start()
    await vi.advanceTimersByTimeAsync(1000)
    const oldStream = stt.streams.rep!
    oldStream.partials.emit('so what is the pri')

    const next = new FakeSource('rep')
    next.infoValue = { label: 'USB mic', deviceId: 'usb-1' }
    expect(await session.replaceSource('rep', next)).toBe(true)

    expect(session.getState().segments).toMatchObject([{ speaker: 'rep', text: 'so what is the pri', isFinal: true }])
    expect(rep.stopped).toBe(true)
    expect(rep.frames.size()).toBe(0)
    expect(oldStream.closed).toBe(true)
    expect(oldStream.finals.size() + oldStream.partials.size()).toBe(0)
    expect(stt.streams.rep).not.toBe(oldStream)
    expect(session.getState().sources.rep).toMatchObject({ label: 'USB mic', deviceId: 'usb-1' })

    await vi.advanceTimersByTimeAsync(500)
    next.frame(1)
    expect(stt.streams.rep!.pushed).toEqual([1])
    stt.streams.rep!.partials.emit('Sorry, go on')
    stt.streams.rep!.final('Sorry, go on.', 0, 400)
    const { segments, elapsedMs } = session.getState()
    expect(segments.map((x) => x.text)).toEqual(['so what is the pri', 'Sorry, go on.'])
    expect(new Set(segments.map((x) => x.id)).size).toBe(2)
    expect(segments[1]!.seq).toBeGreaterThan(segments[0]!.seq)
    expect(elapsedMs).toBeGreaterThan(1460)
    expect(session.getState().status).toBe('live')
  })

  it('adds the prospect after the call began and removes it without ending the call', async () => {
    const { session, stt, engine, prospect } = setup({ sources: [new FakeSource('rep')] })
    await session.start()
    expect(session.getState().sources).toMatchObject({ rep: { label: 'Fake mic' } })
    expect(session.getState().sources.prospect).toBeUndefined()

    const share = new FakeSource('prospect')
    share.infoValue = { label: 'Entire screen', surface: 'monitor', hasAudio: true }
    expect(await session.addSource('prospect', share)).toBe(true)
    expect(session.getState()).toMatchObject({ hearsProspect: true, sources: { prospect: { label: 'Entire screen', surface: 'monitor', hasAudio: true } } })

    stt.streams.prospect!.partials.emit('We would need SSO')
    session.removeSource('prospect')
    expect(share.stopped && stt.streams.prospect!.closed).toBe(true)
    expect(engine.ingested).toMatchObject([{ speaker: 'prospect', text: 'We would need SSO' }])
    expect(session.getState()).toMatchObject({ status: 'live', hearsProspect: false, sourceError: null })
    expect(session.getState().sources.prospect).toBeUndefined()
    expect(prospect.started).toBe(false)

    stt.streams.rep!.final('Understood.')
    expect(session.getState().totalSegments).toBe(2)
  })

  it('stops hearing the prospect when the share ends by itself, and when the surface loses its audio', async () => {
    const { session } = setup({ sources: [new FakeSource('rep')] })
    await session.start()
    const share = new FakeSource('prospect')
    await session.addSource('prospect', share)

    share.infoValue = { label: 'Window', surface: 'window', hasAudio: false }
    share.changes.emit(undefined)
    expect(session.getState()).toMatchObject({ hearsProspect: false, sources: { prospect: { surface: 'window', hasAudio: false } } })

    share.ends.emit(undefined)
    expect(session.getState()).toMatchObject({ status: 'live', sourceError: { speaker: 'prospect', code: 'source-ended' } })
    expect(session.getState().sources.prospect).toBeUndefined()
    expect(share.ends.size()).toBe(0)
  })

  it('keeps the running source and reports a typed error when the new one fails', async () => {
    const { session, rep, prospect } = setup()
    await session.start()

    const window = new FakeSource('prospect')
    window.startError = new NoTabAudioError('window')
    expect(await session.replaceSource('prospect', window)).toBe(false)
    expect(window.stopped).toBe(true)
    expect(prospect.stopped).toBe(false)
    expect(session.getState()).toMatchObject({ status: 'live', sourceError: { speaker: 'prospect', code: 'no-tab-audio', surface: 'window' } })

    const cancelled = new FakeSource('prospect')
    cancelled.startError = new DOMException('Permission denied', 'NotAllowedError')
    await session.replaceSource('prospect', cancelled)
    expect(session.getState().sourceError).toMatchObject({ code: 'share-cancelled' })

    const broken = new FakeSource('rep')
    broken.startError = new DOMException('gone', 'NotFoundError')
    await session.replaceSource('rep', broken)
    expect(session.getState().sourceError).toMatchObject({ speaker: 'rep', code: 'mic-denied' })
    expect(rep.stopped).toBe(false)

    expect(await session.replaceSource('prospect', new FakeSource('prospect'))).toBe(true)
    expect(session.getState().sourceError).toBeNull()
  })

  it('drops a source whose start finishes after it was removed, and rejects a mismatched speaker', async () => {
    const { session } = setup({ sources: [new FakeSource('rep')] })
    await session.start()
    let open!: () => void
    const slow = new FakeSource('prospect')
    slow.start = () => new Promise<void>((resolve) => { open = resolve })
    const pending = session.addSource('prospect', slow)
    session.removeSource('prospect')
    open()
    expect(await pending).toBe(false)
    expect(slow.stopped).toBe(true)
    expect(session.getState().sources.prospect).toBeUndefined()
    await expect(session.addSource('rep', new FakeSource('prospect'))).rejects.toThrow(TypeError)
  })

  it('stops added sources when the call ends and leaves no listeners', async () => {
    const { session } = setup({ sources: [new FakeSource('rep')] })
    await session.start()
    const share = new FakeSource('prospect')
    await session.addSource('prospect', share)
    await session.end()
    expect(share.stopped).toBe(true)
    expect(share.frames.size() + share.ends.size() + share.changes.size()).toBe(0)
  })
})
