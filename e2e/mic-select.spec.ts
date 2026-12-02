import { expect, test } from "@playwright/test"
import { fakeMic } from "./fake-mic"

test.use(fakeMic)
test.setTimeout(120_000)

test("the microphone chosen in Settings is the one a practice call opens", async ({ page }) => {
  // In-memory services last for one page load, so every step after this one navigates inside the app.
  await page.goto("/settings?tab=audio&dev=1")
  const picker = page.getByRole("combobox", { name: "Microphone" })
  await expect(picker).toBeEnabled({ timeout: 30_000 })
  await picker.click()

  const options = page.getByRole("option")
  await expect(options.nth(1)).toBeVisible()
  const labels = (await options.allTextContents()).slice(1)
  expect(labels.length, "Chromium's fake devices should offer more than one microphone").toBeGreaterThan(1)

  const chosen = labels.at(-1)!
  await page.getByRole("option", { name: chosen, exact: true }).click()
  await expect(picker).toContainText(chosen)

  const chosenId = await page.evaluate(async (label) => {
    const devices = await navigator.mediaDevices.enumerateDevices()
    return devices.find((d) => d.kind === "audioinput" && d.label === label)?.deviceId
  }, chosen)
  expect(chosenId).toBeTruthy()
  expect(chosenId).not.toBe("default")

  await page.evaluate(() => (window as unknown as { next: { router: { push(href: string): void } } }).next.router.push("/live?mode=practice"))
  await expect(page.getByRole("combobox", { name: "Microphone" })).toContainText(chosen, { timeout: 30_000 })

  const start = page.getByRole("button", { name: "Start call" })
  await expect(start).toBeEnabled({ timeout: 60_000 })
  await start.click()

  const active = page.getByTestId("active-mic")
  await expect(active).toHaveAttribute("data-device-id", chosenId!, { timeout: 30_000 })
  await expect(active).toHaveText(new RegExp(chosen))
})
