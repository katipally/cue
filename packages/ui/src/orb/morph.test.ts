import { describe, expect, it } from 'vitest'
import { BloopState } from './bloop/types'
import { createMorph, enterState, MORPH_SECONDS, morphProgress, morphWeights, smoothLevel, splitBands } from './morph'

describe('morphProgress', () => {
  it('runs 0 to 1 monotonically without overshoot', () => {
    let prev = 0
    for (let i = 0; i <= 100; i++) {
      const p = morphProgress((i / 100) * MORPH_SECONDS)
      expect(p).toBeGreaterThanOrEqual(prev)
      expect(p).toBeLessThanOrEqual(1)
      prev = p
    }
    expect(morphProgress(0)).toBe(0)
    expect(morphProgress(MORPH_SECONDS)).toBe(1)
    expect(morphProgress(10)).toBe(1)
  })

  it('is instant for a zero duration', () => {
    expect(morphProgress(0, 0)).toBe(1)
  })
})

describe('enterState', () => {
  it('records prevState and changedAt, and keeps the same object when the state is unchanged', () => {
    const m = createMorph(BloopState.idle, 1)
    expect(enterState(m, BloopState.idle, 2)).toBe(m)
    const next = enterState(m, BloopState.think, 5)
    expect(next).toMatchObject({ state: BloopState.think, prevState: BloopState.idle, changedAt: 5 })
    expect(next.entered[2]).toBe(5)
    expect(next.entered[0]).toBe(1)
  })

  it('covers all 12 transitions: starts at the old pose, ends at the new one, always sums to 1', () => {
    const all = Object.values(BloopState)
    for (const a of all)
      for (const b of all) {
        if (a === b) continue
        const m = enterState(createMorph(a, 0), b, 10)
        expect(morphWeights(m, 10)).toEqual(createMorph(a, 0).from)
        expect(morphWeights(m, 10 + MORPH_SECONDS)).toEqual(createMorph(b, 0).from)
        const mid = morphWeights(m, 10.2)
        expect(mid.reduce((s, w) => s + w, 0)).toBeCloseTo(1)
        expect(mid.every((w) => w >= 0 && w <= 1)).toBe(true)
      }
  })

  it('continues from the current blend when interrupted instead of snapping', () => {
    const m = enterState(createMorph(BloopState.idle, 0), BloopState.speak, 0)
    const before = morphWeights(m, 0.2)
    const interrupted = enterState(m, BloopState.think, 0.2)
    expect(morphWeights(interrupted, 0.2)).toEqual(before)
  })
})

describe('smoothLevel', () => {
  it('rises faster than it falls', () => {
    expect(smoothLevel(0, 1, 0.016)).toBeGreaterThan(1 - smoothLevel(1, 0, 0.016))
  })

  it('reaches the same value over one second at any frame rate', () => {
    const run = (dt: number) => {
      let v = 0
      for (let i = 0; i < 1 / dt; i++) v = smoothLevel(v, 1, dt)
      return v
    }
    expect(run(1 / 30)).toBeCloseTo(run(1 / 120), 3)
  })
})

describe('splitBands', () => {
  it('passes the level through as the overall band and clamps it', () => {
    expect(splitBands(0.5, 0)[0]).toBe(0.5)
    expect(splitBands(3, 0)[0]).toBe(1)
    expect(splitBands(-1, 0)[0]).toBe(0)
  })

  it('splits into bands that differ and stay in 0..1', () => {
    const [, low, mid, high] = splitBands(0.8, 1.3)
    expect(new Set([low, mid, high]).size).toBe(3)
    for (const b of [low, mid, high]) expect(b).toBeGreaterThanOrEqual(0)
    for (const b of [low, mid, high]) expect(b).toBeLessThanOrEqual(1)
  })

  it('keeps moving when the level is zero', () => {
    const bands = (t: number) => splitBands(0, t).slice(1)
    expect(bands(0.4)).not.toEqual(bands(1.1))
    expect(Math.max(...bands(1.1))).toBeGreaterThan(0)
  })
})
