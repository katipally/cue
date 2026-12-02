import type { Frame } from '../types'

/** The last `size` mic frames, so speech the VAD only recognised a few frames in is still transcribed from its true start. push is O(1); drain is O(samples held). */
export class FrameRing {
  private frames: (Frame | undefined)[]
  private next = 0
  private count = 0

  constructor(size: number) {
    this.frames = new Array(size)
  }

  get size(): number {
    return this.count
  }

  push(frame: Frame): void {
    this.frames[this.next] = frame
    this.next = (this.next + 1) % this.frames.length
    this.count = Math.min(this.count + 1, this.frames.length)
  }

  /** Every held frame, oldest first, as one array; the ring is left empty. */
  drain(): Float32Array {
    const n = this.frames.length
    const held: Frame[] = []
    for (let i = this.count; i > 0; i--) held.push(this.frames[(this.next - i + n) % n]!)
    this.clear()
    return concat(held)
  }

  clear(): void {
    this.frames.fill(undefined)
    this.count = 0
  }
}

export function concat(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
