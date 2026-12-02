import { z } from "zod"

/** Pipeline stages in order: speech ends, text is final, a cue is worth making, first token, cue on screen. */
export const LATENCY_STAGES = ["vad", "stt", "trigger", "llmFirstToken", "total"] as const
export const LatencyStageSchema = z.enum(LATENCY_STAGES)
export type LatencyStage = z.infer<typeof LatencyStageSchema>

/** Milliseconds each stage took. vad and stt are absent when the cue came from text instead of speech. */
export const CueLatencySchema = z.object({
  vad: z.number().optional(),
  stt: z.number().optional(),
  trigger: z.number(),
  llmFirstToken: z.number(),
  total: z.number(),
})
export type CueLatency = z.infer<typeof CueLatencySchema>
