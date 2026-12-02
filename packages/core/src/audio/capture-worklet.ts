export const CAPTURE_PROCESSOR = 'cue-capture'

/**
 * Runs inside the AudioWorkletGlobalScope, so it is a string rather than an import.
 * Resampling evaluates a Hann-windowed sinc at each output position, so downsampling is
 * low-passed (no aliasing) and any context rate works. Input history is kept across blocks.
 */
export const CAPTURE_WORKLET_SOURCE = /* js */ `
const OUT_RATE = 16000
const FRAME = 512
const LOBES = 8

class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.step = sampleRate / OUT_RATE
    this.cutoff = Math.min(1, 1 / this.step)
    this.half = Math.ceil(LOBES / this.cutoff)
    this.buf = new Float32Array(2048)
    this.base = 0
    this.len = 0
    this.outIdx = 0
    this.origin = null
    this.frame = new Float32Array(FRAME)
    this.n = 0
    this.frameStart = 0
  }

  process(inputs) {
    if (this.origin === null) this.origin = currentTime
    const chans = inputs[0] || []
    const size = chans.length ? chans[0].length : 128
    this.append(chans, size)
    this.resample()
    return true
  }

  append(chans, size) {
    if (this.len + size > this.buf.length) {
      const grown = new Float32Array(Math.max(this.buf.length * 2, this.len + size))
      grown.set(this.buf.subarray(0, this.len))
      this.buf = grown
    }
    for (let i = 0; i < size; i++) {
      let s = 0
      for (let c = 0; c < chans.length; c++) s += chans[c][i]
      this.buf[this.len + i] = chans.length ? s / chans.length : 0
    }
    this.len += size
  }

  resample() {
    const { step, cutoff, half } = this
    for (;;) {
      const pos = this.outIdx * step
      const lo = Math.ceil(pos - half)
      const hi = Math.floor(pos + half)
      if (hi >= this.base + this.len) break
      let acc = 0
      let wsum = 0
      for (let i = lo; i <= hi; i++) {
        const x = i - pos
        const a = Math.PI * x * cutoff
        const w = (x === 0 ? 1 : Math.sin(a) / a) * (0.5 + 0.5 * Math.cos((Math.PI * x) / (half + 1)))
        wsum += w
        const j = i - this.base
        if (j >= 0) acc += w * this.buf[j]
      }
      this.emit(acc / wsum)
      this.outIdx++
    }
    const drop = Math.floor(this.outIdx * step) - half - this.base
    if (drop > 0) {
      this.buf.copyWithin(0, drop, this.len)
      this.len -= drop
      this.base += drop
    }
  }

  emit(sample) {
    this.frame[this.n++] = sample
    if (this.n < FRAME) return
    let sum = 0
    for (let i = 0; i < FRAME; i++) sum += this.frame[i] * this.frame[i]
    const t = this.origin + (this.frameStart * this.step) / sampleRate
    const frame = this.frame
    this.port.postMessage({ frame, t, rms: Math.sqrt(sum / FRAME) }, [frame.buffer])
    this.frame = new Float32Array(FRAME)
    this.n = 0
    this.frameStart = this.outIdx + 1
  }
}

registerProcessor('${CAPTURE_PROCESSOR}', CaptureProcessor)
`

export interface CaptureMessage {
  frame: Float32Array
  /** AudioContext time in seconds of the frame's first sample. */
  t: number
  rms: number
}
