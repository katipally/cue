import { z } from "zod"
import { CueLatencySchema } from "./latency"

export const CUE_TYPES = ["objection", "question", "competitor", "signal", "product", "process"] as const
export const CueTypeSchema = z.enum(CUE_TYPES)
export type CueType = z.infer<typeof CueTypeSchema>

export const CUE_STATUSES = ["used", "skipped", "expired", "open"] as const
export const CueStatusSchema = z.enum(CUE_STATUSES)
export type CueStatus = z.infer<typeof CueStatusSchema>

export const CueSourceSchema = z.object({
  /** PlaybookDoc.name */
  doc: z.string(),
  /** PlaybookDoc chunk id */
  chunk: z.string(),
  excerpt: z.string().optional(),
})
export type CueSource = z.infer<typeof CueSourceSchema>

export const CueTriggerSchema = z.object({
  /** TranscriptSegment.id that caused the cue */
  segmentId: z.string(),
  text: z.string(),
})
export type CueTrigger = z.infer<typeof CueTriggerSchema>

export const CueSchema = z.object({
  /** Increases by one per cue within a call; also the key of CallRecord.cueStatus. */
  seq: z.number().int(),
  type: CueTypeSchema,
  title: z.string(),
  /** What the rep could say, in their voice. */
  say: z.string(),
  why: z.string(),
  /** Absent when no playbook excerpt applied. */
  source: CueSourceSchema.optional(),
  trigger: CueTriggerSchema,
  /** Higher wins when two cues compete for the one visible slot. */
  priority: z.number(),
  /** Epoch ms. */
  createdAt: z.number(),
  latency: CueLatencySchema,
})
export type Cue = z.infer<typeof CueSchema>
