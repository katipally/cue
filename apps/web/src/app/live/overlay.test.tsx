import type { CallSession, SessionState } from "@cue/core"
import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Overlay } from "./overlay"

const cue = { seq: 1, type: "objection", title: "Pricing pushback", say: "Two saved loads pay for it.", why: "They compared prices.", source: { doc: "pricing.md", chunk: "p4" }, trigger: { segmentId: "s9", text: "Pricey" }, priority: 3, createdAt: 0, latency: { trigger: 1, llmFirstToken: 2, total: 3 } }

function fakeSession(patch: Partial<SessionState> = {}) {
  let state = { paused: false, thinking: false, elapsedMs: 65_000, partials: { rep: "", prospect: "" }, levels: { rep: 0, prospect: 0 }, latency: { total: { samples: [640] } }, currentCue: null, cueStatus: {}, ...patch } as unknown as SessionState
  const listeners = new Set<() => void>()
  const resolve = (seq: number, status: string) => {
    state = { ...state, currentCue: null, cueStatus: { ...state.cueStatus, [seq]: status } } as SessionState
    for (const l of listeners) l()
  }
  const session = {
    getState: () => state,
    subscribe: (cb: () => void) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    useCue: vi.fn((seq: number) => resolve(seq, "used")),
    skipCue: vi.fn((seq: number) => resolve(seq, "skipped")),
  }
  const update = (next: Partial<SessionState>) =>
    act(() => {
      state = { ...state, ...next }
      for (const l of listeners) l()
    })
  return { session: session as unknown as CallSession & typeof session, update }
}

const overlay = (session: CallSession) => render(<Overlay session={session} floating onBack={vi.fn()} />)

describe("Overlay", () => {
  afterEach(() => vi.useRealTimers())

  it("shows only the orb, timer and back button when there is no cue", () => {
    const { session } = fakeSession()
    overlay(session)
    expect(screen.getByRole("img", { name: /Voice orb/ })).toBeTruthy()
    expect(screen.getByText("1:05")).toBeTruthy()
    expect(screen.queryByRole("article")).toBeNull()
    expect(screen.getByRole("button", { name: "Back to workspace" })).toBeTruthy()
  })

  it("shows the current cue as a compact card without the Why row", () => {
    const { session } = fakeSession({ currentCue: cue } as Partial<SessionState>)
    overlay(session)
    const card = screen.getByRole("article", { name: "Objection cue: Pricing pushback" })
    expect(within(card).getByText(cue.say)).toBeTruthy()
    expect(within(card).queryByText("Why")).toBeNull()
  })

  it("marks the cue used or dismisses it from the card", async () => {
    const { session } = fakeSession({ currentCue: cue } as Partial<SessionState>)
    overlay(session)
    await userEvent.click(screen.getByRole("button", { name: "Mark as used" }))
    expect(session.useCue).toHaveBeenCalledWith(1)
  })

  it("dismisses with the x", async () => {
    const { session } = fakeSession({ currentCue: cue } as Partial<SessionState>)
    overlay(session)
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(session.skipCue).toHaveBeenCalledWith(1)
  })

  it("confirms a cue the rep delivered by speech, then lets it leave", () => {
    vi.useFakeTimers()
    const { session, update } = fakeSession({ currentCue: cue, cueStatus: { 1: "open" } } as Partial<SessionState>)
    overlay(session)
    update({ currentCue: null, cueStatus: { 1: "used" } } as Partial<SessionState>)
    expect(within(screen.getByRole("article")).getByText("Used")).toBeTruthy()
    act(() => void vi.advanceTimersByTime(700))
    expect(screen.queryByRole("article")).toBeNull()
  })

  it("lets an expired cue go quickly without a confirmation", () => {
    vi.useFakeTimers()
    const { session, update } = fakeSession({ currentCue: cue, cueStatus: { 1: "open" } } as Partial<SessionState>)
    overlay(session)
    update({ currentCue: null, cueStatus: { 1: "expired" } } as Partial<SessionState>)
    expect(screen.queryByText("Used")).toBeNull()
    act(() => void vi.advanceTimersByTime(200))
    expect(screen.queryByRole("article")).toBeNull()
  })
})
