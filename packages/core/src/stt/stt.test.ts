import { describe, expect, it } from 'vitest'
import { MockSttEngine } from './mock'
import type { SttFinal } from '../types'

describe('MockSttEngine', () => {
  it('delivers partials then the final to streams of that speaker only', async () => {
    const mock = new MockSttEngine()
    await mock.load()
    const rep = mock.createStream('rep')
    const prospect = mock.createStream('prospect')
    const repEvents: string[] = []
    const prospectEvents: string[] = []
    rep.onPartial((t) => repEvents.push(`p:${t}`))
    rep.onFinal((f) => repEvents.push(`f:${f.text}`))
    prospect.onFinal((f) => prospectEvents.push(f.text))

    mock.feed('rep', 'hello there', { partials: ['hel', 'hello'] })
    expect(repEvents).toEqual(['p:hel', 'p:hello', 'f:hello there'])
    expect(prospectEvents).toEqual([])
  })

  it('applies timings over defaults and ignores pushed audio', async () => {
    const mock = new MockSttEngine()
    const s = mock.createStream('prospect')
    const finals: SttFinal[] = []
    s.onFinal((f) => finals.push(f))
    s.push(new Float32Array(512), 0)
    mock.feed('prospect', 'price?', { tStart: 100, tEnd: 900, vadMs: 300, sttMs: 80 })
    expect(finals).toEqual([{ text: 'price?', tStart: 100, tEnd: 900, vadMs: 300, sttMs: 80 }])
  })

  it('dedupes repeated partials and stops delivering after unsubscribe or close', () => {
    const mock = new MockSttEngine()
    const s = mock.createStream('rep')
    const seen: string[] = []
    const off = s.onPartial((t) => seen.push(t))
    mock.feed('rep', 'a b', { partials: ['a', 'a', 'a b'] })
    expect(seen).toEqual(['a', 'a b'])
    off()
    mock.feed('rep', 'c', { partials: ['c'] })
    expect(seen).toHaveLength(2)

    const finals: string[] = []
    s.onFinal((f) => finals.push(f.text))
    s.close()
    mock.feed('rep', 'after close')
    expect(finals).toEqual([])
  })
})
