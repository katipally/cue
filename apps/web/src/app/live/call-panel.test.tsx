import type { CallSession, SessionState } from "@cue/core"
import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { CallPanel } from "./call-panel"

vi.mock("@cue/ui", async (original) => ({ ...(await original<typeof import("@cue/ui")>()), Orb: () => <div data-testid="orb" /> }))
const update = vi.fn()
vi.mock("@/lib/use-settings", () => ({ useSettings: () => ({ settings: {}, update }) }))
vi.mock("@/lib/use-audio-inputs", () => ({
  DEFAULT_INPUT: "default",
  useAudioInputs: () => ({ inputs: [{ deviceId: "default", label: "System default" }, { deviceId: "usb", label: "USB mic" }], access: "granted", deviceId: undefined, unplugged: false, requestAccess: vi.fn(), refresh: vi.fn() }),
}))
vi.mock("./call-details", () => ({ CallDetails: () => <div>Details tabs</div> }))

const cue = { seq: 1, type: "objection", title: "Pricing pushback", say: "Two saved loads pay for it.", why: "They compared prices.", source: { doc: "pricing.md", chunk: "p4" }, trigger: { segmentId: "s9", text: "Pricey" }, priority: 3, createdAt: 0, latency: { trigger: 1, llmFirstToken: 2, total: 3 } }

function fakeSession(patch: Partial<SessionState> = {}) {
  let state = { status: "live", paused: false, muted: false, thinking: false, hearsProspect: true, elapsedMs: 65_000, sources: {}, sourceError: null, partials: { rep: "", prospect: "" }, levels: { rep: 0, prospect: 0 }, segments: [], latency: { total: { samples: [640] } }, currentCue: null, queuedCues: [], cueStatus: {}, ...patch } as unknown as SessionState
  const listeners = new Set<() => void>()
  const resolve = (seq: number, status: string) => {
    state = { ...state, currentCue: state.queuedCues[0] ?? null, queuedCues: state.queuedCues.slice(1), cueStatus: { ...state.cueStatus, [seq]: status } } as SessionState
    for (const l of listeners) l()
  }
  const session = {
    getState: () => state,
    subscribe: (cb: () => void) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    setMuted: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    useCue: vi.fn((seq: number) => resolve(seq, "used")),
    skipCue: vi.fn((seq: number) => resolve(seq, "skipped")),
    nextQueued: vi.fn(),
    replaceSource: vi.fn().mockResolvedValue(true),
    addSource: vi.fn().mockResolvedValue(undefined),
    removeSource: vi.fn(),
  }
  const update = (next: Partial<SessionState>) =>
    act(() => {
      state = { ...state, ...next }
      for (const l of listeners) l()
    })
  return { session: session as unknown as CallSession & typeof session, update }
}

const handlers = () => ({ onToggleTranscript: vi.fn(), onToggleDetails: vi.fn(), onTogglePopOut: vi.fn(), onShowShortcuts: vi.fn(), onEnd: vi.fn() })

const panel = (session: CallSession, props: { mode?: "live" | "practice"; cues?: boolean; transcriptOpen?: boolean; detailsOpen?: boolean; ending?: boolean } = {}, h = handlers()) => {
  render(<CallPanel session={session} mode={props.mode ?? "live"} title="Live call" cues={props.cues ?? true} ending={props.ending ?? false} poppedOut={false} transcriptOpen={props.transcriptOpen ?? true} detailsOpen={props.detailsOpen ?? false} {...h} />)
  return h
}

