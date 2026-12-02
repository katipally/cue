import { describe, expect, it } from 'vitest'
import { frameRms, rmsToLevel, smoothLevel } from './level'

describe('level', () => {
  it('computes rms', () => {
    expect(frameRms(new Float32Array([1, -1, 1, -1]))).toBe(1)
    expect(frameRms(new Float32Array(0))).toBe(0)
  })

  it('maps dBFS onto 0..1 and clamps', () => {
    expect(rmsToLevel(1)).toBe(1)
    expect(rmsToLevel(0)).toBe(0)
    expect(rmsToLevel(10 ** (-30 / 20))).toBeCloseTo(0.5, 5)
    expect(rmsToLevel(2)).toBe(1)
  })

  it('rises faster than it falls', () => {
    const up = smoothLevel(0, 0.5, 32)
    const down = 1 - smoothLevel(1, 0, 32)
    expect(up).toBeGreaterThan(down)
  })

  it('converges to the target and stays within 0..1', () => {
    let v = 0
    for (let i = 0; i < 100; i++) v = smoothLevel(v, 0.1, 32)
    expect(v).toBeCloseTo(rmsToLevel(0.1), 3)
    for (let i = 0; i < 200; i++) v = smoothLevel(v, 0, 32)
    expect(v).toBeGreaterThanOrEqual(0)
    expect(v).toBeLessThan(0.01)
  })

  it('smooths the same regardless of frame duration', () => {
    const one = smoothLevel(0, 0.3, 64)
    const two = smoothLevel(smoothLevel(0, 0.3, 32), 0.3, 32)
    expect(one).toBeCloseTo(two, 5)
  })
})
