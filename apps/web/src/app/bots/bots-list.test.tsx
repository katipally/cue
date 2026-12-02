import { BUILT_IN_BOTS } from "@cue/core"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { flagWelcome } from "@/components/how-cue-works"
import { BotsList } from "./bots-list"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/lib/use-bots", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/use-bots")>()),
  useBots: () => ({ loaded: true, bots: [...BUILT_IN_BOTS, { ...BUILT_IN_BOTS[0], id: "mine", name: "Mine", builtIn: false }], refresh: vi.fn(), save: vi.fn(), remove: vi.fn() }),
}))

describe("BotsList home", () => {
  beforeEach(() => localStorage.clear())

  it("groups coaches, practice buyers, your bots and the real call", () => {
    render(<BotsList />)
    for (const name of ["Coaches", "Practice buyers", "Your bots", "Real call"]) expect(screen.getByRole("region", { name })).toBeTruthy()
    expect(within(screen.getByRole("region", { name: "Coaches" })).getByRole("link", { name: "Talk to Theo" })).toBeTruthy()
  })

  it("starts a practice call from the whole card and a real call from its card", () => {
    render(<BotsList />)
    expect(screen.getByRole("link", { name: "Talk to Theo" }).getAttribute("href")).toBe("/live?mode=practice&bot=cue-coach")
    expect(screen.getByRole("link", { name: "Talk to Mine" }).getAttribute("href")).toBe("/live?mode=practice&bot=mine")
    expect(screen.getByRole("link", { name: /real call/i }).getAttribute("href")).toBe("/live?mode=live&bot=live-copilot")
  })

  it("creates a bot from its card and keeps actions in a menu", () => {
    render(<BotsList />)
    expect(screen.getByRole("link", { name: /^Create bot/ }).getAttribute("href")).toBe("/bots/edit")
    expect(screen.getAllByRole("button", { name: /More actions for/ })).toHaveLength(BUILT_IN_BOTS.length + 1)
    expect(screen.queryByRole("button", { name: /Delete/ })).toBeNull()
  })

  it("explains the three modes, hides on request and reopens from How it works", async () => {
    render(<BotsList />)
    const guide = await screen.findByRole("region", { name: "How Cue works" })
    for (const title of ["Learn with a coach", "Practice with a buyer", "Real call"]) expect(within(guide).getByRole("heading", { name: title })).toBeTruthy()
    await userEvent.click(screen.getByRole("button", { name: "Hide how Cue works" }))
    expect(screen.queryByRole("region", { name: "How Cue works" })).toBeNull()
    expect(localStorage.getItem("cue.guide.hidden")).toBe("1")
    await userEvent.click(screen.getByRole("button", { name: "How it works" }))
    expect(screen.getByRole("region", { name: "How Cue works" })).toBeTruthy()
    expect(localStorage.getItem("cue.guide.hidden")).toBeNull()
  })

  it("stays hidden after a reload", async () => {
    localStorage.setItem("cue.guide.hidden", "1")
    render(<BotsList />)
    expect(await screen.findByRole("button", { name: "How it works" })).toBeTruthy()
    expect(screen.queryByRole("region", { name: "How Cue works" })).toBeNull()
  })

  it("greets once after setup, even if the guide was hidden", async () => {
    localStorage.setItem("cue.guide.hidden", "1")
    flagWelcome()
    const first = render(<BotsList />)
    expect(await screen.findByRole("heading", { name: "You're all set. Pick how you want to use Cue." })).toBeTruthy()
    first.unmount()
    render(<BotsList />)
    expect(await screen.findByRole("button", { name: "How it works" })).toBeTruthy()
  })
})
