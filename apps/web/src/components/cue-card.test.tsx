import type { Cue } from "@cue/shared"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { CueCard } from "./cue-card"
import { latencyLevel } from "./latency-pill"

const CUE: Cue = {
  seq: 3,
  type: "objection",
  title: "Pricing pushback",
  say: "Two saved late loads a month pays for the license.",
  why: "They compared price to a cheaper tool.",
  source: { doc: "pricing.md", chunk: "p4" },
  trigger: { segmentId: "s9", text: "Pricing felt steep too" },
  priority: 3,
  createdAt: 0,
  latency: { trigger: 38, llmFirstToken: 410, total: 598 },
}

describe("CueCard", () => {
  it("leads with the type and the line to say", () => {
    render(<CueCard cue={CUE} />)
    expect(screen.getByRole("article", { name: "Objection cue: Pricing pushback" })).toBeTruthy()
    expect(screen.getByText("Objection")).toBeTruthy()
    expect(screen.getByText(CUE.say).className).toContain("line-clamp-3")
  })

  it("keeps the title, reason, source, trigger and latency in a Why row that starts collapsed", async () => {
    const user = userEvent.setup()
    render(<CueCard cue={CUE} />)
    const why = screen.getByText("Why").closest("details")!
    expect(why.open).toBe(false)
    await user.click(screen.getByText("Why"))
    expect(why.open).toBe(true)
    for (const inside of [screen.getByText("Pricing pushback"), screen.getByText(CUE.why), screen.getByText("pricing.md"), screen.getByText(/Pricing felt steep too/), screen.getByLabelText("598 milliseconds, fast")]) {
      expect(why.contains(inside)).toBe(true)
    }
    expect(screen.getByText(CUE.say).closest("details")).toBeNull()
  })

  it("drops the Why row when compact", () => {
    render(<CueCard cue={CUE} compact />)
    expect(screen.queryByText("Why")).toBeNull()
    expect(screen.getByText(CUE.say)).toBeTruthy()
  })

  it("hides the source row when the cue has no source", () => {
    render(<CueCard cue={{ ...CUE, source: undefined }} />)
    expect(screen.queryByText("Source")).toBeNull()
  })

  it("renders no actions unless handlers are passed", () => {
    render(<CueCard cue={CUE} />)
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("offers a check to mark it used and an x to dismiss it", async () => {
    const user = userEvent.setup()
    const onUse = vi.fn()
    const onSkip = vi.fn()
    render(<CueCard cue={CUE} onUse={onUse} onSkip={onSkip} />)
    await user.click(screen.getByRole("button", { name: "Mark as used" }))
    await user.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(onUse).toHaveBeenCalledWith(CUE)
    expect(onSkip).toHaveBeenCalledWith(CUE)
  })

  it("swaps the actions for a confirmation once used, and drops them while leaving", () => {
    const { rerender } = render(<CueCard cue={CUE} status="used" onUse={vi.fn()} onSkip={vi.fn()} />)
    expect(screen.getByText("Used")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull()
    expect(screen.getByRole("article").className).toContain("ds-leave")
    rerender(<CueCard cue={CUE} status="expired" onUse={vi.fn()} onSkip={vi.fn()} />)
    expect(screen.queryByText("Used")).toBeNull()
    expect(screen.queryByRole("button")).toBeNull()
  })
})

describe("latencyLevel", () => {
  it("splits at 800 and 1200 ms", () => {
    expect([799, 800, 1200, 1201].map(latencyLevel)).toEqual(["good", "ok", "ok", "bad"])
  })
})
