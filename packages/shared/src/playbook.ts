import { z } from "zod"

export const PLAYBOOK_KINDS = ["product", "battlecard", "pricing", "case_study", "other"] as const
export const PlaybookKindSchema = z.enum(PLAYBOOK_KINDS)
export type PlaybookKind = z.infer<typeof PlaybookKindSchema>

export const PlaybookChunkSchema = z.object({ id: z.string(), text: z.string() })
export type PlaybookChunk = z.infer<typeof PlaybookChunkSchema>

export const PlaybookDocSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: PlaybookKindSchema,
  /** Bytes of the source file. */
  size: z.number().int().nonnegative(),
  chunks: z.array(PlaybookChunkSchema),
})
export type PlaybookDoc = z.infer<typeof PlaybookDocSchema>
