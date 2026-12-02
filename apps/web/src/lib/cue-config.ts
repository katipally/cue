import type { EngineConfig } from "@cue/core"
import type { Settings } from "@cue/shared"

const BY_DENSITY: Record<Settings["cueDensity"], Partial<EngineConfig>> = {
  low: { threshold: 0.6, debounceMs: 6000 },
  normal: {},
  high: { threshold: 0.45, debounceMs: 3000 },
}

/** Cue engine config for the chosen density. Pass it as `CueEngineOptions.config`; `normal` keeps the engine defaults. */
export const cueConfigFor = ({ cueDensity }: Pick<Settings, "cueDensity">): Partial<EngineConfig> => BY_DENSITY[cueDensity]

const SOLO_PROCESS_AFTER = 4

/** With no prospect to react to, the rep-side process nudge starts early so a mic-only call still produces cues. */
export const soloCueConfig = (config: Partial<EngineConfig>): Partial<EngineConfig> => ({ ...config, processAfter: SOLO_PROCESS_AFTER })
