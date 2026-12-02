import type { CallSession, CueEngine, Store } from "@cue/core"
import { createCallSession } from "@cue/core/session"
import type { CallMode } from "@cue/shared"
import type { EngineDeps } from "./engine-deps"

const noopCueEngine: CueEngine = {
  ingest: () => {},
  onCue: () => () => {},
  onThinking: () => () => {},
  setStatus: () => {},
  meddpicc: () => ({}),
  dispose: () => {},
}

export interface SessionRequest {
  mode: CallMode
  store: Store
  deps: EngineDeps
  title?: string
}

export const isReady = ({ mode, deps }: Pick<SessionRequest, "mode" | "deps">): boolean =>
  !!deps.stt && !!deps.sources?.length && (mode === "live" ? !!deps.cueEngine : !!deps.practice)

/** Null until every engine the mode needs has been injected. */
export function createSession({ mode, store, deps, title }: SessionRequest): CallSession | null {
  if (!isReady({ mode, deps })) return null
  return createCallSession({ mode, store, title, ...deps, cueEngine: deps.cueEngine ?? noopCueEngine })
}
