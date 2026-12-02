// Writes e2e/fixtures/noise.wav: breath and air puffs on the mic plus keyboard taps, no speech.
// Deterministic (seeded), so rerunning it reproduces the committed file. Usage: node scripts/gen-noise-fixture.mjs
import { writeFileSync } from "node:fs"

const RATE = 16000
const SECONDS = 40
const out = new Float32Array(RATE * SECONDS)

let seed = 7
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1

// Air on a mic is low-passed noise with a slow swell: one-pole filter, 2.4 s breath cycle.
let lp = 0
for (let i = 0; i < out.length; i++) {
  const t = i / RATE
  if (t < 1) continue
  lp += 0.08 * (rand() - lp)
  const swell = Math.max(0, Math.sin((2 * Math.PI * (t - 1)) / 2.4)) ** 2
  out[i] += lp * 3 * swell * 0.5
}

// Keyboard taps: a 4 ms click, then 25 ms of decaying band noise.
const tap = (at, gain) => {
  let hp = 0
  for (let n = 0; n < 0.03 * RATE; n++) {
    const x = rand()
    hp = x - hp * 0.5
    out[Math.floor(at * RATE) + n] += hp * gain * Math.exp(-n / (0.006 * RATE))
  }
}
for (let t = 2; t < SECONDS - 1; t += 0.5 + ((t * 7) % 1) * 0.6) tap(t, 0.5)

const pcm = Buffer.alloc(44 + out.length * 2)
pcm.write("RIFF", 0)
pcm.writeUInt32LE(36 + out.length * 2, 4)
pcm.write("WAVEfmt ", 8)
pcm.writeUInt32LE(16, 16)
pcm.writeUInt16LE(1, 20)
pcm.writeUInt16LE(1, 22)
pcm.writeUInt32LE(RATE, 24)
pcm.writeUInt32LE(RATE * 2, 28)
pcm.writeUInt16LE(2, 32)
pcm.writeUInt16LE(16, 34)
pcm.write("data", 36)
pcm.writeUInt32LE(out.length * 2, 40)
for (const [i, v] of out.entries()) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2)
writeFileSync(new URL("../e2e/fixtures/noise.wav", import.meta.url), pcm)
