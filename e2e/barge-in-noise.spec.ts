import { chromium, expect, type Page, test } from "@playwright/test"
import { fakeMicPlaying, BUYER_ID } from "./fake-mic"

test.setTimeout(180_000)

declare global {
  interface Window {
    __playback: { starts: number[]; cuts: number[] }
  }
}

// Counts stop() on audio nodes that had not finished, which is what a barge-in does to the prospect.
function countCuts() {
  const log = (window.__playback = { starts: [] as number[], cuts: [] as number[] })
  const done = new WeakSet<AudioBufferSourceNode>()
  const { start, stop } = AudioBufferSourceNode.prototype
  AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...args) {
    log.starts.push(performance.now())
    this.addEventListener("ended", () => done.add(this))
    return start.apply(this, args)
  }
  AudioBufferSourceNode.prototype.stop = function (this: AudioBufferSourceNode, ...args) {
    if (!done.has(this)) log.cuts.push(performance.now())
    return stop.apply(this, args)
  }
}

/** A practice call whose microphone plays `wav` once; the prospect has started speaking when this returns. */
async function callHearing(wav: string, run: (page: Page) => Promise<void>) {
  const { permissions, launchOptions } = fakeMicPlaying(wav)
  const browser = await chromium.launch(launchOptions)
  try {
    const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, permissions })
    const page = await context.newPage()
    const vadErrors: string[] = []
    page.on("console", (m) => m.text().includes("barge-in VAD") && vadErrors.push(m.text()))
    await page.addInitScript(countCuts)
    await page.goto(`/live?mode=practice&dev=1&stt=real&tts=real&bot=${BUYER_ID}`)
    const start = page.getByRole("button", { name: "Start call" })
    await expect(start).toBeEnabled({ timeout: 120_000 })
    await start.click()
    await expect.poll(() => page.evaluate(() => window.__playback.starts.length), { timeout: 60_000 }).toBeGreaterThan(0)
    await run(page)
    expect(vadErrors).toEqual([])
  } finally {
    await browser.close()
  }
}

test("breathing, air and keyboard taps never cut the prospect off", async () => {
  await callHearing("noise.wav", async (page) => {
    await page.waitForTimeout(12_000)
    expect(await page.evaluate(() => window.__playback.cuts)).toEqual([])
  })
})

test("the rep talking over the prospect cuts it", async () => {
  await callHearing("barge-in.wav", async (page) => {
    await expect.poll(() => page.evaluate(() => window.__playback.cuts.length), { timeout: 30_000 }).toBeGreaterThan(0)
  })
})
