import { describe, expect, it, vi } from 'vitest'
import { MockTtsEngine } from './mock'
import { PhononEngine, SPEECH_PARAMS, phononFiles, phononVoiceFile, speechText } from './phonon'

async function collect(it: AsyncIterable<Float32Array>) {
  const out: Float32Array[] = []
  for await (const c of it) out.push(c)
  return out
}

describe('MockTtsEngine', () => {
  it('yields 80 ms chunks at 24 kHz scaled to the text length', async () => {
    const tts = new MockTtsEngine(80)
    const chunks = await collect(tts.speak('hello'))
    expect(chunks).toHaveLength(5)
    for (const c of chunks) expect(c).toHaveLength(1920)
  })

  it('yields nothing for empty text', async () => {
    expect(await collect(new MockTtsEngine().speak(''))).toEqual([])
  })

  it('stops mid-stream when aborted', async () => {
    const ac = new AbortController()
    const got: Float32Array[] = []
    for await (const c of new MockTtsEngine().speak('a long sentence that would take many chunks', { signal: ac.signal })) {
      got.push(c)
      if (got.length === 2) ac.abort()
    }
    expect(got).toHaveLength(2)
  })

  it('yields nothing when already aborted', async () => {
    const ac = new AbortController()
    ac.abort()
    expect(await collect(new MockTtsEngine().speak('hello', { signal: ac.signal }))).toEqual([])
  })

  it('reports load progress', async () => {
    const seen: number[] = []
    await new MockTtsEngine().load((p) => seen.push(p))
    expect(seen).toEqual([1])
  })
})

describe('phonon files', () => {
  it('lists the one pinned model with exact sizes, all in one cache bucket', () => {
    const files = phononFiles()
    expect(new Set(files.map((f) => f.id)).size).toBe(files.length)
    expect(files.every((f) => f.url.includes('/resolve/92741c5b07d085ff840e26fea8ce43110b87852f/') && f.bytes > 0)).toBe(true)
  })

  it('finds a catalog voice file, and nothing for an unknown name', () => {
    expect(phononVoiceFile('Delia')?.url).toMatch(/phonon-voices\/resolve\/.+\.safetensors$/)
    expect(phononVoiceFile('Nobody')).toBeUndefined()
  })
})

describe('PhononEngine.speak', () => {
  function engineWith(stream: (...args: unknown[]) => unknown) {
    const engine = new PhononEngine()
    ;(engine as unknown as { tts: unknown }).tts = { voices: [], stream }
    return engine
  }
  const empty = () => ({ done: Promise.resolve({}), cancel() {}, async *[Symbol.asyncIterator]() {} })

  it('passes the same fixed temperature and seed on every request', async () => {
    const stream = vi.fn((..._args: unknown[]) => empty())
    const engine = engineWith(stream)
    await collect(engine.speak('One.'))
    await collect(engine.speak('Two.', { voice: 'Nobody' }))
    expect(stream).toHaveBeenCalledTimes(2)
    for (const [, options] of stream.mock.calls) expect(options).toMatchObject(SPEECH_PARAMS)
  })

  it('reads plain punctuation: no markdown marks, dashes or ellipses', () => {
    expect(speechText('Well\u2026 it is *fine* \u2014 really...  `ok`')).toBe('Well. it is fine, really. ok')
  })
})
