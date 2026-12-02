import type { CallSession, SessionState } from "@cue/core"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { CallDetails } from "./call-details"

const series = (samples: number[] = [], p50 = 0, p95 = 0) => ({ samples, p50, p95 })
const stages = { vad: series(), stt: series(), trigger: series(), llmFirstToken: series(), total: series() }
const base: SessionState = {
  callType: "live",
  meddpicc: {},
  methodology: "meddpicc",
  lesson: null,
  latency: stages,
  replyLatency: series(),
  sttLatency: series(),
  talkRatio: 0,
  talk: { repMs: 0, prospectMs: 0, longestRepTurnMs: 0, wordsPerMinute: 0, questions: 0 },
  partials: { rep: "", prospect: "" },
  levels: { rep: 0, prospect: 0 },
} as unknown as SessionState

const sessionWith = (patch: Partial<SessionState>) => ({ getState: () => ({ ...base, ...patch }), subscribe: () => () => {} }) as unknown as CallSession

const tabs = () => screen.getAllByRole("tab").map((t) => t.textContent)

describe("tabs by call type", () => {
  it.each([
    ["live", ["Playbook", "Latency", "Talk"]],
    ["buyer", ["Playbook", "Latency", "Talk"]],
    ["coach", ["Lesson", "Latency", "Talk"]],
  ] as const)("%s calls show %j", (callType, names) => {
    render(<CallDetails session={sessionWith({ callType })} />)
    expect(tabs()).toEqual(names)
  })
})

describe("playbook", () => {
  it("says nothing is covered instead of listing every item as missing", () => {
    render(<CallDetails session={sessionWith({})} />)
    expect(screen.getByText(/Nothing covered yet/)).toBeTruthy()
    expect(screen.queryByText("Not covered yet")).toBeNull()
  })

  it("shows evidence with its time and scrolls the transcript to the line on click", async () => {
    const line = document.createElement("li")
    line.dataset.segmentId = "prospect-3"
    line.scrollIntoView = vi.fn()
    document.body.append(line)
    window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia
    render(<CallDetails session={sessionWith({ meddpicc: { metrics: { covered: true, evidence: "We lose 12 hours a week.", segmentId: "prospect-3", t: 83_000 } } })} />)
    expect(screen.getByText("MEDDPICC").textContent).toBe("MEDDPICC1 of 8 covered")
    expect(screen.getByText("1:23")).toBeTruthy()
    await userEvent.click(screen.getByRole("button", { name: /Metrics/ }))
    expect(line.scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "smooth" })
    line.remove()
  })
})

describe("methodology", () => {
  it("lists the chosen methodology's items under its name", () => {
    render(<CallDetails session={sessionWith({ methodology: "bant", meddpicc: { budget: { covered: true, evidence: "We set aside $50k." } } })} />)
    expect(screen.getByText("BANT").textContent).toBe("BANT1 of 4 covered")
    for (const label of ["Budget", "Authority", "Need", "Timeline"]) expect(screen.getByText(label)).toBeTruthy()
    expect(screen.queryByText("Champion")).toBeNull()
  })
})

describe("lesson", () => {
  it("waits honestly for the first drill", () => {
    render(<CallDetails session={sessionWith({ callType: "coach" })} botName="Theo" />)
    expect(screen.getByText("No drills yet. Theo will start one shortly.")).toBeTruthy()
  })

  it("shows the concept, per-drill scores, average, latest feedback and skills", () => {
    const lesson = { concept: "Open questions", drills: 2, scores: [4, 2], feedback: "Ask one question at a time.", skills: ["Rapport", "Open questions"] }
    render(<CallDetails session={sessionWith({ callType: "coach", lesson })} />)
    expect(screen.getByText("Open questions", { selector: "span" })).toBeTruthy()
    expect(screen.getByLabelText("Score 4 of 5")).toBeTruthy()
    expect(screen.getByLabelText("Score 2 of 5")).toBeTruthy()
    expect(screen.getByText("3.0")).toBeTruthy()
    expect(screen.getByText("Ask one question at a time.")).toBeTruthy()
    expect(screen.getByText("Rapport")).toBeTruthy()
  })
})

