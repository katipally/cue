import { z } from "zod"

export const PROVIDER_IDS = ["anthropic", "openai", "groq"] as const
export const ProviderIdSchema = z.enum(PROVIDER_IDS)
export type ProviderId = z.infer<typeof ProviderIdSchema>

export const TURN_PACES = ["patient", "balanced", "quick"] as const
export const TurnPaceSchema = z.enum(TURN_PACES)
export type TurnPace = z.infer<typeof TurnPaceSchema>

export const SettingsSchema = z.object({
  provider: ProviderIdSchema,
  model: z.string(),
  theme: z.enum(["system", "light", "dark"]),
  reducedMotion: z.enum(["system", "on", "off"]),
  /** How readily the engine shows a cue. */
  cueDensity: z.enum(["low", "normal", "high"]),
  /** How long the prospect waits after the rep pauses before replying. */
  turnPace: TurnPaceSchema,
  /** Chosen microphone. Absent means the system default. */
  micDeviceId: z.string().optional(),
  /** Name of the chosen microphone. Device ids are reissued when site data is cleared; the name finds it again. */
  micLabel: z.string().optional(),
})
export type Settings = z.infer<typeof SettingsSchema>

export const DEFAULT_SETTINGS: Settings = {
  provider: "anthropic",
  model: "",
  theme: "system",
  reducedMotion: "system",
  cueDensity: "normal",
  turnPace: "balanced",
}
