import type { Bot } from "@cue/shared"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { CallSetup } from "./call-setup"
import type { Prep } from "./engine-deps"

vi.mock("@/components/device-picker", () => ({ DevicePicker: () => <div>Mic picker</div> }))
vi.mock("@/components/share-picker", () => ({ SharePicker: ({ children }: { children: React.ReactNode }) => <button type="button">{children}</button> }))
vi.mock("@/lib/use-settings", () => ({ useSettings: () => ({ settings: { turnPace: "balanced" }, update: vi.fn() }) }))

const bot = (id: string, name: string, role: Bot["role"] = "buyer"): Bot => ({ id, name, role, description: "", instructions: "x", voice: "Preston", docs: [{ id: "d", name: "pricing.pdf", size: 1, chunks: [] }], builtIn: true, createdAt: 0 }) as unknown as Bot

const coach = bot("cue-coach", "Theo", "coach")

const prepFor = (patch: Partial<Prep> = {}) =>
  ({ stage: "ready", progress: 1, notice: null, bot: coach, tab: "off", noAudioSurface: "browser", shareTab: vi.fn(), dropTab: vi.fn(), retry: vi.fn(), ...patch }) as unknown as Prep

const modelsFor = (phase: string, patch = {}) => ({ phase, callReady: phase === "ready", items: [], totalBytes: 100_000_000, loadedBytes: 0, etaSeconds: null, message: "", download: vi.fn(), ...patch }) as never

const setup = (props: { mode?: "live" | "practice"; prep?: Prep; models?: ReturnType<typeof modelsFor> } = {}) => {
  const onStart = vi.fn()
  render(<CallSetup mode={props.mode ?? "practice"} prep={props.prep ?? prepFor()} models={props.models ?? modelsFor("ready")} onStart={onStart} />)
  return { onStart }
}

const start = () => screen.getByRole("button", { name: "Start call" }) as HTMLButtonElement

describe("CallSetup bot", () => {
  it("shows the chosen bot and a way back to pick another, with no picker", () => {
    setup()
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Theo")
    expect(screen.getByText("coach")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Change" }).getAttribute("href")).toBe("/")
    expect(screen.queryByRole("radio", { name: /Theo/ })).toBeNull()
    expect(screen.queryByText("New bot")).toBeNull()
  })

  it("names a live call as the silent coach", () => {
    setup({ mode: "live", prep: prepFor({ bot: undefined }) })
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Live call")
    expect(screen.getByText("Silent coach")).toBeTruthy()
  })
})

describe("CallSetup readiness gating", () => {
  it("enables Start when the models are on the device, the key works and a bot is picked", async () => {
    const { onStart } = setup()
    expect(start().disabled).toBe(false)
    await userEvent.click(start())
    expect(onStart).toHaveBeenCalled()
  })

  it("offers the download inline and holds Start until the models are ready", async () => {
    const models = modelsFor("missing")
    setup({ models })
    expect(start().disabled).toBe(true)
    await userEvent.click(screen.getByRole("button", { name: "Download models" }))
    expect((models as unknown as { download: () => void }).download).toHaveBeenCalled()
  })

  it("holds Start while the speech model is still loading", () => {
    setup({ prep: prepFor({ stage: "loading", progress: 0.4 }) })
    expect(start().disabled).toBe(true)
  })

  it("points to Add key and holds Start when the key is missing", () => {
    setup({ prep: prepFor({ stage: "needs-key" }) })
    expect(start().disabled).toBe(true)
    expect(screen.getByRole("link", { name: "Add key" }).getAttribute("href")).toBe("/setup?step=2")
  })

  it("holds Start while the tab picker is open", () => {
    setup({ mode: "live", prep: prepFor({ tab: "asking", bot: undefined }) })
    expect(start().disabled).toBe(true)
  })

  it("lets a live call start without a bot", () => {
    setup({ mode: "live", prep: prepFor({ bot: undefined }) })
    expect(start().disabled).toBe(false)
  })

  it("needs a bot in practice", () => {
    setup({ prep: prepFor({ bot: undefined }) })
    expect(start().disabled).toBe(true)
  })
})

describe("CallSetup guidance", () => {
  const copilot = { ...bot("live-copilot", "Live copilot", "copilot"), docs: [] } as Bot

  it("explains the silent copilot and asks for docs when it has none", () => {
    setup({ mode: "live", prep: prepFor({ bot: copilot }) })
    expect(screen.getByText("Cue stays silent. It listens to both sides and shows cues.")).toBeTruthy()
    expect(screen.getByText("Share your call tab")).toBeTruthy()
    expect(screen.getByText("Add your product docs so cues can cite them.")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Edit docs" }).getAttribute("href")).toBe("/bots/edit?id=live-copilot")
    expect(screen.getByRole("link", { name: "Try a practice call instead" }).getAttribute("href")).toBe("/live?mode=practice&bot=cue-coach")
    expect(start().disabled).toBe(false)
  })

  it("skips the docs notice once the copilot has docs", () => {
    setup({ mode: "live", prep: prepFor({ bot: { ...copilot, docs: coach.docs } }) })
    expect(screen.queryByText("Add your product docs so cues can cite them.")).toBeNull()
  })

  it("says what a coach and a buyer will do", () => {
    setup()
    expect(screen.getByText("Theo will greet you and start a short lesson. Talk naturally; interrupt any time.")).toBeTruthy()
  })

  it("says what a buyer will do", () => {
    setup({ prep: prepFor({ bot: bot("dana", "Dana") }) })
    expect(screen.getByText("Dana plays the buyer and picks up the call. Sell naturally; interrupt any time.")).toBeTruthy()
  })
})

describe("CallSetup mode", () => {
  it("practice shows the pace and no share control", () => {
    setup()
    expect(screen.getByRole("radiogroup", { name: "Turn pace" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Share tab or screen" })).toBeNull()
  })

  it("live shows the share control and no pace", () => {
    setup({ mode: "live" })
    expect(screen.getByRole("button", { name: "Share tab or screen" })).toBeTruthy()
    expect(screen.queryByRole("radiogroup", { name: "Turn pace" })).toBeNull()
  })
})