describe("latency", () => {
  it("coach: reply time and transcript time, no cue stages", async () => {
    const session = sessionWith({ callType: "coach", replyLatency: series([900, 1100, 1000], 1000, 1100), sttLatency: series([120, 140], 120, 140), latency: { ...stages, total: series([50], 50, 50) } })
    render(<CallDetails session={session} />)
    await userEvent.click(screen.getByRole("tab", { name: "Latency" }))
    expect(screen.getByText("Reply time")).toBeTruthy()
    expect(screen.getByText("Transcript ready")).toBeTruthy()
    expect(screen.getByText(/p50 1000 ms, p95 1100 ms, 3 samples/)).toBeTruthy()
    expect(screen.queryByText("Speech end to cue")).toBeNull()
  })

  it("live: cue stages only", async () => {
    render(<CallDetails session={sessionWith({ latency: { ...stages, total: series([700], 700, 700) }, replyLatency: series([500], 500, 500) })} />)
    await userEvent.click(screen.getByRole("tab", { name: "Latency" }))
    expect(screen.getByText("Speech end to cue")).toBeTruthy()
    expect(screen.queryByText("Reply time")).toBeNull()
  })

  it("buyer: reply time next to the cue stages", async () => {
    render(<CallDetails session={sessionWith({ callType: "buyer", latency: { ...stages, total: series([700], 700, 700) }, replyLatency: series([500], 500, 500) })} />)
    await userEvent.click(screen.getByRole("tab", { name: "Latency" }))
    expect(screen.getByText("Reply time")).toBeTruthy()
    expect(screen.getByText("Speech end to cue")).toBeTruthy()
  })

  it("has an empty state per call type", async () => {
    const { unmount } = render(<CallDetails session={sessionWith({})} />)
    await userEvent.click(screen.getByRole("tab", { name: "Latency" }))
    expect(screen.getByText("Latency shows up after the first cue.")).toBeTruthy()
    unmount()
    render(<CallDetails session={sessionWith({ callType: "coach" })} />)
    await userEvent.click(screen.getByRole("tab", { name: "Latency" }))
    expect(screen.getByText("Latency shows up after the first reply.")).toBeTruthy()
  })
})

describe("talk", () => {
  it("is honest before anyone speaks", async () => {
    render(<CallDetails session={sessionWith({})} />)
    await userEvent.click(screen.getByRole("tab", { name: "Talk" }))
    expect(screen.getByText("Talk time shows up once someone has spoken.")).toBeTruthy()
    expect(screen.queryByText("Questions asked")).toBeNull()
  })

  it("shows ratio, times, longest turn, pace and questions, naming the other side by call type", async () => {
    const talk = { repMs: 30_000, prospectMs: 90_000, longestRepTurnMs: 22_000, wordsPerMinute: 141.6, questions: 4 }
    render(<CallDetails session={sessionWith({ callType: "coach", talk, talkRatio: 0.25 })} />)
    await userEvent.click(screen.getByRole("tab", { name: "Talk" }))
    expect(screen.getByText("25%")).toBeTruthy()
    expect(screen.getByText("Coach")).toBeTruthy()
    expect(screen.getByText("0:30")).toBeTruthy()
    expect(screen.getByText("1:30")).toBeTruthy()
    expect(screen.getByText("0:22")).toBeTruthy()
    expect(screen.getByText("142 wpm")).toBeTruthy()
    expect(screen.getByText("4")).toBeTruthy()
  })

  it("does not invent a pace from too little speech", async () => {
    render(<CallDetails session={sessionWith({ talk: { repMs: 3000, prospectMs: 0, longestRepTurnMs: 3000, wordsPerMinute: 0, questions: 0 }, talkRatio: 1 })} />)
    await userEvent.click(screen.getByRole("tab", { name: "Talk" }))
    expect(screen.getByText("Needs a few more seconds of speech")).toBeTruthy()
  })
})
