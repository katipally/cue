import { BUILT_IN_BOTS } from "@cue/core"
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { BotsList } from "./bots-list"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/lib/use-bots", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/use-bots")>()),
  useBots: () => ({ loaded: true, bots: [...BUILT_IN_BOTS, { ...BUILT_IN_BOTS[0], id: "mine", name: "Mine", builtIn: false }], refresh: vi.fn(), save: vi.fn(), remove: vi.fn() }),
}))

describe("BotsList home", () => {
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
})
