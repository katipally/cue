import type { TtsEngine } from '../types'

const CHUNK_MS = 80

/** Yields a quiet tone in 80 ms chunks, `msPerChar` of audio per character, so playback and abort paths can be tested. */
export class MockTtsEngine implements TtsEngine {
  readonly sampleRate = 24000
  constructor(private msPerChar = 60) {}

  async load(onProgress?: (p: number) => void): Promise<void> {
    onProgress?.(1)
  }

  async *speak(text: string, opts: { voice?: string; signal?: AbortSignal } = {}): AsyncIterable<Float32Array> {
    const chunkLen = Math.round((this.sampleRate * CHUNK_MS) / 1000)
    const chunks = Math.ceil((text.length * this.msPerChar) / CHUNK_MS)
    for (let c = 0; c < chunks; c++) {
      // A macrotask yield lets an abort that lands between chunks take effect before the next one.
      await new Promise((r) => setTimeout(r, 0))
      if (opts.signal?.aborted) return
      yield Float32Array.from({ length: chunkLen }, (_, i) => 0.05 * Math.sin((2 * Math.PI * 220 * (c * chunkLen + i)) / this.sampleRate))
    }
  }
}
