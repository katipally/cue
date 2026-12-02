import { z } from "zod"
import { BotRoleSchema } from "./bot"
import { CueSchema, CueStatusSchema } from "./cue"
import { MeddpiccCoverageSchema } from "./methodology"
import { TranscriptSegmentSchema } from "./transcript"

export const CALL_MODES = ["live", "practice"] as const
export const CallModeSchema = z.enum(CALL_MODES)
export type CallMode = z.infer<typeof CallModeSchema>

export const CallSummarySchema = z.object({
  overview: z.string(),
  keyPoints: z.array(z.string()),
  nextSteps: z.array(z.object({ owner: z.enum(["rep", "prospect"]), text: z.string(), done: z.boolean().optional() })),
})
export type CallSummary = z.infer<typeof CallSummarySchema>

export const FollowUpEmailSchema = z.object({ subject: z.string(), body: z.string() })
export type FollowUpEmail = z.infer<typeof FollowUpEmailSchema>

export const CrmFieldChangeSchema = z.object({
  field: z.string(),
  before: z.string().nullable(),
  after: z.string(),
  /** TranscriptSegment.id that supports the change. */
  segmentId: z.string().optional(),
  /** The rep accepted the change; set from the post-call screen. */
  accepted: z.boolean().optional(),
})
export type CrmFieldChange = z.infer<typeof CrmFieldChangeSchema>

export const CrmDiffSchema = z.object({ fields: z.array(CrmFieldChangeSchema) })
export type CrmDiff = z.infer<typeof CrmDiffSchema>

export const LearningReportSchema = z.object({
  skills: z.array(z.string()),
  /** One entry per drill the coach ran, scored 1 to 5. */
  drills: z.array(z.object({ skill: z.string(), score: z.number().int().min(1).max(5), reason: z.string() })),
  bestMoment: z.object({ quote: z.string() }).optional(),
  improvements: z.array(z.object({ point: z.string(), example: z.string() })).max(2),
  nextLesson: z.string(),
})
export type LearningReport = z.infer<typeof LearningReportSchema>

export const CallRecordSchema = z.object({
  id: z.string(),
  title: z.string(),
  account: z.string().optional(),
  /** Calls saved before sample replays were removed carry "replay"; they read as practice. */
  mode: z.preprocess((m) => (m === "replay" ? "practice" : m), CallModeSchema),
  /** Epoch ms. */
  startedAt: z.number(),
  endedAt: z.number().optional(),
  segments: z.array(TranscriptSegmentSchema),
  cues: z.array(CueSchema),
  /** Keyed by the string form of Cue.seq. A missing key is open. */
  cueStatus: z.record(z.string(), CueStatusSchema),
  summary: CallSummarySchema.optional(),
  followUp: FollowUpEmailSchema.optional(),
  crm: CrmDiffSchema.optional(),
  meddpicc: MeddpiccCoverageSchema,
  /** Practice calls: the bot talked to. */
  botId: z.string().optional(),
  botRole: BotRoleSchema.optional(),
  /** Coach calls: what the rep learned, in place of a sales debrief. */
  learning: LearningReportSchema.optional(),
})
export type CallRecord = z.infer<typeof CallRecordSchema>
