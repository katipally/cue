import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { CAPTURE_PROCESSOR, CAPTURE_WORKLET_SOURCE, type CaptureMessage } from './capture-worklet'

/** Evaluates the shipped worklet string against minimal AudioWorklet globals. */
function loadProcessor(sampleRate: number) {
  const posted: CaptureMessage[] = []
  const scope: Record<string, unknown> = {
    sampleRate,
    currentTime: 0,
    Math,
    Float32Array,
    AudioWorkletProcessor: class {
      port = { postMessage: (m: CaptureMessage) => posted.push(m) }
    },
    registerProcessor(name: string, ctor: new () => { process(i: Float32Array[][]): boolean }) {
      scope.registered = { name, ctor }
    },
  }
  runInNewContext(CAPTURE_WORKLET_SOURCE, scope)
  const { name, ctor } = scope.registered as { name: string; ctor: new () => { process(i: Float32Array[][]): boolean } }
  const proc = new ctor()
  return {
    name,
    posted,
    proc,
    /** Feeds channels in 128-sample blocks, advancing currentTime like the audio thread. */
    run(channels: Float32Array[], block = 128) {
      for (let i = 0; i < channels[0]!.length; i += block) {
        scope.currentTime = i / sampleRate
        proc.process([channels.map((c) => c.subarray(i, i + block))])
      }
    },
  }
}

function sine(freq: number, rate: number, seconds: number, amp = 0.5) {
  return Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / rate))
}

function concat(msgs: CaptureMessage[]) {
  const out = new Float32Array(msgs.length * 512)
  for (const [i, m] of msgs.entries()) out.set(m.frame, i * 512)
  return out
}

/** Single-bin DFT magnitude (amplitude units). */
function amplitudeAt(x: Float32Array, freq: number, rate: number) {
  let re = 0
  let im = 0
  for (let i = 0; i < x.length; i++) {
    re += x[i]! * Math.cos((2 * Math.PI * freq * i) / rate)
    im -= x[i]! * Math.sin((2 * Math.PI * freq * i) / rate)
  }
  return (2 * Math.hypot(re, im)) / x.length
}

describe('capture worklet', () => {
  it('registers under the exported name', () => {
    expect(loadProcessor(48000).name).toBe(CAPTURE_PROCESSOR)
  })

  it.each([48000, 44100, 24000, 16000, 8000])('keeps a 1 kHz tone at %i Hz input and yields the expected length', (rate) => {
    const w = loadProcessor(rate)
    const seconds = 2
    w.run([sine(1000, rate, seconds)])
    const out = concat(w.posted)
    expect(Math.abs(out.length - 16000 * seconds)).toBeLessThanOrEqual(512 + 16)
    const steady = out.subarray(2048)
    expect(amplitudeAt(steady, 1000, 16000)).toBeCloseTo(0.5, 1)
    expect(amplitudeAt(steady, 3000, 16000)).toBeLessThan(0.01)
  })

  it('removes content above the 8 kHz output Nyquist instead of aliasing it', () => {
    const w = loadProcessor(48000)
    w.run([sine(12000, 48000, 1)])
    const out = concat(w.posted).subarray(2048)
    // 12 kHz would fold to 4 kHz at 16 kHz if it were not low-passed.
    expect(amplitudeAt(out, 4000, 16000)).toBeLessThan(0.01)
  })

  it('is seamless across block boundaries regardless of block size', () => {
    const input = sine(700, 48000, 1)
    const a = loadProcessor(48000)
    const b = loadProcessor(48000)
    a.run([input], 128)
    b.run([input], 480)
    const [x, y] = [concat(a.posted), concat(b.posted)]
    const n = Math.min(x.length, y.length)
    expect(n).toBeGreaterThan(10000)
    for (let i = 0; i < n; i++) expect(x[i]).toBeCloseTo(y[i]!, 5)
  })

  it('posts 512-sample frames with timestamps spaced 32 ms apart', () => {
    const w = loadProcessor(48000)
    w.run([sine(440, 48000, 1)])
    expect(w.posted.length).toBeGreaterThan(20)
    for (const m of w.posted) expect(m.frame).toHaveLength(512)
    for (let i = 1; i < w.posted.length; i++) expect(w.posted[i]!.t - w.posted[i - 1]!.t).toBeCloseTo(0.032, 6)
    expect(w.posted[0]!.t).toBe(0)
  })

  it('downmixes by averaging channels, so a silent left channel does not mute the mic', () => {
    const w = loadProcessor(16000)
    const right = sine(500, 16000, 1, 0.8)
    w.run([new Float32Array(right.length), right])
    const out = concat(w.posted).subarray(1024)
    expect(amplitudeAt(out, 500, 16000)).toBeCloseTo(0.4, 1)
  })

  it('reports frame RMS', () => {
    const w = loadProcessor(16000)
    w.run([sine(500, 16000, 1, 1)])
    expect(w.posted.at(-1)!.rms).toBeCloseTo(Math.SQRT1_2, 1)
  })

  it('keeps the timeline running through blocks with no input channels', () => {
    const w = loadProcessor(16000)
    for (let i = 0; i < 400; i++) w.proc.process([[]])
    // The last frame waits on the filter's look-ahead of a few samples.
    expect(w.posted.length).toBeGreaterThanOrEqual(99)
    expect(w.posted.every((m) => m.rms === 0)).toBe(true)
  })
})
