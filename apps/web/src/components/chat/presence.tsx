"use client"

import type { SessionState } from "@cue/core"

/** The rep's last line is final and nothing has come back yet, or the buyer has yet to greet. */
export const selAwaitingReply = (s: SessionState) => {
  if (s.status !== "live" || s.paused) return null
  const last = s.segments.at(-1)
  return !last ? "open" : last.speaker === "rep" && last.isFinal ? last.id : null
}
