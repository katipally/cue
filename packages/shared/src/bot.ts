import { z } from "zod"
import { MethodologySchema } from "./methodology"
import { PlaybookDocSchema } from "./playbook"

export const BOT_ROLES = ["coach", "buyer", "copilot"] as const
export const BotRoleSchema = z.enum(BOT_ROLES)
export type BotRole = z.infer<typeof BotRoleSchema>

export const DEFAULT_BOT_ID = "cue-coach"
/** The built-in silent copilot that real calls use. Its knowledge is the only part a user edits. */
export const LIVE_COPILOT_ID = "live-copilot"
export const MAX_BOT_INSTRUCTIONS = 4000

export const BotSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(60),
  role: BotRoleSchema,
  description: z.string().trim().max(200),
  /** System guidance: who the bot is and how it behaves. The role's speaking rules are added on top. */
  instructions: z.string().trim().min(1).max(MAX_BOT_INSTRUCTIONS),
  /** A name from the Phonon voice catalog. */
  voice: z.string().min(1),
  /** What the bot is told when the session starts, so it speaks first. Absent means the role's default. */
  opening: z.string().trim().max(500).optional(),
  /** This bot's knowledge. */
  docs: z.array(PlaybookDocSchema),
  /** The qualification checklist the cue engine and call tracker follow. */
  methodology: MethodologySchema.default("meddpicc"),
  /** Names the cue engine watches for and the speech model learns to spell. */
  competitors: z.array(z.string()).default([]),
  builtIn: z.boolean(),
  createdAt: z.number().int().nonnegative(),
})
export type Bot = z.infer<typeof BotSchema>
