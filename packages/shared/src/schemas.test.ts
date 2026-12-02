import { describe, expect, it } from "vitest"
import { DEFAULT_SETTINGS, MEDDPICC_ITEMS, CallRecordSchema, CueSchema, LearningReportSchema, MeddpiccCoverageSchema, SettingsSchema } from "./index"

const cue = {
  seq: 1,
  type: "objection",
  title: "Price pushback",
  say: "Ask what budget they planned for.",
  why: "Pricing doc anchors on value.",
  source: { doc: "Pricing", chunk: "p-1" },
  trigger: { segmentId: "s1", text: "That is too expensive." },
  priority: 0.9,
  createdAt: 1,
  latency: { trigger: 5, llmFirstToken: 300, total: 450 },
}

describe("shared schemas", () => {
  it("accepts a cue without optional latency stages", () => {
    expect(CueSchema.parse(cue).latency.vad).toBeUndefined()
  })

  it("rejects an unknown cue type", () => {
    expect(CueSchema.safeParse({ ...cue, type: "hype" }).success).toBe(false)
  })

  it("parses a call record with partial MEDDPICC coverage", () => {
    const call = CallRecordSchema.parse({
      id: "c1",
      title: "Acme intro",
      mode: "replay",
      startedAt: 0,
      segments: [{ id: "s1", speaker: "prospect", text: "hi", isFinal: true, tStart: 0, tEnd: 500, seq: 0 }],
      cues: [cue],
      cueStatus: { "1": "used" },
      meddpicc: { metrics: { covered: true, segmentId: "s1" } },
    })
    expect(call.cueStatus["1"]).toBe("used")
    expect(call.mode).toBe("practice")
  })

  it("keeps the learning report shaped: scores 1 to 5, at most two improvements", () => {
    const report = { skills: ["Discovery"], drills: [{ skill: "SPIN", score: 3, reason: "ok" }], improvements: [], nextLesson: "Closing" }
    expect(LearningReportSchema.safeParse(report).success).toBe(true)
    expect(LearningReportSchema.safeParse({ ...report, drills: [{ skill: "SPIN", score: 6, reason: "ok" }] }).success).toBe(false)
    const tip = { point: "p", example: "e" }
    expect(LearningReportSchema.safeParse({ ...report, improvements: [tip, tip, tip] }).success).toBe(false)
  })

  it("keeps MEDDPICC coverage shaped", () => {
    expect(MEDDPICC_ITEMS).toHaveLength(8)
    expect(MeddpiccCoverageSchema.safeParse({ metrics: { covered: "yes" } }).success).toBe(false)
  })

  it("keeps defaults valid", () => {
    expect(SettingsSchema.parse(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS)
  })
})
