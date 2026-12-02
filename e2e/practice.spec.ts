import { expect, test } from "@playwright/test"
import { fakeMic, BUYER_ID, SPOKEN } from "./fake-mic"

test.use(fakeMic)
test.setTimeout(120_000)

test("practice call: bot pick, rep speech, prospect reply and cue", async ({ page }) => {
  await page.goto(`/live?mode=practice&dev=1&stt=real&bot=${BUYER_ID}`)

  const start = page.getByRole("button", { name: "Start call" })
  await expect(start).toBeEnabled({ timeout: 60_000 })
  await expect(page.getByRole("heading", { name: "Marcus" })).toBeVisible()
  await start.click()

  const transcript = page.getByRole("log", { name: "Conversation" })
  await expect(transcript.getByText(SPOKEN).first()).toBeVisible({ timeout: 30_000 })
  await expect(transcript.getByText(/integration is my main worry/)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole("region", { name: "Call" }).getByRole("article", { name: /Anchor on the cost of waiting/ })).toBeVisible()

  await page.getByRole("button", { name: "End call" }).click()
  await expect(page).toHaveURL(/\/post\?id=/)
})
