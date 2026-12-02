import { LIVE_COPILOT } from "@cue/core"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { createDevServices } from "@/lib/dev-services"
import { ServicesProvider } from "@/lib/services"
import { BotEditor } from "./bot-form"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }))

const show = (initial: Parameters<typeof BotEditor>[0]["initial"]) => {
  const services = createDevServices({ speed: 0 })
  const onSaved = vi.fn()
  render(
    <ServicesProvider services={services}>
      <BotEditor initial={initial} onSaved={onSaved} onCancel={vi.fn()} />
    </ServicesProvider>,
  )
  return { services, onSaved }
}

describe("bot editor knowledge", () => {
  it("saves the methodology and competitors with the bot", async () => {
    const { services, onSaved } = show(null)
    await userEvent.type(screen.getByLabelText("Name"), "Pricing partner")
    await userEvent.click(screen.getByRole("radio", { name: "BANT" }))
    await userEvent.type(screen.getByLabelText("Competitors"), "Gong{Enter}Clari{Enter}gong{Enter}")
    expect(screen.getAllByRole("listitem")).toHaveLength(2)
    await userEvent.click(screen.getByRole("button", { name: "Create bot" }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(await services.store.getBot(onSaved.mock.calls[0]![0].id)).toMatchObject({ methodology: "bant", competitors: ["Gong", "Clari"] })
  })

  it("edits only the knowledge of the live copilot and keeps it built in", async () => {
    const { services, onSaved } = show({ ...LIVE_COPILOT, competitors: ["Gong"] })
    expect(screen.queryByLabelText("Name")).toBeNull()
    expect(screen.queryByLabelText("Instructions")).toBeNull()
    expect(screen.getByText("Add your product docs so cues can cite them.")).toBeTruthy()
    await userEvent.click(screen.getByRole("radio", { name: "SPICED" }))
    await userEvent.click(screen.getByRole("button", { name: "Remove Gong" }))
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(await services.store.getBot(LIVE_COPILOT.id)).toMatchObject({ role: "copilot", builtIn: true, methodology: "spiced", competitors: [] })
  })
})
