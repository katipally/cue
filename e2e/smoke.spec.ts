import { expect, test } from "@playwright/test"

test("the first screen lists the bots and starting one opens the call setup", async ({ page }) => {
  await page.goto("/")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bots")
  await page.getByRole("link", { name: /Talk to Theo/ }).click()
  await expect(page).toHaveURL(/\/live\?mode=practice&bot=cue-coach/)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Theo")
  await expect(page.getByRole("link", { name: "Change" })).toHaveAttribute("href", "/")
})

test("dev server is cross-origin isolated", async ({ page }) => {
  await page.goto("/")
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)
})

test("the AI connection tab keeps its place in the URL and tests a connection", async ({ page }) => {
  await page.goto("/settings?tab=ai&dev=1")
  await expect(page.getByRole("heading", { level: 2, name: "AI connection" })).toBeVisible()
  await page.getByLabel("API key").fill("bad-key")
  await page.getByRole("button", { name: "Test connection" }).click()
  await expect(page.getByText("That key was rejected")).toBeVisible()
  await page.reload()
  await expect(page.getByRole("heading", { level: 2, name: "AI connection" })).toBeVisible()
})
