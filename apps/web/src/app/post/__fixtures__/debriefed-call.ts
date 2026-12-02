import type { CallRecord, Cue, Speaker } from "@cue/shared"

const LINES: [speaker: Speaker, tStart: number, tEnd: number, text: string][] = [
  ["rep", 0, 6_000, "Thanks for making time, Dana. Walk me through how dispatch runs today."],
  ["prospect", 7_000, 15_500, "Honestly it is a patchwork. Spreadsheets, an old TMS, and a lot of phone calls to carriers."],
  ["rep", 16_500, 22_000, "How many loads a week, and what does a late one cost you?"],
  ["prospect", 23_000, 31_000, "About four thousand loads a week. A late one can run us ten grand in penalties."],
  ["rep", 33_000, 37_500, "Have you looked at any other platforms yet?"],
  ["prospect", 38_500, 47_000, "We demoed Flexport last month. Slick dashboard, but not much control over dispatch."],
  ["prospect", 49_000, 58_000, "Pricing felt steep too. Per seat plus per shipment fees add up fast for a team our size."],
  ["rep", 60_000, 70_000, "That is fair. Let us come back to cost once we know what a saved load is worth to you."],
  ["prospect", 72_000, 80_500, "Also, everything has to talk to SAP. Does your product integrate with it?"],
  ["rep", 83_000, 95_000, "Yes. We ship a native SAP S/4HANA and ECC connector. Most teams are live in two weeks."],
]

const segments = LINES.map(([speaker, tStart, tEnd, text], i) => ({ id: `line-${i}`, speaker, text, tStart, tEnd, isFinal: true, seq: i }))

const cue = (seq: number, type: Cue["type"], line: number, title: string, say: string, why: string, doc: string, excerpt: string, latency: Cue["latency"]): Cue => ({
  seq,
  type,
  title,
  say,
  why,
  source: { doc, chunk: `${doc}:0`, excerpt },
  trigger: { segmentId: `line-${line}`, text: LINES[line]![3].split(/(?<=[.?!])\s/)[0]! },
  priority: 1,
  createdAt: Date.parse("2026-11-30T15:00:00Z") + LINES[line]![2],
  latency,
})

const cues: Cue[] = [
  cue(1, "competitor", 5, "Flexport came up", "What dispatch control did you miss in the Flexport demo?", "A named competitor shapes how the rest of the call should go.", "battlecard-flexport.md", "Flexport dashboards are strong on tracking and light on dispatch rules.", { vad: 38, stt: 146, trigger: 24, llmFirstToken: 362, total: 570 }),
  cue(2, "objection", 6, "Per seat pricing pushback", "At ten grand a late load, two saved loads a month pays for the license.", "Price was raised right after a quantified cost of delay.", "pricing-objections.md", "Anchor on cost of delay before discussing seats.", { vad: 44, stt: 171, trigger: 33, llmFirstToken: 598, total: 846 }),
  cue(3, "product", 8, "SAP integration", "Yes. Native S/4HANA and ECC connector, live in about two weeks.", "They asked a direct product question with a hard requirement.", "integrations-sap.pdf", "Native connector for S/4HANA and ECC. Typical go-live in two weeks.", { vad: 41, stt: 151, trigger: 58, llmFirstToken: 402, total: 652 }),
]

export const DEBRIEFED_CALL: CallRecord = {
  id: "call-1",
  title: "Acme Logistics, discovery",
  account: "Acme Logistics",
  mode: "practice",
  startedAt: Date.parse("2026-11-30T15:00:00Z"),
  endedAt: Date.parse("2026-11-30T15:32:00Z"),
  segments,
  cues,
  cueStatus: { "1": "used", "2": "skipped" },
  meddpicc: {
    identify_pain: { covered: true, evidence: "Spreadsheets, an old TMS, carrier calls", segmentId: "line-1" },
    metrics: { covered: true, evidence: "4k loads a week, $10k per late load", segmentId: "line-3" },
    competition: { covered: true, evidence: "Flexport demo last month", segmentId: "line-5" },
  },
  summary: {
    overview: "Acme plans dispatch in spreadsheets and an old TMS. Late loads cost about ten thousand dollars each.",
    keyPoints: [
      "Four thousand loads a week, mostly coordinated by phone.",
      "Flexport was demoed last month. Dana found it light on dispatch control.",
      "Per seat pricing felt steep. Value framing on late loads landed.",
      "Everything must integrate with SAP, and go-live is needed by Q2.",
    ],
    nextSteps: [
      { owner: "rep", text: "Send the SAP connector overview today" },
      { owner: "rep", text: "Book a technical review for next week" },
      { owner: "prospect", text: "Name the other approvers for the purchase", done: true },
    ],
  },
  followUp: {
    subject: "Next steps after today, Acme Logistics",
    body: "Hi Dana,\n\nThanks for the time today. Here is what I heard: dispatch lives in spreadsheets, a late load costs about ten thousand dollars, and you need this live by Q2.\n\nNext steps:\n1. I send the SAP connector overview today.\n2. We book a technical review next week.\n\nBest,\nAlex",
  },
  crm: {
    fields: [
      { field: "Stage", before: "Qualified", after: "Discovery complete" },
      { field: "Close date", before: "Mar 31, 2027", after: "Jan 30, 2027" },
      { field: "Amount", before: null, after: "$48,000" },
      { field: "Competitor", before: "None", after: "Flexport", accepted: false },
    ],
  },
}
