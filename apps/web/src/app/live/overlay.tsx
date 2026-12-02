"use client"

import type { CallSession, SessionState } from "@cue/core"
import { useCallSession } from "@cue/core/react"
import { Button, cn } from "@cue/ui"
import { CueCard } from "@/components/cue-card"
import { LatencyPill } from "@/components/latency-pill"
import { formatClock } from "./clock"
import { useLeavingCue } from "./use-leaving-cue"

const selCue = (s: SessionState) => s.currentCue
const selSeconds = (s: SessionState) => Math.floor(s.elapsedMs / 1000)
const selLastMs = (s: SessionState) => s.latency.total.samples.at(-1)
const selPaused = (s: SessionState) => s.paused
// Tenths keep the orb moving without re-rendering at the session tick rate.
const selLevel = (s: SessionState) => Math.round(Math.max(s.levels.prospect, s.levels.rep * 0.6) * 10) / 10
const selOrb = (s: SessionState) => (s.paused ? "idle" : s.thinking ? "thinking" : s.partials.prospect || s.levels.prospect > 0.12 ? "listening" : "idle")

/** The small always-on-top view: orb, timer, and the one current cue. */
export function Overlay({ session, floating, onBack }: { session: CallSession; floating: boolean; onBack: () => void }) {
  const cue = useCallSession(session, selCue)
  const seconds = useCallSession(session, selSeconds)
  const lastMs = useCallSession(session, selLastMs)
  const paused = useCallSession(session, selPaused)
  const level = useCallSession(session, selLevel)
  const orb = useCallSession(session, selOrb)
  const { leaving, markClicked } = useLeavingCue(session, cue)
  const shown = leaving ?? (cue && { cue, status: "open" as const, confirm: false })
  const { useCue: markUsed, skipCue } = session

  return (
    <aside
      aria-label="Call overlay"
      className={cn(
        "flex min-h-0 flex-col gap-fluid-4 bg-background p-fluid-4 text-foreground",
        floating
          ? "fixed end-fluid-5 bottom-fluid-5 z-40 max-h-[min(32.5rem,calc(100dvh-2rem))] w-[min(22.5rem,calc(100vw-2rem))] rounded-xl border border-border shadow-lg"
          : "h-dvh w-full",
      )}
    >
      <header className="flex items-center gap-fluid-3">
        <span
          role="img"
          aria-label={`Voice orb, ${orb}`}
          className={cn("ds-orb shrink-0", orb === "listening" ? "ds-orb--listening" : orb === "thinking" ? "ds-orb--thinking" : "ds-orb--idle")}
          style={{ "--orb-size": "2.75rem", "--orb-level": level } as React.CSSProperties}
        />
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-fluid-3 gap-y-1">
          <span className="inline-flex items-center gap-2 font-mono text-base font-semibold tabular-nums">
            <span aria-hidden className={cn("ds-dot", !paused && "ds-dot--live")} />
            {formatClock(seconds * 1000)}
          </span>
          {lastMs !== undefined && <LatencyPill ms={lastMs} />}
        </span>
      </header>

      <p aria-live="polite" className="sr-only">
        {cue && `New cue: ${cue.title}`}
      </p>
      {shown && (
        <CueCard
          key={shown.cue.seq}
          compact
          cue={shown.cue}
          status={shown.status}
          onUse={() => {
            markClicked()
            markUsed(shown.cue.seq)
          }}
          onSkip={() => {
            markClicked()
            skipCue(shown.cue.seq)
          }}
          className={cn("ds-enter w-full self-stretch overflow-y-auto", shown.confirm && "[--leave-delay:450ms]")}
        />
      )}

      <Button variant={shown ? "ghost" : "default"} onClick={onBack}>
        Back to workspace
      </Button>
    </aside>
  )
}
