import { expect, test } from "@playwright/test"
import { fakeMic, SPOKEN } from "./fake-mic"

test.use(fakeMic)
test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  // A video-only share, which is what choosing a tab without ticking "Share tab audio" produces.
  await page.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => document.createElement("canvas").captureStream()
  })
})

test("live call: guided tab-audio state, mic-only start, transcript and cue from real speech", async ({ page }) => {
  await page.goto("/live?mode=live&dev=1&stt=real")

  const start = page.getByRole("button", { name: "Start call" })
  await expect(start).toBeEnabled({ timeout: 60_000 })

  await page.getByRole("button", { name: "Share tab or screen" }).click()
  await page.getByRole("menuitem", { name: /Tab \(recommended\)/ }).click()
  await expect(page.getByRole("heading", { name: "No tab audio was shared" })).toBeVisible()
  await page.getByRole("button", { name: "Continue with mic only" }).click()

  await start.click()
  const coaching = page.getByRole("region", { name: "Call" })
  await expect(coaching.getByRole("button", { name: "Share tab or screen" })).toBeVisible()
  await expect(coaching.getByRole("link", { name: "Practice with an AI buyer" })).toHaveAttribute("href", "/live?mode=practice")
  await expect(page.getByRole("log", { name: "Conversation" }).getByText(SPOKEN).first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole("article", { name: /Anchor on the cost of waiting/ })).toBeVisible({ timeout: 30_000 })

  await page.getByRole("button", { name: "End call" }).click()
  await expect(page).toHaveURL(/\/post\?id=/)
})
