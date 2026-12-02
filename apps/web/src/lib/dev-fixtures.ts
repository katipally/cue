import type { CallMode, CallRecord } from "@cue/shared"

const DAY = 86_400_000
const MIN = 60_000

function call(id: string, title: string, account: string | undefined, mode: CallMode, daysAgo: number, minutes: number, used: number, open: number): CallRecord {
  const startedAt = Date.parse("2026-11-30T15:00:00Z") - daysAgo * DAY
  const total = used + open
  return {
    id,
    title,
    account,
    mode,
    startedAt,
    endedAt: startedAt + minutes * MIN,
    segments: [],
    cues: Array.from({ length: total }, (_, seq) => ({
      seq,
      type: "question",
      title: "Ask about the decision process",
      say: "Who else would weigh in on this?",
      why: "No economic buyer named yet.",
      source: { doc: "meddpicc.md", chunk: "c1" },
      trigger: { segmentId: "s1", text: "We would run it by a few people" },
      priority: 1,
      createdAt: startedAt,
      latency: { trigger: 40, llmFirstToken: 420, total: 610 },
    })),
    cueStatus: Object.fromEntries(Array.from({ length: used }, (_, seq) => [String(seq), "used" as const])),
    meddpicc: {},
  }
}

export const FIXTURE_CALLS: CallRecord[] = [
  call("c1", "Acme Logistics, discovery", "Acme Logistics", "live", 2, 32, 4, 2),
  call("c2", "Northwind Freight, demo", "Northwind Freight", "live", 5, 41, 5, 2),
  call("c3", "Practice: price pushback", undefined, "practice", 6, 12, 3, 0),
  call("c4", "Brightline, discovery", "Brightline Co", "live", 10, 28, 3, 2),
  call("c5", "Harbor Foods, demo", "Harbor Foods", "live", 12, 36, 6, 2),
  call("c6", "Summit Parts, check-in", "Summit Parts", "live", 16, 9, 2, 2),
]
