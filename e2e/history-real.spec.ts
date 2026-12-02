import { expect, test } from "@playwright/test"

// No ?dev=1: this runs on the real encrypted IndexedDB store. The webServer env must not force dev services.
const CALL = { id: "seeded-call", title: "Acme Logistics, discovery", account: "Acme Logistics", mode: "practice", startedAt: 1_700_000_000_000, endedAt: 1_700_000_060_000, segments: [], cues: [], cueStatus: {}, meddpicc: {} }

test("a saved call persists in the real store until all data is deleted", async ({ page }) => {
  await page.goto("/history")
  await expect(page.getByRole("heading", { name: "No calls yet" })).toBeVisible()
  await page.evaluate(
    (call) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("cue")
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction("calls", "readwrite")
          tx.objectStore("calls").put(call)
          tx.oncomplete = () => {
            open.result.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    CALL,
  )
  await page.goto(`/post?id=${CALL.id}`)
  const title = page.getByRole("heading", { level: 1, name: "Acme Logistics, discovery" })
  await expect(title).toBeVisible()
  await page.reload()
  await expect(title).toBeVisible()

  await page.goto("/history")
  const row = page.getByRole("link", { name: /Acme Logistics, discovery/ })
  await expect(row).toBeVisible()
  await page.getByRole("searchbox", { name: "Search calls" }).fill("Acme")
  await expect(row).toBeVisible()
  await page.getByRole("searchbox", { name: "Search calls" }).fill("no such call")
  await expect(row).toBeHidden()
  await page.getByRole("searchbox", { name: "Search calls" }).fill("Acme")
  await row.click()
  await expect(page).toHaveURL(/\/post\?id=/)
  await expect(title).toBeVisible()

  await page.goto("/history")
  await page.reload()
  await expect(row).toBeVisible()

  await page.goto("/settings")
  await page.getByRole("tab", { name: "Privacy" }).click()
  await page.getByRole("button", { name: "Delete all local data" }).click()
  await page.getByRole("button", { name: "Delete everything" }).click()
  await expect(page.getByText("Local data deleted")).toBeVisible()

  await page.goto("/history")
  await expect(page.getByRole("heading", { name: "No calls yet" })).toBeVisible()
})
