import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LlmClient, LlmRequest, TtsEngine } from '../types'
import { createPracticeProspect, type ProspectUtterance } from './prospect'
import { BUILT_IN_BOTS, DEFAULT_BUYER } from './bots'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function fakeLlm(tokens: string[], tokenMs = 50) {
  const requests: LlmRequest[] = []
  const llm: LlmClient = {
    warm: async () => {},
    async *stream(req) {
      requests.push(req)
      for (const t of tokens) {
        await sleep(tokenMs)
        if (req.signal?.aborted) return
        yield t
      }
    },
  }
  return { llm, requests }
}

function fakeTts() {
  const calls: { text: string; signal?: AbortSignal }[] = []
  const tts: TtsEngine = {
    sampleRate: 1000,
    load: async () => {},
    async *speak(text, opts) {
      calls.push({ text, signal: opts?.signal })
      yield new Float32Array(500)
      yield new Float32Array(500)
    },
  }
  return { tts, calls }
}

function fakeAudio() {
  const started: { at: number; stopped: boolean }[] = []
  const gains: number[] = []
  const rates: number[] = []
  const lengths: number[] = []
  const audio = { level: 0.1 }
  const ctx = {
    sampleRate: 48000,
    currentTime: 0,
    outputLatency: 0,
    state: 'running',
    destination: {},
    resume: async () => {},
    close: async () => {},
    createGain: () => ({
      connect() {},
      gain: { value: 1, cancelScheduledValues() {}, setTargetAtTime: (target: number) => gains.push(target) },
    }),
    createAnalyser: () => ({ fftSize: 8, connect() {}, getFloatTimeDomainData: (b: Float32Array) => b.fill(audio.level) }),
    createBuffer: (_c: number, len: number, rate: number) => (rates.push(rate), lengths.push(len), { duration: len / rate, copyToChannel() {} }),
    createBufferSource() {
      const rec = { at: -1, stopped: false }
      return {
        buffer: null as unknown, onended: null as null | (() => void), connect() {},
        start(at: number) { rec.at = at; started.push(rec) },
        stop() { rec.stopped = true },
      }
    },
  }
  return { ctx: ctx as unknown as AudioContext, raw: ctx, started, gains, rates, lengths, audio }
}