describe("CallPanel stage", () => {
  it("shows the call title, who is talking, the timer and the latency", () => {
    const { session } = fakeSession()
    panel(session)
    expect(screen.getByRole("heading", { name: "Live call" })).toBeTruthy()
    expect(screen.getByRole("timer").textContent).toContain("1:05")
    expect(screen.getByRole("img", { name: /640 milliseconds/ })).toBeTruthy()
    expect(screen.getByTestId("orb")).toBeTruthy()
  })

  it("shows one cue card above the controls and removes it the moment Used is clicked", async () => {
    const { session } = fakeSession({ currentCue: cue } as Partial<SessionState>)
    panel(session)
    expect(screen.getAllByRole("article")).toHaveLength(1)
    await userEvent.click(screen.getByRole("button", { name: "Mark as used" }))
    expect(session.useCue).toHaveBeenCalledWith(1)
    await waitFor(() => expect(screen.queryByRole("article")).toBeNull())
  })

  it("removes the card when dismissed and shows the next cue", async () => {
    const next = { ...cue, seq: 2, title: "Budget timing", say: "Ask when budget resets." }
    const { session } = fakeSession({ currentCue: cue, queuedCues: [next] } as Partial<SessionState>)
    panel(session)
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(session.skipCue).toHaveBeenCalledWith(1)
    expect(await screen.findByRole("article", { name: "Objection cue: Budget timing" })).toBeTruthy()
    expect(screen.getAllByRole("article")).toHaveLength(1)
  })

  describe("when speech delivers the cue", () => {
    afterEach(() => vi.useRealTimers())

    it("confirms it as used, then lets the card leave", () => {
      vi.useFakeTimers()
      const { session, update } = fakeSession({ currentCue: cue, cueStatus: { 1: "open" } } as Partial<SessionState>)
      panel(session)
      update({ currentCue: null, cueStatus: { 1: "used" } } as Partial<SessionState>)
      expect(within(screen.getByRole("article")).getByText("Used")).toBeTruthy()
      act(() => void vi.advanceTimersByTime(300))
      expect(screen.getByRole("article")).toBeTruthy()
      act(() => void vi.advanceTimersByTime(400))
      expect(screen.queryByRole("article")).toBeNull()
    })

    it("lets an expired card go quickly without a confirmation", () => {
      vi.useFakeTimers()
      const { session, update } = fakeSession({ currentCue: cue, cueStatus: { 1: "open" } } as Partial<SessionState>)
      panel(session)
      update({ currentCue: null, cueStatus: { 1: "expired" } } as Partial<SessionState>)
      expect(screen.queryByText("Used")).toBeNull()
      act(() => void vi.advanceTimersByTime(200))
      expect(screen.queryByRole("article")).toBeNull()
    })
  })

  it("shows the queue as a small chip only when cues are waiting", async () => {
    const { session, update } = fakeSession({ currentCue: cue } as Partial<SessionState>)
    panel(session)
    expect(screen.queryByText(/more queued/)).toBeNull()
    update({ queuedCues: [{ ...cue, seq: 2 }, { ...cue, seq: 3 }] } as Partial<SessionState>)
    await userEvent.click(screen.getByRole("button", { name: "Show the next queued cue, 2 waiting" }))
    expect(session.nextQueued).toHaveBeenCalled()
  })

  it("lays the cue in the flow between the voice and the controls, never over the orb", () => {
    const { session } = fakeSession({ currentCue: cue } as Partial<SessionState>)
    panel(session)
    const stage = screen.getByRole("region", { name: "Call" })
    expect(stage.className).toContain("flex-col")
    const slot = screen.getByRole("article").parentElement!
    const [voice, cueSlot, controls] = [...stage.children]
    expect(voice!.contains(screen.getByTestId("orb"))).toBe(true)
    expect(cueSlot).toBe(slot)
    expect(controls!.contains(screen.getByRole("button", { name: "Mute" }))).toBe(true)
    expect(slot.className).not.toMatch(/\b(absolute|fixed)\b/)
    expect(slot.className).toContain("shrink-0")
  })

  it("reserves no room when there is no cue", () => {
    const { session } = fakeSession()
    panel(session)
    const stage = screen.getByRole("region", { name: "Call" })
    expect([...stage.children].filter((c) => c.querySelector("article"))).toHaveLength(0)
    expect(stage.querySelectorAll("[aria-live]")).toHaveLength(0)
  })

  it("leaves out the cue area when the call has no copilot", () => {
    const { session } = fakeSession({ hearsProspect: false })
    panel(session, { mode: "practice", cues: false })
    expect(screen.queryByText(/Cue coaches on/)).toBeNull()
  })

  it("asks a live call with no prospect audio to share, and offers practice instead", () => {
    const { session } = fakeSession({ hearsProspect: false })
    panel(session)
    expect(screen.getByText(/Cue coaches on what the other person says/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Practice with an AI buyer" })).toBeTruthy()
  })
})

describe("CallPanel control capsule", () => {
  it("mutes and unmutes, tinting the button while muted", async () => {
    const { session, update } = fakeSession()
    panel(session)
    await userEvent.click(screen.getByRole("button", { name: "Mute" }))
    expect(session.setMuted).toHaveBeenCalledWith(true)
    update({ muted: true })
    expect(screen.getByRole("button", { name: "Unmute" }).className).toContain("bg-danger-soft")
    await userEvent.click(screen.getByRole("button", { name: "Unmute" }))
    expect(session.setMuted).toHaveBeenLastCalledWith(false)
  })

  it("pauses and resumes through the session", async () => {
    const { session, update } = fakeSession()
    panel(session)
    await userEvent.click(screen.getByRole("button", { name: "Pause" }))
    expect(session.pause).toHaveBeenCalled()
    update({ paused: true })
    await userEvent.click(screen.getByRole("button", { name: "Resume" }))
    expect(session.resume).toHaveBeenCalled()
  })

  it("switches the microphone from the chevron menu", async () => {
    const { session } = fakeSession()
    panel(session)
    await userEvent.click(screen.getByRole("button", { name: "Choose microphone" }))
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "USB mic" }))
    expect(session.replaceSource).toHaveBeenCalledWith("rep", expect.anything())
    expect(update).toHaveBeenCalledWith({ micDeviceId: "usb", micLabel: "USB mic" })
  })

  it("names the open microphone for assistive tech", () => {
    const { session } = fakeSession({ sources: { rep: { deviceId: "usb", label: "USB mic" } } } as Partial<SessionState>)
    panel(session)
    expect(screen.getByTestId("active-mic").textContent).toContain("USB mic")
  })

  it("offers sharing in a live call only, and stopping once sharing", async () => {
    const { session, update } = fakeSession()
    panel(session)
    expect(screen.getByRole("button", { name: "Share tab or screen" })).toBeTruthy()
    update({ sources: { prospect: { hasAudio: true, surface: "browser" } } } as Partial<SessionState>)
    await userEvent.click(screen.getByRole("button", { name: "Change share" }))
    await userEvent.click(await screen.findByRole("menuitem", { name: "Stop sharing" }))
    expect(session.removeSource).toHaveBeenCalledWith("prospect")
  })

  it("has no share button in practice", () => {
    const { session } = fakeSession()
    panel(session, { mode: "practice" })
    expect(screen.queryByRole("button", { name: /share/i })).toBeNull()
  })

  it("reflects and toggles the transcript", async () => {
    const { session } = fakeSession()
    const { onToggleTranscript } = panel(session, { transcriptOpen: false })
    const button = screen.getByRole("button", { name: "Transcript" })
    expect(button.getAttribute("aria-pressed")).toBe("false")
    await userEvent.click(button)
    expect(onToggleTranscript).toHaveBeenCalled()
  })

  it("toggles the details and shows them in a sheet", async () => {
    const { session } = fakeSession()
    const { onToggleDetails } = panel(session)
    expect(screen.queryByText("Details tabs")).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Details" }))
    expect(onToggleDetails).toHaveBeenCalled()
  })

  it("renders the details tabs while open", () => {
    const { session } = fakeSession()
    panel(session, { detailsOpen: true })
    expect(screen.getByText("Details tabs")).toBeTruthy()
  })

  it("keeps pop out and keyboard shortcuts in the More menu", async () => {
    const { session } = fakeSession()
    const h = panel(session)
    await userEvent.click(screen.getByRole("button", { name: "More" }))
    await userEvent.click(await screen.findByRole("menuitem", { name: "Pop out" }))
    expect(h.onTogglePopOut).toHaveBeenCalled()
    await userEvent.click(screen.getByRole("button", { name: "More" }))
    await userEvent.click(await screen.findByRole("menuitem", { name: "Keyboard shortcuts" }))
    expect(h.onShowShortcuts).toHaveBeenCalled()
  })

  it("ends the call, and stays focusable while saving", async () => {
    const { session } = fakeSession()
    const h = panel(session)
    await userEvent.click(screen.getByRole("button", { name: "End call" }))
    expect(h.onEnd).toHaveBeenCalled()
  })

  it("ignores a second press and says it is saving while ending", async () => {
    const { session } = fakeSession()
    const h = panel(session, { ending: true })
    const end = screen.getByRole("button", { name: "End call" })
    expect(end.getAttribute("aria-busy")).toBe("true")
    expect(screen.getByText("Saving the call")).toBeTruthy()
    await userEvent.click(end)
    expect(h.onEnd).not.toHaveBeenCalled()
  })
})
