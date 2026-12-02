import { z } from "zod"

export const SPEAKERS = ["rep", "prospect"] as const
export const SpeakerSchema = z.enum(SPEAKERS)
export type Speaker = z.infer<typeof SpeakerSchema>

/** Times are milliseconds since the call started. `seq` orders segments across both speakers. */
export const TranscriptSegmentSchema = z.object({
  id: z.string(),
  speaker: SpeakerSchema,
  text: z.string(),
  isFinal: z.boolean(),
  /** A prospect line the rep cut off: `text` is only what was heard. */
  interrupted: z.boolean().optional(),
  tStart: z.number(),
  tEnd: z.number(),
  seq: z.number().int(),
})
export type TranscriptSegment = z.infer<typeof TranscriptSegmentSchema>
