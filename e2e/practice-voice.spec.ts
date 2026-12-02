import { expect, test } from "@playwright/test"
import { fakeMicPlaying, BUYER_ID, SPOKEN } from "./fake-mic"

// The objection, a pause long enough for the reply to start, then the rep speaks again over it.
test.use(fakeMicPlaying("barge-in.wav"))
test.setTimeout(180_000)

interface Playback {
  starts: { at: number; seconds: number; rms: number }[]
  /** stop() calls on a node that had not finished playing, which is what barge-in does. */
  cuts: number[]
}
declare global {
  interface Window {
    __playback: Playback
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const log: Playback = (window.__playback = { starts: [], cuts: [] })
    const done = new WeakSet<AudioBufferSourceNode>()
    const { start, stop } = AudioBufferSourceNode.prototype
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...args) {
      const samples = this.buffer?.getChannelData(0) ?? new Float32Array()
      const rms = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / (samples.length || 1))
      log.starts.push({ at: performance.now(), seconds: this.buffer?.duration ?? 0, rms })
      this.addEventListener("ended", () => done.add(this))
      return start.apply(this, args)
    }
    AudioBufferSourceNode.prototype.stop = function (this: AudioBufferSourceNode, ...args) {
      if (!done.has(this)) log.cuts.push(performance.now())
      return stop.apply(this, args)
    }
  })
})

test("practice call speaks the prospect reply with the real Phonon voice", async ({ page }) => {
  await page.goto(`/live?mode=practice&dev=1&stt=real&tts=real&bot=${BUYER_ID}`)

  const start = page.getByRole("button", { name: "Start call" })
  await expect(start).toBeEnabled({ timeout: 120_000 })
  await expect(page.getByRole("heading", { name: "The speech model did not load" })).toBeHidden()
  await start.click()

  const transcript = page.getByRole("log", { name: "Conversation" })
  await expect(transcript.getByText(SPOKEN).first()).toBeVisible({ timeout: 30_000 })
  await expect(transcript.getByText(/integration is my main worry/)).toBeVisible({ timeout: 30_000 })

  const spokenSeconds = () => page.evaluate(() => window.__playback.starts.reduce((sum, s) => sum + s.seconds, 0))
  await expect.poll(spokenSeconds, { timeout: 60_000 }).toBeGreaterThan(1)
  const { starts } = await page.evaluate(() => window.__playback)
  expect(Math.max(...starts.map((s) => s.rms))).toBeGreaterThan(0.01)
})

test("the rep speaking over the prospect cuts the reply audio", async ({ page }) => {
  await page.goto(`/live?mode=practice&dev=1&stt=real&tts=real&bot=${BUYER_ID}`)
  const start = page.getByRole("button", { name: "Start call" })
  await expect(start).toBeEnabled({ timeout: 120_000 })
  await start.click()

  await expect.poll(() => page.evaluate(() => window.__playback.starts.length), { timeout: 60_000 }).toBeGreaterThan(0)
  await expect.poll(() => page.evaluate(() => window.__playback.cuts.length), { timeout: 30_000 }).toBeGreaterThan(0)
  const { starts, cuts } = await page.evaluate(() => window.__playback)
  expect(cuts[0]).toBeGreaterThan(starts[0].at)
})
