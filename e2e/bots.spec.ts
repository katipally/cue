import { expect, test } from "@playwright/test"

test("built-in bots know the sample product brief", async ({ page }) => {
  await page.goto("/bots?dev=1")
  await expect(page.getByText("Has: raspberry-pi-5-product-brief.pdf").first()).toBeVisible({ timeout: 20_000 })
})

test("the real store parses the brief once and serves it offline afterwards", async ({ page, context }) => {
  await page.goto("/bots")
  const has = page.getByText("Has: raspberry-pi-5-product-brief.pdf").first()
  await expect(has).toBeVisible({ timeout: 20_000 })
  await context.route("**/samples/*", (route) => route.abort())
  await page.reload()
  await expect(has).toBeVisible({ timeout: 20_000 })
})
