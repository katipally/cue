import type { CallSession, SessionState } from "@cue/core"
import type { TranscriptSegment } from "@cue/shared"
import { act, render, renderHook, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { Conversation, useTranscriptOpen } from "./transcript"

const seg = (id: string, speaker: "rep" | "prospect", text: string, isFinal = true): TranscriptSegment => ({ id, speaker, text, isFinal, tStart: 0, tEnd: 0, seq: 0 })

function fakeSession(segments: TranscriptSegment[]) {
  let state = { status: "live", paused: false, muted: false, segments, totalSegments: segments.length, partials: { rep: "", prospect: "" }, levels: { rep: 0, prospect: 0 }, currentCue: null } as unknown as SessionState
  const listeners = new Set<() => void>()
  const session = {
    getState: () => state,
    subscribe: (cb: () => void) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    sendText: vi.fn(),
    setMuted: vi.fn(),
    useCue: vi.fn(),
    skipCue: vi.fn(),
  }
  const update = (patch: Partial<SessionState>) =>
    act(() => {
      state = { ...state, ...patch }
      for (const l of listeners) l()
    })
  return { session: session as unknown as CallSession & typeof session, update }
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
})

describe("Conversation in practice", () => {
  it("types dots after the rep finishes and drops them once the buyer starts replying", () => {
    const { session, update } = fakeSession([seg("r1", "rep", "Hi, thanks for joining")])
    render(<Conversation onClose={vi.fn()} session={session} mode="practice" />)
    expect(screen.getByRole("status", { name: "Buyer is typing" })).toBeTruthy()
    update({ segments: [seg("r1", "rep", "Hi, thanks for joining"), seg("p1", "prospect", "Happy to", false)] })
    expect(screen.queryByRole("status", { name: "Buyer is typing" })).toBeNull()
    expect(screen.getByText("Happy to").closest("li")?.dataset.ghost).toBe("true")
  })

  it("sends typed text as a rep turn through the session", async () => {
    const { session } = fakeSession([])
    render(<Conversation onClose={vi.fn()} session={session} mode="practice" />)
    await userEvent.type(screen.getByLabelText("Type instead"), "Hello{Enter}")
    expect(session.sendText).toHaveBeenCalledWith("Hello")
  })
})

describe("Conversation in a live call", () => {
  it("has no composer or typing dots and names the other side Prospect", () => {
    const { session } = fakeSession([seg("r1", "rep", "Hello")])
    render(<Conversation onClose={vi.fn()} session={session} mode="live" />)
    expect(screen.queryByLabelText("Type instead")).toBeNull()
    expect(screen.queryByRole("status")).toBeNull()
    expect(screen.getByRole("log", { name: "Conversation" })).toBeTruthy()
  })
})

describe("Conversation panel", () => {
  it("closes from its header", async () => {
    const { session } = fakeSession([])
    const onClose = vi.fn()
    render(<Conversation session={session} mode="live" onClose={onClose} />)
    await userEvent.click(screen.getByRole("button", { name: "Close transcript" }))
    expect(onClose).toHaveBeenCalled()
  })
})

describe("useTranscriptOpen", () => {
  beforeEach(() => localStorage.clear())

  it("starts open on a wide screen and remembers a collapse", () => {
    const first = renderHook(() => useTranscriptOpen(false))
    expect(first.result.current[0]).toBe(true)
    act(() => first.result.current[1](false))
    expect(first.result.current[0]).toBe(false)
    first.unmount()
    expect(renderHook(() => useTranscriptOpen(false)).result.current[0]).toBe(false)
  })

  it("starts closed as a sheet on a narrow screen and leaves the saved choice alone", () => {
    const { result } = renderHook(() => useTranscriptOpen(true))
    expect(result.current[0]).toBe(false)
    act(() => result.current[1](true))
    expect(result.current[0]).toBe(true)
    expect(localStorage.getItem("cue.transcript.open")).toBeNull()
  })

  it("keeps the wide and narrow choices apart when the screen resizes", () => {
    const { result, rerender } = renderHook(({ compact }) => useTranscriptOpen(compact), { initialProps: { compact: false } })
    expect(result.current[0]).toBe(true)
    rerender({ compact: true })
    expect(result.current[0]).toBe(false)
    rerender({ compact: false })
    expect(result.current[0]).toBe(true)
  })
})
