import { expect, type Page, test } from "@playwright/test"
import { fakeMic } from "./fake-mic"

test.use(fakeMic)
test.setTimeout(90_000)

const savedMic = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string | undefined>((resolve, reject) => {
        const open = indexedDB.open("cue")
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const get = open.result.transaction("settings").objectStore("settings").get("settings")
          get.onsuccess = () => resolve(get.result?.value?.micDeviceId)
          get.onerror = () => reject(get.error)
        }
      }),
  )

test("settings lists the fake microphones and saves the choice", async ({ page }) => {
  await page.goto("/settings?tab=audio")
  const picker = page.getByRole("combobox", { name: "Microphone" })
  await expect(picker).toBeEnabled()
  await expect(picker).toContainText("System default")

  await picker.click()
  const options = page.getByRole("option")
  await expect.poll(() => options.count()).toBeGreaterThan(1)
  const name = ((await options.nth(1).textContent()) ?? "").trim()
  await options.nth(1).click()
  await expect(picker).toContainText(name)
  await expect.poll(() => savedMic(page)).toBeTruthy()

  // Chromium's fake devices get new ids on every page load, so the saved id is stale: the saved name finds the device again.
  await page.reload()
  await expect(page.getByRole("combobox", { name: "Microphone" })).toContainText(name)
  await expect(page.getByText("Your saved microphone is not connected")).toBeHidden()
})

test.describe("sharing during a call", () => {
  test.beforeEach(async ({ page }) => {
    // What choosing a tab with "Share tab audio" ticked produces: one video track and one audio track.
    await page.addInitScript(() => {
      navigator.mediaDevices.getDisplayMedia = async () => {
        const ctx = new AudioContext()
        const audio = ctx.createMediaStreamDestination()
        ctx.createOscillator().connect(audio)
        const stream = new MediaStream([...document.createElement("canvas").captureStream().getVideoTracks(), ...audio.stream.getAudioTracks()])
        Object.assign(window, { sharedStream: stream })
        return stream
      }
    })
  })

  test("share starts hearing the prospect, and Chrome's Stop sharing brings the notice back", async ({ page }) => {
    await page.goto("/live?mode=live&dev=1")
    await page.getByRole("button", { name: "Start call" }).click({ timeout: 60_000 })

    const coaching = page.getByRole("region", { name: "Call" })
    const solo = coaching.getByText("Cue coaches on what the other person says")
    await expect(solo).toBeVisible()

    await coaching.getByRole("button", { name: "Share tab or screen" }).click()
    await page.getByRole("menuitem", { name: /Tab \(recommended\)/ }).click()
    await expect(solo).toBeHidden()
    await expect(page.getByRole("button", { name: "Change share" })).toBeVisible()

    // Chrome's own "Stop sharing" button ends every track of the capture.
    await page.evaluate(() => {
      for (const track of (window as unknown as { sharedStream: MediaStream }).sharedStream.getTracks()) {
        track.stop()
        track.dispatchEvent(new Event("ended"))
      }
    })
    await expect(solo).toBeVisible()
    await expect(page.getByText("Sharing stopped")).toBeVisible()
    await expect(page.getByRole("button", { name: "Change share" })).toBeHidden()
  })

  test("Stop sharing in the call panel returns the notice too", async ({ page }) => {
    await page.goto("/live?mode=live&dev=1")
    await page.getByRole("button", { name: "Start call" }).click({ timeout: 60_000 })
    const coaching = page.getByRole("region", { name: "Call" })
    await coaching.getByRole("button", { name: "Share tab or screen" }).click()
    await page.getByRole("menuitem", { name: /Tab \(recommended\)/ }).click()
    await coaching.getByRole("button", { name: "Change share" }).click()
    await page.getByRole("menuitem", { name: "Stop sharing" }).click()
    await expect(coaching.getByText("Cue coaches on what the other person says")).toBeVisible()
  })
})
