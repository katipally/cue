/** Speech shorter than this is a click, cough or bump, whatever the VAD thought. */
export const MIN_BURST_MS = 150
/** How far the prospect's own output level (0..1) lifts the speech bar of the rep's mic, since its echo reads as speech. */
export const ECHO_GAIN = 0.6
// Speech must stand this far above the ambient floor (about 8 dB) ...
const FLOOR_MARGIN = 2.5
// ... and above this level (about -48 dBFS) even in a silent room, where the floor is near zero.
const MIN_RMS = 0.004
// The floor drops quickly when a room goes quiet and climbs slowly, so a long vowel never becomes "ambient".
const FALL = 0.2
const RISE = 0.01

/** Speech energy of the frames the VAD called speech in one segment. */
export class Voiced {
  ms = 0
  private sumSq = 0

  add(rms: number, frameMs: number): void {
    this.ms += frameMs
    this.sumSq += rms * rms * frameMs
  }

  get rms(): number {
    return this.ms ? Math.sqrt(this.sumSq / this.ms) : 0
  }
}

/** Tracks the ambient level from the frames between speech, and decides whether a segment rose clearly above it. O(1) per frame. */
export class NoiseGate {
  private level?: number

  get floor(): number {
    return this.level ?? 0
  }

  /** A frame the VAD called non-speech. */
  ambient(rms: number): void {
    this.level = this.level === undefined ? rms : this.level + (rms - this.level) * (rms < this.level ? FALL : RISE)
  }

  admits({ ms, rms }: Voiced): boolean {
    return ms >= MIN_BURST_MS && rms >= Math.max(MIN_RMS, this.floor * FLOOR_MARGIN)
  }
}
