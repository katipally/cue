import { describe, expect, it } from "vitest"
import { DEBRIEFED_CALL } from "./__fixtures__/debriefed-call"
import { callNumbers, replyGapP50 } from "./call-numbers"

const line = (speaker: "rep" | "prospect", tStart: number, tEnd: number, seq: number) => ({ id: String(seq), speaker, text: "x", isFinal: true, tStart, tEnd, seq })

describe("replyGapP50", () => {
  it("takes the median wait from the rep's last word to the next reply", () => {
    const segments = [line("rep", 0, 1000, 0), line("prospect", 1500, 2000, 1), line("rep", 3000, 4000, 2), line("prospect", 5000, 6000, 3), line("rep", 7000, 8000, 4), line("prospect", 9500, 10000, 5)]
    expect(replyGapP50({ segments })).toBe(1000)
  })

  it("is null when nobody replied", () => {
    expect(replyGapP50({ segments: [line("rep", 0, 1000, 0)] })).toBeNull()
  })
})

describe("callNumbers", () => {
  const values = (c: Parameters<typeof callNumbers>[0]) => Object.fromEntries(callNumbers(c).map((n) => [n.label, n.value]))

  it("reports a silent call as None", () => {
    expect(values({ ...DEBRIEFED_CALL, segments: [] })).toMatchObject({ "Your talk share": "None", "Questions asked": "None", "Reply latency (p50)": "None" })
  })

  it("leaves cue and coverage numbers off coach calls", () => {
    expect(Object.keys(values({ ...DEBRIEFED_CALL, botRole: "coach" }))).toEqual(["Duration", "Your talk share", "Questions asked", "Reply latency (p50)"])
  })

  it("uses cue latency on live calls", () => {
    expect(values({ ...DEBRIEFED_CALL, mode: "live" })).toHaveProperty("Cue latency (p50)", "652 ms")
  })
})
