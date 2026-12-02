import { describe, expect, it } from 'vitest'
import { MIN_BURST_MS, NoiseGate, Voiced } from './gate'

const speech = (rms: number, ms = 500) => {
  const v = new Voiced()
  for (let t = 0; t < ms; t += 32) v.add(rms, 32)
  return v
}

describe('Voiced', () => {
  it('averages energy over the voiced time', () => {
    const v = new Voiced()
    v.add(0.1, 32)
    v.add(0.3, 32)
    expect(v.ms).toBe(64)
    expect(v.rms).toBeCloseTo(Math.sqrt((0.01 + 0.09) / 2))
    expect(new Voiced().rms).toBe(0)
  })
})

describe('NoiseGate', () => {
  const room = (level: number) => {
    const g = new NoiseGate()
    for (let i = 0; i < 50; i++) g.ambient(level)
    return g
  }

  it('admits speech well above the ambient floor', () => {
    expect(room(0.01).admits(speech(0.1))).toBe(true)
  })

  it('drops a segment whose energy is within the margin of the floor', () => {
    expect(room(0.04).admits(speech(0.06))).toBe(false)
  })

  it('drops a segment that is quiet in absolute terms even in a silent room', () => {
    expect(room(0).admits(speech(0.002))).toBe(false)
    expect(room(0).admits(speech(0.02))).toBe(true)
  })

  it('ignores bursts shorter than the minimum', () => {
    expect(room(0).admits(speech(0.3, MIN_BURST_MS - 40))).toBe(false)
    expect(room(0).admits(speech(0.3, MIN_BURST_MS + 40))).toBe(true)
  })

  it('follows a quieter room down quickly and a louder one up slowly', () => {
    const g = room(0.04)
    for (let i = 0; i < 10; i++) g.ambient(0.005)
    expect(g.floor).toBeLessThan(0.01)
    const h = room(0.005)
    for (let i = 0; i < 10; i++) h.ambient(0.05)
    expect(h.floor).toBeLessThan(0.01)
  })

  it('has no floor before it has heard anything', () => {
    expect(new NoiseGate().floor).toBe(0)
  })
})
