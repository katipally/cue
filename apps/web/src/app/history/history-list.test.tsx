import { ToastProvider } from "@cue/ui"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { FIXTURE_CALLS } from "@/lib/dev-fixtures"
import { createDevServices } from "@/lib/dev-services"
import { filterCalls, sortCalls } from "@/lib/history"
import { ServicesProvider } from "@/lib/services"
import { HistoryList } from "./history-list"

const renderHistory = (calls = FIXTURE_CALLS) => {
  const services = createDevServices({ calls, speed: 0 })
  render(
    <ServicesProvider services={services}>
      <ToastProvider>
        <HistoryList />
      </ToastProvider>
    </ServicesProvider>,
  )
  return services
}

const learning = { skills: [], drills: [{ skill: "A", score: 4, reason: "" }, { skill: "B", score: 3, reason: "" }], improvements: [], nextLesson: "Next" }
const coachCall = { ...FIXTURE_CALLS[2]!, id: "coach1", title: "Practice 12/1/2026, 8:02:03 PM", mode: "practice" as const, botId: "cue-coach", botRole: "coach" as const, learning, startedAt: FIXTURE_CALLS[0]!.startedAt + 1000 }

describe("filterCalls", () => {
  it("matches title or account, ignoring case", () => {
    expect(filterCalls(FIXTURE_CALLS, "NORTHWIND", "all").map((c) => c.id)).toEqual(["c2"])
    expect(filterCalls(FIXTURE_CALLS, "  ", "all")).toHaveLength(FIXTURE_CALLS.length)
  })

  it("combines query and mode", () => {
    expect(filterCalls(FIXTURE_CALLS, "discovery", "practice")).toEqual([])
    expect(filterCalls(FIXTURE_CALLS, "", "practice").map((c) => c.id)).toEqual(["c3"])
  })
})

describe("sortCalls and the bot filter", () => {
  it("sorts newest, oldest and longest first", () => {
    const calls = [
      { ...FIXTURE_CALLS[0]!, id: "a", startedAt: 2, endedAt: 3 },
      { ...FIXTURE_CALLS[0]!, id: "b", startedAt: 1, endedAt: 100 },
      { ...FIXTURE_CALLS[0]!, id: "c", startedAt: 3, endedAt: undefined },
    ]
    expect(sortCalls(calls, "newest").map((c) => c.id)).toEqual(["c", "a", "b"])
    expect(sortCalls(calls, "oldest").map((c) => c.id)).toEqual(["b", "a", "c"])
    expect(sortCalls(calls, "longest").map((c) => c.id)).toEqual(["b", "a", "c"])
  })

  it("keeps only calls with the chosen bot", () => {
    const calls = [{ ...FIXTURE_CALLS[0]!, id: "a", botId: "x" }, { ...FIXTURE_CALLS[0]!, id: "b" }]
    expect(filterCalls(calls, "", "all", "x").map((c) => c.id)).toEqual(["a"])
    expect(filterCalls(calls, "", "all").map((c) => c.id)).toEqual(["a", "b"])
  })
})

