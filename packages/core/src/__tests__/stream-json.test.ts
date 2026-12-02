import { describe, expect, it } from 'vitest'
import { PartialJson } from '../cue/stream-json'

const feed = (text: string, size: number) => {
  const p = new PartialJson()
  const seen: string[][] = []
  for (let i = 0; i < text.length; i += size) {
    p.push(text.slice(i, i + size))
    seen.push(Object.keys(p.fields))
  }
  return { p, seen }
}

const SAMPLE = '{"type":"objection","source":{"doc":"a.md","chunk":"a-1"},"title":"Offer the pilot","say":"Run a \\"pilot\\", {first}.","why":"Proof, then price.","meddpicc":["pain","champion"],"n":12}'

describe('PartialJson', () => {
  it.each([1, 3, 7, 1000])('parses the full object at chunk size %i', (size) => {
    const { p } = feed(SAMPLE, size)
    expect(p.fields).toEqual(JSON.parse(SAMPLE))
    expect(p.done).toBe(true)
  })

  it('exposes fields as soon as each value completes', () => {
    const { seen } = feed(SAMPLE, 1)
    const firstWith = (key: string) => seen.findIndex((keys) => keys.includes(key))
    expect(firstWith('title')).toBeLessThan(firstWith('say'))
    expect(firstWith('say')).toBeLessThan(firstWith('why'))
    expect(firstWith('say')).toBeLessThan(SAMPLE.indexOf('"why"'))
    expect(firstWith('meddpicc')).toBeLessThan(SAMPLE.length - 1)
  })

  it('does not expose a string before its closing quote', () => {
    const p = new PartialJson()
    p.push('{"title":"Offer the pil')
    expect(p.fields).toEqual({})
    p.push('ot","say":"x')
    expect(p.fields).toEqual({ title: 'Offer the pilot' })
  })

  it('ignores prose and code fences around the object', () => {
    const p = new PartialJson()
    p.push('```json\n{"title":"A","say":"B"}\n```')
    expect(p.fields).toEqual({ title: 'A', say: 'B' })
    expect(p.done).toBe(true)
  })

  it('commits trailing scalars and nested objects without a trailing comma', () => {
    const p = new PartialJson()
    p.push('{"a":1,"b":{"c":[1,2,{"d":"}"}]},"e":true}')
    expect(p.fields).toEqual({ a: 1, b: { c: [1, 2, { d: '}' }] }, e: true })
  })

  it('leaves a truncated stream unfinished', () => {
    const p = new PartialJson()
    p.push('{"title":"A","say":"B","why":"cut of')
    expect(p.done).toBe(false)
    expect(p.fields).toEqual({ title: 'A', say: 'B' })
  })
})
