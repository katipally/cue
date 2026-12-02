import { describe, expect, it } from "vitest"
import { callTitle, displayTitle, modeLabel } from "./call-title"
import { FIXTURE_CALLS } from "./dev-fixtures"

const theo = { id: "cue-coach", name: "Theo", role: "coach" } as const
const ray = { id: "coach-ray", name: "Ray", role: "coach" } as const
const nora = { id: "coach-nora", name: "Nora", role: "coach" } as const
const dana = { id: "buyer-skeptical-ops-lead", name: "Dana", role: "buyer" } as const

describe("callTitle", () => {
  it("names coach calls after the lesson and the coach", () => {
    expect(callTitle({ mode: "practice", bot: theo })).toBe("Discovery lesson with Theo")
    expect(callTitle({ mode: "practice", bot: ray })).toBe("Objection drills with Ray")
    expect(callTitle({ mode: "practice", bot: nora })).toBe("Closing practice with Nora")
    expect(callTitle({ mode: "practice", bot: { id: "mine", name: "Sam", role: "coach" } })).toBe("Coaching with Sam")
  })

  it("names buyer practice after the buyer", () => {
    expect(callTitle({ mode: "practice", bot: dana })).toBe("Practice with Dana")
  })

  it("names live calls, with the account when it is known", () => {
    expect(callTitle({ mode: "live" })).toBe("Live call")
    expect(callTitle({ mode: "live", account: "Acme" })).toBe("Live call with Acme")
  })

  it("falls back to the role when the bot is gone", () => {
    expect(callTitle({ mode: "practice", botRole: "coach" })).toBe("Coaching session")
    expect(callTitle({ mode: "practice" })).toBe("Practice call")
  })
})

describe("displayTitle", () => {
  const base = FIXTURE_CALLS[0]!

  it("derives a title for calls saved as Practice or Call plus a date", () => {
    expect(displayTitle({ ...base, mode: "practice", title: "Practice 12/1/2026, 8:02:03 PM", botRole: "coach" }, theo)).toBe("Discovery lesson with Theo")
    expect(displayTitle({ ...base, mode: "practice", title: "Practice 2026-12-01 20:02:03" }, dana)).toBe("Practice with Dana")
    expect(displayTitle({ ...base, mode: "live", account: undefined, title: "Call 1/12/2026, 20:02:03" })).toBe("Live call")
  })

  it("keeps a title the user or the app chose", () => {
    expect(displayTitle({ ...base, title: "Practice: price pushback" }, dana)).toBe("Practice: price pushback")
    expect(displayTitle({ ...base, title: "Call with Dana" })).toBe("Call with Dana")
  })
})

describe("modeLabel", () => {
  it("separates coach sessions from buyer practice", () => {
    expect(modeLabel({ mode: "practice", botRole: "coach" })).toBe("Coach session")
    expect(modeLabel({ mode: "practice", botRole: "buyer" })).toBe("Practice")
    expect(modeLabel({ mode: "live" })).toBe("Live call")
  })
})
