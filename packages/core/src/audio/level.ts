const FLOOR_DB = -60
const ATTACK_MS = 30
const RELEASE_MS = 250

export function frameRms(frame: Float32Array): number {
  let sum = 0
  for (const s of frame) sum += s * s
  return Math.sqrt(sum / (frame.length || 1))
}

/** Maps -60..0 dBFS onto 0..1. */
export function rmsToLevel(rms: number): number {
  return Math.min(1, Math.max(0, (20 * Math.log10(rms || 1e-9) - FLOOR_DB) / -FLOOR_DB))
}

/** One-pole smoother that rises fast and falls slowly, independent of frame duration. */
export function smoothLevel(prev: number, rms: number, dtMs: number): number {
  const target = rmsToLevel(rms)
  const tau = target > prev ? ATTACK_MS : RELEASE_MS
  return prev + (target - prev) * (1 - Math.exp(-dtMs / tau))
}
