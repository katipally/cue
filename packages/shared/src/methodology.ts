import { z } from "zod"

export const METHODOLOGIES = ["meddpicc", "bant", "spiced", "custom"] as const
export const MethodologySchema = z.enum(METHODOLOGIES)
export type Methodology = z.infer<typeof MethodologySchema>
export const METHODOLOGY_LABELS = { meddpicc: "MEDDPICC", bant: "BANT", spiced: "SPICED", custom: "Custom" } as const satisfies Record<Methodology, string>

export const MEDDPICC_ITEMS = [
  { key: "metrics", label: "Metrics" },
  { key: "economic_buyer", label: "Economic buyer" },
  { key: "decision_criteria", label: "Decision criteria" },
  { key: "decision_process", label: "Decision process" },
  { key: "paper_process", label: "Paper process" },
  { key: "identify_pain", label: "Identify pain" },
  { key: "champion", label: "Champion" },
  { key: "competition", label: "Competition" },
] as const

export type MeddpiccKey = (typeof MEDDPICC_ITEMS)[number]["key"]

export const MeddpiccItemCoverageSchema = z.object({
  covered: z.boolean(),
  /** What was said that showed it was covered. */
  evidence: z.string().optional(),
  /** TranscriptSegment.id of that line. */
  segmentId: z.string().optional(),
  /** Call-clock ms where that line starts. */
  t: z.number().optional(),
})
export type MeddpiccItemCoverage = z.infer<typeof MeddpiccItemCoverageSchema>

/** Keyed by MEDDPICC_ITEMS key. Items missing from the record are not covered yet. */
export const MeddpiccCoverageSchema = z.record(z.string(), MeddpiccItemCoverageSchema)
export type MeddpiccCoverage = z.infer<typeof MeddpiccCoverageSchema>
