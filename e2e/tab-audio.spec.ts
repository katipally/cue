import { fileURLToPath } from "node:url"
import { expect, test } from "@playwright/test"

const prospectWav = fileURLToPath(new URL("./fixtures/prospect.wav", import.meta.url))
const PROSPECT_PAGE = "/__prospect-audio"

// Tab capture needs the new headless mode (the headless shell has no getDisplayMedia), unmuted output, and no
// --use-fake-ui-for-media-stream (it swaps the shared tab's audio for a generated beep). The mic permission is granted instead.
test.use({
  channel: "chromium",
  launchOptions: {
    ignoreDefaultArgs: ["--mute-audio"],
    args: [
      "--use-fake-device-for-media-stream",
      "--auto-select-tab-capture-source-by-title=Prospect Audio",
      "--autoplay-policy=no-user-gesture-required",
    ],
  },
  permissions: ["microphone"],
})
test.setTimeout(150_000)

test("live call hears the prospect from a real shared tab", async ({ context, page, baseURL }) => {
  await context.route(`${baseURL}${PROSPECT_PAGE}`, (route) =>
    route.fulfill({ contentType: "text/html", body: `<title>Prospect Audio</title><audio src="${PROSPECT_PAGE}.wav" autoplay loop></audio>` }),
  )
  await context.route(`${baseURL}${PROSPECT_PAGE}.wav`, (route) => route.fulfill({ path: prospectWav, contentType: "audio/wav" }))

  const prospectTab = await context.newPage()
  await prospectTab.goto(PROSPECT_PAGE)
  await expect.poll(() => prospectTab.evaluate(() => document.querySelector("audio")?.currentTime ?? 0)).toBeGreaterThan(0)

  await page.bringToFront()
  await page.goto("/live?mode=live&dev=1&stt=real")
  const start = page.getByRole("button", { name: "Start call" })
  await expect(start).toBeEnabled({ timeout: 60_000 })

  await page.getByRole("button", { name: "Share tab or screen" }).click()
  await page.getByRole("menuitem", { name: /Tab \(recommended\)/ }).click()
  await expect(page.getByRole("status").filter({ hasText: "Hearing the prospect" })).toBeVisible()

  await start.click()
  const transcript = page.getByRole("log", { name: "Conversation" })
  await expect(transcript.getByRole("listitem").filter({ hasText: "Prospect" }).getByText(/price|Flexport|high/i).first()).toBeVisible({
    timeout: 45_000,
  })
  await expect(page.getByRole("article", { name: /Anchor on the cost of waiting/ })).toBeVisible({ timeout: 30_000 })
})
