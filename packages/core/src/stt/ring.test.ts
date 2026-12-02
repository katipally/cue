import { describe, expect, it } from 'vitest'
import { concat, FrameRing } from './ring'

const frame = (v: number) => new Float32Array([v, v])

describe('FrameRing', () => {
  it('drains held frames oldest first and empties', () => {
    const r = new FrameRing(3)
    r.push(frame(1))
    r.push(frame(2))
    expect(r.size).toBe(2)
    expect([...r.drain()]).toEqual([1, 1, 2, 2])
    expect(r.size).toBe(0)
    expect(r.drain()).toHaveLength(0)
  })

  it('keeps only the last `size` frames, so the first word is the oldest kept', () => {
    const r = new FrameRing(3)
    for (let i = 1; i <= 5; i++) r.push(frame(i))
    expect(r.size).toBe(3)
    expect([...r.drain()]).toEqual([3, 3, 4, 4, 5, 5])
  })

  it('refills after a drain', () => {
    const r = new FrameRing(2)
    r.push(frame(1))
    r.drain()
    r.push(frame(2))
    expect([...r.drain()]).toEqual([2, 2])
  })
})

describe('concat', () => {
  it('joins parts of different lengths', () => {
    expect([...concat([new Float32Array([1]), new Float32Array([2, 3])])]).toEqual([1, 2, 3])
  })
})
