import { afterEach, describe, expect, it, vi } from 'vitest'
import { detectCapabilities } from './capabilities'
import { byteProgress, Emitter } from './util'

describe('detectCapabilities', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reports node as a simd-capable, non-browser environment', async () => {
    const caps = await detectCapabilities()
    expect(caps.simd).toBe(true)
    expect(caps).toMatchObject({ webgpu: false, threads: false, displayAudio: false, documentPip: false })
  })

  it('enables display audio from getDisplayMedia alone, even when userAgentData brands are empty', async () => {
    vi.stubGlobal('navigator', { userAgentData: { brands: [], mobile: false }, mediaDevices: { getDisplayMedia: () => {} } })
    expect((await detectCapabilities()).displayAudio).toBe(true)
  })
})

describe('byteProgress', () => {
  it('aggregates bytes across files and ignores unknown totals', () => {
    const seen: number[] = []
    const report = byteProgress((p) => seen.push(p))
    report('a', 50, 100)
    report('b', 0, null)
    report('b', 100, 100)
    report('a', 100, 100)
    expect(seen).toEqual([0.5, 0.75, 1])
  })
})

describe('Emitter', () => {
  it('unsubscribes and clears', () => {
    const e = new Emitter<[number]>()
    const seen: number[] = []
    const off = e.on((n) => seen.push(n))
    e.emit(1)
    off()
    e.emit(2)
    e.on((n) => seen.push(n))
    e.clear()
    e.emit(3)
    expect(seen).toEqual([1])
  })
})