const collect = (p: ReturnType<typeof createPracticeProspect>) => {
  const out: ProspectUtterance[] = []
  p.onUtterance((u) => out.push(u))
  return out
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('replies', () => {
  it('generates at once but shows nothing until the pause is over, then streams text and a final', async () => {
    const { llm, requests } = fakeLlm(['Honestly, ', 'price ', 'worries me.'])
    const p = createPracticeProspect({ llm })
    const out = collect(p)
    p.hear('Hi Dana, thanks for joining.')

    await vi.advanceTimersByTimeAsync(300)
    expect(requests).toHaveLength(1)
    expect(out).toEqual([])
    await vi.advanceTimersByTimeAsync(1000)

    expect(out.map((u) => u.text)).toEqual(['Honestly, price worries me.', 'Honestly, price worries me.'])
    expect(out.map((u) => u.isFinal)).toEqual([false, true])
    expect(new Set(out.map((u) => u.id)).size).toBe(1)
    expect(requests[0]!.system).toContain('Dana')
    expect(requests[0]!.messages).toEqual([{ role: 'user', content: 'Hi Dana, thanks for joining.' }])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('merges rep finals that arrive before the reply and keeps alternation', async () => {
    const { llm, requests } = fakeLlm(['Okay.'])
    const p = createPracticeProspect({ llm })
    p.hear('First part.')
    await vi.advanceTimersByTimeAsync(300)
    p.hear('Second part.')
    await vi.advanceTimersByTimeAsync(2000)
    p.hear('Next question?')
    await vi.advanceTimersByTimeAsync(2000)

    expect(requests[0]!.signal!.aborted).toBe(true)
    expect(requests[1]!.messages).toEqual([{ role: 'user', content: 'First part. Second part.' }])
    expect(requests[2]!.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user'])
  })

  it('greets first, then drops the greeting prompt if the rep speaks over it', async () => {
    const { llm, requests } = fakeLlm(['Hi there.'])
    const p = createPracticeProspect({ llm })
    const out = collect(p)
    p.open()
    await vi.advanceTimersByTimeAsync(1500)
    expect(out.at(-1)).toMatchObject({ text: 'Hi there.', isFinal: true })
    expect(requests[0]!.messages).toHaveLength(1)

    const q = createPracticeProspect({ llm })
    q.open()
    q.hear('Hello Dana.')
    await vi.advanceTimersByTimeAsync(1500)
    expect(requests[2]!.messages).toEqual([{ role: 'user', content: 'Hello Dana.' }])
  })

  it('reports llm errors without emitting an utterance', async () => {
    const llm: LlmClient = { warm: async () => {}, stream: () => ({ [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new Error('401 unauthorized')) }) }) }
    const p = createPracticeProspect({ llm })
    const out = collect(p)
    const errors: unknown[] = []
    p.onError((e) => errors.push(e))
    p.hear('Hi.')
    await vi.advanceTimersByTimeAsync(1000)
    expect(out).toEqual([])
    expect(errors).toHaveLength(1)
  })

  it('ships three distinct buyer presets', () => {
    const prompts = BUILT_IN_BOTS.filter((b) => b.role === 'buyer').map((b) => b.instructions)
    expect(new Set(prompts).size).toBe(3)
    expect(DEFAULT_BUYER.instructions).toMatch(/Acme Logistics.*competing single-board.*Q2/s)
  })
})

describe('speech', () => {
  it('speaks sentence by sentence while the LLM streams, with gapless scheduling', async () => {
    const { llm } = fakeLlm(['We saw ', 'Flexport. ', 'It was ', 'cheaper.'], 400)
    const { tts, calls } = fakeTts()
    const audio = fakeAudio()
    const p = createPracticeProspect({ llm, tts, audioContext: audio.ctx, voice: 'v1' })
    p.hear('Hi.')
    await vi.advanceTimersByTimeAsync(400 * 2 + 10)
    expect(calls.map((c) => c.text)).toEqual(['We saw Flexport.'])
    await vi.advanceTimersByTimeAsync(900)
    expect(calls.map((c) => c.text.trim())).toEqual(['We saw Flexport.', 'It was cheaper.'])

    expect(audio.started).toHaveLength(4)
    const starts = audio.started.map((s) => s.at)
    // A block starts 8 ms early, over the end of the one before.
    expect(starts[1]).toBeCloseTo(starts[0]! + 0.5 - 0.008)
    expect(starts[2]).toBeCloseTo(starts[1]! + 0.508)
    expect(starts[3]).toBeCloseTo(starts[2]! + 0.5 - 0.008)
    expect(p.level()).toBeGreaterThan(0)
    p.dispose()
  })

  it('the coach memo is never spoken or shown, and comes back with the rep\'s next turn', async () => {
    const { llm, requests } = fakeLlm(['Nice work. Now ', 'a drill. [', '[mem', 'o {"concept":"SPIN","drills":1,', '"scores":[4]}', ']', ']'])
    const { tts, calls } = fakeTts()
    const audio = fakeAudio()
    const p = createPracticeProspect({ llm, tts, audioContext: audio.ctx, bot: BUILT_IN_BOTS[0]! })
    const out: ProspectUtterance[] = []
    p.onUtterance((u) => out.push(u))
    p.hear('Hi.')
    await vi.advanceTimersByTimeAsync(6000)
    expect(calls.map((c) => c.text.trim())).toEqual(['Nice work.', 'Now a drill.'])
    expect(out.every((u) => !/memo|\[|scores/.test(u.text))).toBe(true)

    p.hear('Can I try a different example please?')
    await vi.advanceTimersByTimeAsync(2000)
    const last = requests[1]!.messages
    expect(last.at(-1)!.content).toContain('{"concept":"SPIN","drills":1,"scores":[4]}')
    expect(last.some((m) => m.role === 'assistant' && /memo/.test(m.content))).toBe(false)
    p.dispose()
  })

  it('hands a valid coach memo to onLesson with its feedback, and nothing for a malformed one', async () => {
    const memos = async (reply: string) => {
      const p = createPracticeProspect({ llm: fakeLlm([reply]).llm, bot: BUILT_IN_BOTS[0]! })
      const lessons: unknown[] = []
      p.onLesson((m) => lessons.push(m))
      p.hear('Hi.')
      await vi.advanceTimersByTimeAsync(3000)
      p.dispose()
      return lessons
    }
    expect(await memos('Good. [[memo {"concept":"SPIN","drills":1,"scores":[4],"feedback":"Clear problem question."}]]')).toEqual([
      { concept: 'SPIN', drills: 1, scores: [4], feedback: 'Clear problem question.' },
    ])
    expect(await memos('Again. [[memo {"concept":"SPIN","drills":9,"scores":[7]}]]')).toEqual([])
  })

  it('without a voice the transcript shows the reply minus the memo', async () => {
    const { llm } = fakeLlm(['Nice work. [', '[memo {"concept":"SPIN","drills":0,"scores":[]}]]'])
    const p = createPracticeProspect({ llm, bot: BUILT_IN_BOTS[0]! })
    const out: ProspectUtterance[] = []
    p.onUtterance((u) => out.push(u))
    p.hear('Hi.')
    await vi.advanceTimersByTimeAsync(3000)
    expect(out.length).toBeGreaterThan(0)
    expect(out.every((u) => u.text === 'Nice work.')).toBe(true)
    expect(out.at(-1)!.isFinal).toBe(true)
    p.dispose()
  })

  it('a new rep final aborts the reply in flight', async () => {
    const { llm, requests } = fakeLlm(['Slow ', 'reply ', 'here.'], 500)
    const p = createPracticeProspect({ llm })
    const out = collect(p)
    p.hear('First.')
    await vi.advanceTimersByTimeAsync(800)
    p.hear('Wait, one more thing.')
    expect(requests[0]!.signal!.aborted).toBe(true)
    expect(out.at(-1)).toMatchObject({ text: 'Slow', isFinal: true })
    await vi.advanceTimersByTimeAsync(2000)
    expect(requests).toHaveLength(2)
  })

  it('dispose leaves no timers', async () => {
    const { llm } = fakeLlm(['Hi.'])
    const p = createPracticeProspect({ llm })
    p.hear('x')
    p.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('barge-in', () => {
  const FRAME = 32
  const frame = new Float32Array(512)

  function setup(tokens = ['Well, ', 'I still think it is too pricey. ', 'Honestly it is. ', 'Really.']) {
    const llmKit = fakeLlm(tokens, 400)
    const ttsKit = fakeTts()
    const audio = fakeAudio()
    const vad = { prob: 0 }
    const p = createPracticeProspect({ llm: llmKit.llm, tts: ttsKit.tts, audioContext: audio.ctx, vad: async () => async () => vad.prob })
    const out = collect(p)
    /** Rep audio at one VAD probability for `ms`, a frame at a time. */
    const rep = async (prob: number, ms: number) => {
      vad.prob = prob
      for (let t = 0; t < ms; t += FRAME) {
        p.hearFrame(frame)
        await vi.advanceTimersByTimeAsync(FRAME)
      }
    }
    return { p, out, audio, rep, ...llmKit, ...ttsKit }
  }

  /** The prospect is mid-sentence: the first sentence is queued and half played. */
  async function speaking(kit: ReturnType<typeof setup>) {
    kit.p.hear('So the price is fair.')
    await vi.advanceTimersByTimeAsync(600 + 220)
    expect(kit.calls).toHaveLength(1)
    kit.audio.raw.currentTime = 0.55
  }

  it('ignores air, breathing and keyboard taps', async () => {
    const kit = setup()
    await speaking(kit)
    await kit.rep(0.3, 1500)
    for (let i = 0; i < 4; i++) {
      await kit.rep(0.95, 96)
      await kit.rep(0.1, 400)
    }
    expect(kit.audio.gains).toEqual([])
    expect(kit.requests[0]!.signal!.aborted).toBe(false)
    expect(kit.audio.started.some((s) => s.stopped)).toBe(false)
    kit.p.dispose()
  })

  it('ducks on sustained voice, then restores when it was a backchannel', async () => {
    const kit = setup()
    await speaking(kit)
    await kit.rep(0.9, 450)
    expect(kit.audio.gains).toEqual([0.3])
    kit.p.hearPartial('yeah')
    kit.p.hear('yeah')
    await kit.rep(0.05, 400)
    expect(kit.audio.gains).toEqual([0.3, 1])
    expect(kit.requests[0]!.signal!.aborted).toBe(false)
    expect(kit.audio.started.some((s) => s.stopped)).toBe(false)
    kit.p.dispose()
  })

  it('restores when no words arrive, and still cuts after 1.2 s of confirmed speech', async () => {
    const kit = setup()
    await speaking(kit)
    await kit.rep(0.9, 1000)
    expect(kit.audio.gains).toEqual([0.3, 1])
    expect(kit.requests[0]!.signal!.aborted).toBe(false)
    await kit.rep(0.9, 400)
    expect(kit.requests[0]!.signal!.aborted).toBe(true)
    kit.p.dispose()
  })

  it('cuts on two real words: fades, aborts LLM and queued speech, keeps only what was heard', async () => {
    const kit = setup()
    await speaking(kit)
    await kit.rep(0.9, 300)
    kit.p.hearPartial('wait hold')
    expect(kit.requests[0]!.signal!.aborted).toBe(true)
    expect(kit.calls.every((c) => c.signal!.aborted)).toBe(true)
    expect(kit.audio.gains.at(-1)).toBe(0)
    expect(kit.audio.started.some((s) => s.stopped)).toBe(false)
    await vi.advanceTimersByTimeAsync(80)
    expect(kit.audio.started.every((s) => s.stopped)).toBe(true)
    expect(kit.audio.gains.at(-1)).toBe(0)

    const last = kit.out.at(-1)!
    expect(last).toMatchObject({ isFinal: true, text: 'Well, I still think' })

    kit.p.hear('wait hold on, the price includes support.')
    await vi.advanceTimersByTimeAsync(700)
    expect(kit.requests[1]!.messages.map((m) => m.content)).toEqual([
      'So the price is fair.',
      'Well, I still think',
      'wait hold on, the price includes support.',
    ])
    kit.p.dispose()
    await vi.advanceTimersByTimeAsync(200)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not cut on a single real word or on junk transcripts', async () => {
    const kit = setup()
    await speaking(kit)
    await kit.rep(0.9, 300)
    kit.p.hearPartial('you')
    kit.p.hearPartial('thank you')
    kit.p.hearPartial('okay so')
    expect(kit.requests[0]!.signal!.aborted).toBe(false)
    kit.p.dispose()
  })

  it('ignores words that arrive with no voice behind them', async () => {
    const kit = setup()
    await speaking(kit)
    await kit.rep(0.1, 1000)
    kit.p.hearPartial('hold on a second')
    expect(kit.requests[0]!.signal!.aborted).toBe(false)
    kit.p.dispose()
  })

  it('raises the bar while the prospect is loud, so echo of its own voice does not duck it', async () => {
    const kit = setup()
    await speaking(kit)
    kit.audio.audio.level = 0.1
    await kit.rep(0.8, 600)
    expect(kit.audio.gains).toEqual([])
    kit.audio.audio.level = 0
    await kit.rep(0.8, 300)
    expect(kit.audio.gains).toEqual([0.3])
    kit.p.dispose()
  })

  it('a rep who talks first is not cut when the prospect has nothing audible', async () => {
    const kit = setup()
    await kit.rep(0.9, 2000)
    expect(kit.audio.gains).toEqual([])
    kit.p.hear('Hi there.')
    await vi.advanceTimersByTimeAsync(100)
    expect(kit.calls).toHaveLength(0)
    await kit.rep(0, 700)
    expect(kit.requests).toHaveLength(1)
    expect(kit.audio.gains).toEqual([])
    kit.p.dispose()
  })
})

describe('turn-taking', () => {
  const FRAME = 32
  const frame = new Float32Array(512)

  function kitFor({ tokens = ['Okay.'], tokenMs = 10, voiced = false, turnPace }: { tokens?: string[]; tokenMs?: number; voiced?: boolean; turnPace?: 'patient' | 'balanced' | 'quick' } = {}) {
    const llmKit = fakeLlm(tokens, tokenMs)
    const ttsKit = fakeTts()
    const audio = fakeAudio()
    const vad = { prob: 0 }
    const model = { p: 0.9, fail: false, delay: 0 }
    const p = createPracticeProspect({
      llm: llmKit.llm,
      ...(voiced && { tts: ttsKit.tts, audioContext: audio.ctx }),
      turnPace,
      vad: async () => async () => vad.prob,
      turnModel: () => ({
        load: async () => {},
        dispose() {},
        complete: async () => {
          if (model.delay) await sleep(model.delay)
          if (model.fail) throw new Error('model failed')
          return model.p
        },
      }),
    })
    const out = collect(p)
    const latencies: number[] = []
    p.onLatency((ms) => latencies.push(ms))
    const errors: unknown[] = []
    p.onError((e) => errors.push(e))
    const rep = async (prob: number, ms: number) => {
      vad.prob = prob
      for (let t = 0; t < ms; t += FRAME) {
        p.hearFrame(frame)
        await vi.advanceTimersByTimeAsync(FRAME)
      }
    }
    /** The rep talks for 600 ms and goes quiet for 200 ms, the way an STT final arrives. */
    const speech = async () => {
      await rep(0.9, 600)
      await rep(0, 200)
    }
    const finals = () => out.filter((u) => u.isFinal)
    return { p, out, rep, speech, finals, model, latencies, errors, audio, ...llmKit, ...ttsKit }
  }

  const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)

  it('holds a reply while the model reads the pause as unfinished, then speaks when the hold ends', async () => {
    const k = kitFor()
    k.model.p = 0.1
    await k.speech()
    k.p.hear('So our biggest problem right now')
    await advance(1300)
    expect(k.out).toEqual([])
    await advance(300)
    expect(k.finals()).toHaveLength(1)
    k.p.dispose()
  })

  it('holds on a trailing connective even when the model says finished', async () => {
    const k = kitFor()
    await k.speech()
    k.p.hear('So our biggest problem is the')
    await advance(1300)
    expect(k.out).toEqual([])
    await advance(300)
    expect(k.finals()).toHaveLength(1)
    k.p.dispose()
  })

  it('pace sets how long an unfinished turn is given', async () => {
    const quick = kitFor({ turnPace: 'quick' })
    quick.model.p = 0.1
    await quick.speech()
    quick.p.hear('So our biggest problem right now')
    await advance(700)
    expect(quick.out).toEqual([])
    await advance(200)
    expect(quick.finals()).toHaveLength(1)

    const patient = kitFor({ turnPace: 'patient' })
    patient.model.p = 0.6
    await patient.speech()
    patient.p.hear('So our biggest problem right now')
    await advance(2100)
    expect(patient.out).toEqual([])
    await advance(200)
    expect(patient.finals()).toHaveLength(1)
    quick.p.dispose()
    patient.p.dispose()
  })

  it('the rep resuming cancels the held reply, and the next final gets one reply to the whole thought', async () => {
    const k = kitFor()
    k.model.p = 0.1
    await k.speech()
    k.p.hear('So our biggest problem right now')
    await advance(500)
    await k.rep(0.9, 600)
    expect(k.requests[0]!.signal!.aborted).toBe(true)
    k.model.p = 0.9
    await k.rep(0, 200)
    expect(k.out).toEqual([])
    k.p.hear('is late deliveries every week.')
    await advance(200)

    expect(k.finals()).toHaveLength(1)
    expect(k.requests).toHaveLength(2)
    expect(k.requests[1]!.messages).toEqual([{ role: 'user', content: 'So our biggest problem right now is late deliveries every week.' }])
    k.p.dispose()
  })

  it('a finished turn replies within a few frames of the verdict', async () => {
    const k = kitFor()
    await k.speech()
    k.p.hear('What does the pricing look like?')
    await advance(100)
    expect(k.finals()).toHaveLength(1)
    k.p.dispose()
  })

  it('falls back to the text rule when the model fails', async () => {
    const k = kitFor()
    k.model.fail = true
    await k.speech()
    k.p.hear('Tell me about pricing.')
    await advance(500)
    expect(k.out).toEqual([])
    await advance(300)
    expect(k.finals()).toHaveLength(1)

    k.p.hear('we are looking at the')
    await advance(1300)
    expect(k.finals()).toHaveLength(1)
    await advance(300)
    expect(k.finals()).toHaveLength(2)
    k.p.dispose()
  })

  it('drops a verdict that arrives after a newer final and replies once', async () => {
    const k = kitFor()
    await k.speech()
    k.model.delay = 800
    k.p.hear('First part.')
    await advance(300)
    k.model.delay = 0
    k.p.hear('Second part.')
    await advance(2000)

    expect(k.finals()).toHaveLength(1)
    expect(k.requests).toHaveLength(2)
    expect(k.requests[0]!.signal!.aborted).toBe(true)
    expect(k.requests[1]!.messages).toEqual([{ role: 'user', content: 'First part. Second part.' }])
    k.p.dispose()
  })

  it('never stays thinking: a model that hangs or a reply that never arrives releases the turn', async () => {
    let calls = 0
    const llm: LlmClient = { warm: async () => {}, stream: () => (calls++, { [Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => {}) }) }) }
    const p = createPracticeProspect({ llm })
    const errors: unknown[] = []
    p.onError((e) => errors.push(e))
    p.hear('Hello there.')
    await advance(600 + 30_000)
    expect(errors).toHaveLength(1)
    p.hear('Are you still there?')
    expect(calls).toBe(2)
    p.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a model that never answers is given up on after its timeout', async () => {
    const k = kitFor()
    k.model.delay = 60_000
    await k.speech()
    k.p.hear('What does the pricing look like?')
    await advance(1500 + 600 + 100)
    expect(k.finals()).toHaveLength(1)
    k.p.dispose()
  })

  it('measures from the rep’s last voiced frame to the first sound of the reply, once', async () => {
    const k = kitFor({ voiced: true, tokens: ['Okay, go on.'] })
    await k.speech()
    k.p.hear('What does the pricing look like?')
    await advance(300)
    expect(k.latencies).toHaveLength(1)
    expect(k.latencies[0]).toBeGreaterThanOrEqual(200)
    expect(k.latencies[0]).toBeLessThan(600)
    k.p.dispose()
  })
})

describe('transcript follows playback', () => {
  const FRAME = 32
  const frame = new Float32Array(512)
  const SENTENCE = 'One two three four five six.'

  function kit() {
    const llmKit = fakeLlm([SENTENCE], 10)
    const ttsKit = fakeTts()
    const audio = fakeAudio()
    const vad = { prob: 0 }
    const p = createPracticeProspect({ llm: llmKit.llm, tts: ttsKit.tts, audioContext: audio.ctx, vad: async () => async () => vad.prob })
    const out = collect(p)
    const rep = async (prob: number, ms: number) => {
      vad.prob = prob
      for (let t = 0; t < ms; t += FRAME) {
        p.hearFrame(frame)
        await vi.advanceTimersByTimeAsync(FRAME)
      }
    }
    return { p, out, rep, audio, ...llmKit }
  }
  // The sentence is 1 s of audio from 0.05 s; a word starts at its share of the characters (spaces count).

  it('reveals words as their audio plays, on the output-delayed clock', async () => {
    const k = kit()
    k.p.hear('Hi there.')
    await vi.advanceTimersByTimeAsync(700)
    expect(k.out).toEqual([])

    k.audio.raw.currentTime = 0.1
    await vi.advanceTimersByTimeAsync(40)
    expect(k.out.at(-1)).toMatchObject({ text: 'One', isFinal: false })

    k.audio.raw.outputLatency = 0.05
    k.audio.raw.currentTime = 0.6
    await vi.advanceTimersByTimeAsync(40)
    expect(k.out.at(-1)).toMatchObject({ text: 'One two three four', isFinal: false })

    k.audio.raw.outputLatency = 0
    k.audio.raw.currentTime = 1.2
    await vi.advanceTimersByTimeAsync(80)
    expect(k.out.at(-1)).toMatchObject({ text: SENTENCE, isFinal: true })
    expect(k.out.at(-1)!.interrupted).toBeUndefined()
    expect(new Set(k.out.map((u) => u.id)).size).toBe(1)
    k.p.dispose()
  })

  it('a cut mid-sentence keeps exactly the heard words in the transcript and the history, and the next request follows from them', async () => {
    const k = kit()
    k.p.hear('Hi there.')
    await vi.advanceTimersByTimeAsync(700)
    k.audio.raw.currentTime = 0.6
    await k.rep(0.9, 300)
    k.p.hearPartial('wait hold')

    expect(k.out.at(-1)).toEqual({ id: k.out.at(-1)!.id, text: 'One two three four', isFinal: true, interrupted: true })
    k.p.hear('wait hold on, price is fine.')
    await vi.advanceTimersByTimeAsync(1000)
    expect(k.requests[1]!.messages).toEqual([
      { role: 'user', content: 'Hi there.' },
      { role: 'assistant', content: 'One two three four' },
      { role: 'user', content: 'wait hold on, price is fine.' },
    ])
    k.p.dispose()
  })

  it('a cut before any word was heard leaves no assistant turn', async () => {
    const k = kit()
    k.p.hear('Hi there.')
    await vi.advanceTimersByTimeAsync(700)
    await k.rep(0.9, 300)
    k.p.hearPartial('wait hold')
    k.p.hear('wait hold up.')
    await vi.advanceTimersByTimeAsync(1000)
    expect(k.out.filter((u) => u.isFinal)).toEqual([])
    expect(k.requests[1]!.messages).toEqual([{ role: 'user', content: 'Hi there. wait hold up.' }])
    k.p.dispose()
  })
})

describe('delivery', () => {
  const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)

  it('speaks the opening within 2 s of the call going live, with no cue engine behind it', async () => {
    const { llm } = fakeLlm(['Hi there. ', 'What are you working on?'], 50)
    const { tts } = fakeTts()
    const audio = fakeAudio()
    const p = createPracticeProspect({ llm, tts, audioContext: audio.ctx, bot: { role: 'coach', instructions: 'Coach.', docs: [] } })
    p.open()
    await advance(2000)
    expect(audio.started.length).toBeGreaterThan(0)
    p.dispose()
  })

  it('replies after the hard max even when no verdict and no silence ever arrives', async () => {
    const llm = fakeLlm(['Go on.'], 10)
    const p = createPracticeProspect({
      llm: llm.llm,
      vad: async () => async () => 0.9,
      turnModel: () => ({ load: async () => {}, dispose() {}, complete: () => new Promise<never>(() => {}) }),
    })
    const out = collect(p)
    p.hear('What does the pricing look like?')
    // The rep starts talking again and the mic then drops: no frame ever reports the silence, and the model never answers.
    for (let i = 0; i < 10; i++) {
      p.hearFrame(new Float32Array(512))
      await advance(32)
    }
    await advance(1500 + 1400 + 1000)
    expect(out.at(-1)).toMatchObject({ text: 'Go on.', isFinal: true })
    p.dispose()
  })

  it('creates every AudioBuffer at the voice rate, not the context rate', async () => {
    const { llm } = fakeLlm(['One two three.'], 10)
    const { tts } = fakeTts()
    const audio = fakeAudio()
    const p = createPracticeProspect({ llm, tts, audioContext: audio.ctx })
    p.hear('Hi.')
    await advance(1500)
    expect(audio.rates.length).toBeGreaterThan(0)
    expect(new Set(audio.rates)).toEqual(new Set([tts.sampleRate]))
    expect(audio.raw.sampleRate).not.toBe(tts.sampleRate)
    p.dispose()
  })

  /** 0.1 s chunks every `everyMs`, `count` of them, then the next sentence the same. 1 kHz keeps a chunk at 100 samples. */
  function pacedTts(everyMs: number, counts: number[]) {
    let call = 0
    const tts: TtsEngine = {
      sampleRate: 1000,
      load: async () => {},
      async *speak() {
        const n = counts[call++]!
        for (let i = 0; i < n; i++) {
          await sleep(everyMs)
          yield new Float32Array(100)
        }
      },
    }
    return tts
  }

  it('creates the context at the device rate, so the 24 kHz buffers are resampled by Web Audio and not the output stream', async () => {
    const made: unknown[][] = []
    const audio = fakeAudio()
    const real = globalThis.AudioContext
    globalThis.AudioContext = class {
      constructor(...args: unknown[]) {
        made.push(args)
        Object.assign(this, audio.raw)
      }
    } as unknown as typeof AudioContext
    try {
      const { llm } = fakeLlm(['One two three.'], 10)
      const p = createPracticeProspect({ llm, tts: fakeTts().tts })
      p.hear('Hi.')
      await advance(1500)
      expect(made).toEqual([[]])
      p.dispose()
    } finally {
      globalThis.AudioContext = real
    }
  })

  it('starts a sentence only once half a second is buffered, then schedules half-second blocks', async () => {
    const { llm } = fakeLlm(['One two three four five six.'], 10)
    const audio = fakeAudio()
    // 2 s of audio, generated far faster than it plays.
    const p = createPracticeProspect({ llm, tts: pacedTts(10, [20]), audioContext: audio.ctx })
    p.hear('Hi.')
    await advance(600 + 10 * 4 + 5)
    expect(audio.started).toHaveLength(0)
    await advance(10)
    expect(audio.started).toHaveLength(1)
    await advance(500)
    // Block 1 is 0.5 s, the others carry the 8 ms seam: 500 + 8 samples at 1 kHz.
    expect(audio.lengths).toEqual([500, 508, 508, 508])
    p.dispose()
  })

  it('schedules short blocks when less than 0.3 s is left ahead of the speaker', async () => {
    const { llm } = fakeLlm(['One two three four five six.'], 10)
    const audio = fakeAudio()
    const p = createPracticeProspect({ llm, tts: pacedTts(10, [20]), audioContext: audio.ctx })
    p.hear('Hi.')
    await advance(600 + 10 * 5 + 5)
    expect(audio.started).toHaveLength(1)
    // The speaker has played through the first block; waiting to fill 0.5 s more would leave a gap.
    audio.raw.currentTime = 0.45
    await advance(10)
    expect(audio.lengths.at(-1)).toBe(108)
    p.dispose()
  })

  it('holds a slow voice back until it has a longer head start, then schedules gapless and never in the past', async () => {
    const { llm } = fakeLlm(['One two three four.'], 10)
    const audio = fakeAudio()
    // 0.1 s of audio every 120 ms: generation slower than real time.
    const p = createPracticeProspect({ llm, tts: pacedTts(120, [30]), audioContext: audio.ctx })
    p.hear('Hi.')
    await advance(600 + 120 * 11 + 10)
    expect(audio.started).toHaveLength(0)
    await advance(120)
    expect(audio.started.length).toBeGreaterThanOrEqual(1)
    await advance(3000)
    const starts = audio.started.map((s) => s.at)
    for (const [i, at] of starts.entries()) {
      expect(at).toBeGreaterThanOrEqual(audio.raw.currentTime)
      if (i) expect(at).toBeCloseTo(starts[i - 1]! + (audio.lengths[i - 1]! - 8) / 1000)
    }
    p.dispose()
  })

  it('on slow generation pauses between sentences, not inside one', async () => {
    const { llm } = fakeLlm(['First one here. ', 'Second one here.'], 10)
    const audio = fakeAudio()
    // Sentence 1 is 3 chunks, sentence 2 is 15, generated slower than real time.
    const p = createPracticeProspect({ llm, tts: pacedTts(120, [3, 15]), audioContext: audio.ctx })
    p.hear('Hi.')
    await advance(600 + 120 * 3 + 10)
    expect(audio.started).toHaveLength(1)
    // The whole short sentence is 0.3 s. Played out, it ends before the second has the 1.2 s it needs to start.
    audio.raw.currentTime = 0.4
    await advance(120 * 10)
    expect(audio.started).toHaveLength(1)
    await advance(120 * 3)
    expect(audio.started).toHaveLength(2)
    expect(audio.started[1]!.at).toBeGreaterThanOrEqual(audio.raw.currentTime)
    p.dispose()
  })

  it('never schedules in the past when a block arrives after the audio ran dry', async () => {
    const { llm } = fakeLlm(['One two three four five six.'], 10)
    const audio = fakeAudio()
    const p = createPracticeProspect({ llm, tts: pacedTts(10, [20]), audioContext: audio.ctx })
    p.hear('Hi.')
    await advance(600 + 10 * 5 + 5)
    audio.raw.currentTime = 5
    await advance(10 * 15)
    expect(audio.started.length).toBeGreaterThan(1)
    expect(audio.started.at(-1)!.at).toBeGreaterThanOrEqual(5)
    // With the seam out of reach, the late block plays whole and does not replay the last 8 ms.
    expect(audio.lengths.at(-1)).toBeLessThanOrEqual(500)
    p.dispose()
  })

  it('shows the reply as text when the voice never produces a sound', async () => {
    const { llm } = fakeLlm(['Hello there friend.'], 10)
    const tts: TtsEngine = { sampleRate: 1000, load: async () => {}, speak: () => ({ [Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => {}) }) }) }
    const audio = fakeAudio()
    const p = createPracticeProspect({ llm, tts, audioContext: audio.ctx })
    const out = collect(p)
    const errors: unknown[] = []
    p.onError((e) => errors.push(e))
    p.hear('Hi.')
    await advance(600 + 8000 + 500)
    expect(out.at(-1)).toMatchObject({ text: 'Hello there friend.', isFinal: true })
    expect(errors).toHaveLength(1)
    p.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  describe('audio output', () => {
    const realAudio = globalThis.Audio
    afterEach(() => {
      globalThis.Audio = realAudio
    })

    function sinkKit(play: () => Promise<void>) {
      const listeners = new Map<string, () => void>()
      globalThis.Audio = class {
        srcObject: unknown
        play = play
        pause() {}
        addEventListener(name: string, cb: () => void) { listeners.set(name, cb) }
      } as unknown as typeof Audio
      const audio = fakeAudio()
      const connections: unknown[] = []
      const raw = audio.raw as unknown as Record<string, unknown>
      raw.createMediaStreamDestination = () => ({ stream: {} })
      const analyser = { fftSize: 8, connect: (to: unknown) => connections.push(to), disconnect() {}, getFloatTimeDomainData: (b: Float32Array) => b.fill(0.1) }
      raw.createAnalyser = () => analyser
      return { audio, connections, listeners }
    }

    it('plays to the destination at once when the audio element refuses to play', async () => {
      const { llm } = fakeLlm(['One two.'], 10)
      const { tts } = fakeTts()
      const kit = sinkKit(() => Promise.reject(new DOMException('blocked', 'NotAllowedError')))
      const p = createPracticeProspect({ llm, tts, audioContext: kit.audio.ctx })
      p.hear('Hi.')
      await advance(1500)
      expect(kit.connections).toContain(kit.audio.raw.destination)
      p.dispose()
    })

    it('plays to the destination when the audio element pauses mid-call', async () => {
      const { llm } = fakeLlm(['One two.'], 10)
      const { tts } = fakeTts()
      const kit = sinkKit(() => Promise.resolve())
      const p = createPracticeProspect({ llm, tts, audioContext: kit.audio.ctx })
      p.hear('Hi.')
      await advance(700)
      expect(kit.connections).not.toContain(kit.audio.raw.destination)
      kit.listeners.get('pause')?.()
      expect(kit.connections).toContain(kit.audio.raw.destination)
      p.dispose()
    })
  })
})

describe('turnModel null', () => {
  it('never starts the Smart-Turn worker, so a removed model is not fetched', () => {
    const workers = vi.fn()
    vi.stubGlobal('Worker', workers)
    const p = createPracticeProspect({ llm: fakeLlm(['Okay.']).llm, vad: async () => async () => 0, turnModel: null })
    p.hearFrame(new Float32Array(512))
    p.dispose()
    vi.unstubAllGlobals()
    expect(workers).not.toHaveBeenCalled()
  })
})