describe("HistoryList", () => {
  it("shows a meaningful title, the bot, the mode and the average score for a coach call", async () => {
    renderHistory([...FIXTURE_CALLS, coachCall])
    const row = await screen.findByRole("link", { name: /Discovery lesson with Theo/ })
    expect(within(row).getByText("Theo")).toBeTruthy()
    expect(within(row).getByText("Coach session")).toBeTruthy()
    expect(row.textContent).toContain("Avg 3.5 of 5")
  })

  it("renames a call and keeps the new title", async () => {
    const user = userEvent.setup()
    const { store } = renderHistory()
    await screen.findAllByRole("link", { name: /cues used/ })
    await user.click(screen.getByRole("button", { name: "Actions for Harbor Foods, demo" }))
    await user.click(await screen.findByRole("menuitem", { name: "Rename" }))
    const input = await screen.findByRole("textbox", { name: "Call title" })
    await user.clear(input)
    await user.type(input, "Harbor renewal")
    await user.click(screen.getByRole("button", { name: "Save" }))
    expect(await screen.findByRole("link", { name: /Harbor renewal/ })).toBeTruthy()
    expect((await store.getCall("c5"))?.title).toBe("Harbor renewal")
  })

  it("deletes one call after confirming, and Undo brings it back", async () => {
    const user = userEvent.setup()
    const { store } = renderHistory()
    await screen.findAllByRole("link", { name: /cues used/ })
    await user.click(screen.getByRole("button", { name: "Actions for Harbor Foods, demo" }))
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }))
    await user.click(await screen.findByRole("button", { name: "Delete" }))
    await vi.waitFor(() => expect(screen.queryByRole("link", { name: /Harbor Foods, demo/ })).toBeNull())
    expect(await store.getCall("c5")).toBeNull()

    await user.click(await screen.findByRole("button", { name: "Undo" }))
    expect(await screen.findByRole("link", { name: /Harbor Foods, demo/ })).toBeTruthy()
    expect((await store.getCall("c5"))?.title).toBe("Harbor Foods, demo")
  })

  it("does not delete when the confirmation is cancelled", async () => {
    const user = userEvent.setup()
    const { store } = renderHistory()
    await screen.findAllByRole("link", { name: /cues used/ })
    await user.click(screen.getByRole("button", { name: "Actions for Harbor Foods, demo" }))
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }))
    await user.click(await screen.findByRole("button", { name: "Cancel" }))
    expect(await store.getCall("c5")).not.toBeNull()
  })

  it("selects calls and deletes them together", async () => {
    const user = userEvent.setup()
    const { store } = renderHistory()
    await screen.findAllByRole("link", { name: /cues used/ })
    await user.click(screen.getByRole("button", { name: "Select" }))
    await user.click(screen.getByRole("checkbox", { name: "Select Harbor Foods, demo" }))
    await user.click(screen.getByRole("checkbox", { name: "Select Brightline, discovery" }))
    expect(screen.getByRole("status").textContent).toBe("2 selected")
    await user.click(screen.getByRole("button", { name: "Delete selected" }))
    expect(await screen.findByText("Delete 2 calls?")).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Delete" }))
    await vi.waitFor(async () => expect((await store.listCalls()).length).toBe(FIXTURE_CALLS.length - 2))
    expect(await store.getCall("c4")).toBeNull()
    expect(await store.getCall("c5")).toBeNull()
  })

  it("selects every visible call, and only those", async () => {
    const user = userEvent.setup()
    renderHistory()
    await screen.findAllByRole("link", { name: /cues used/ })
    await user.click(screen.getByRole("button", { name: "Practice" }))
    await user.click(screen.getByRole("button", { name: "Select" }))
    await user.click(screen.getByRole("checkbox", { name: "Select all" }))
    expect(screen.getByRole("status").textContent).toBe("1 selected")
  })

  it("clears the whole history after confirming", async () => {
    const user = userEvent.setup()
    const { store } = renderHistory()
    await screen.findAllByRole("link", { name: /cues used/ })
    await user.click(screen.getByRole("button", { name: "Clear history" }))
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Clear history" }))
    expect(await screen.findByText("No calls yet")).toBeTruthy()
    expect(await store.listCalls()).toEqual([])
  })

  it("lists calls newest first, each linking to its review", async () => {
    renderHistory()
    const rows = await screen.findAllByRole("link", { name: /cues used/ })
    expect(rows).toHaveLength(FIXTURE_CALLS.length)
    expect(rows[0]?.getAttribute("href")).toBe("/post?id=c1")
  })

  it("filters by mode chip and by search", async () => {
    const user = userEvent.setup()
    renderHistory()
    await screen.findAllByRole("link", { name: /cues used/ })

    await user.click(screen.getByRole("button", { name: "Practice" }))
    expect(screen.getAllByRole("link", { name: /cues used/ })).toHaveLength(1)
    expect(screen.getByRole("button", { name: "Practice" }).getAttribute("aria-pressed")).toBe("true")

    await user.click(screen.getByRole("button", { name: "All" }))
    await user.type(screen.getByRole("searchbox", { name: "Search calls" }), "harbor")
    const rows = await screen.findAllByRole("link", { name: /cues used/ })
    expect(rows).toHaveLength(1)
    expect(within(rows[0]!).getByText("Harbor Foods, demo")).toBeTruthy()
  })

  it("offers a way back from an empty filter result", async () => {
    const user = userEvent.setup()
    renderHistory()
    await screen.findAllByRole("link", { name: /cues used/ })
    await user.type(screen.getByRole("searchbox"), "zzz")
    expect(await screen.findByText("No calls match")).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Clear search and filter" }))
    expect(await screen.findAllByRole("link", { name: /cues used/ })).toHaveLength(FIXTURE_CALLS.length)
  })

  it("points an empty history at a practice call", async () => {
    renderHistory([])
    const cta = await screen.findByRole("link", { name: "Try a practice call" })
    expect(cta.getAttribute("href")).toBe("/live?mode=practice")
  })

  it("keeps only a window of rows in the DOM for long histories", async () => {
    const many = Array.from({ length: 400 }, (_, i) => ({ ...FIXTURE_CALLS[0]!, id: `x${i}`, startedAt: i }))
    renderHistory(many)
    const rows = await screen.findAllByRole("link", { name: /cues used/ })
    expect(rows.length).toBeLessThan(100)
    expect(rows[0]?.closest("li")?.getAttribute("aria-setsize")).toBe("400")
  })
})
