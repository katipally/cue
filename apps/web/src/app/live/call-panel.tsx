"use client"

import type { CallSession, SessionState } from "@cue/core"
import { useCallSession } from "@cue/core/react"
import type { CallMode } from "@cue/shared"
import { BloopState, Button, cn, Orb, Sheet, SheetHeader, SheetPanel, SheetPopup, SheetTitle } from "@cue/ui"
import { Repeat2 } from "lucide-react"
import Link from "next/link"
import { useEffect, useRef } from "react"
import { CueCard } from "@/components/cue-card"
import { LatencyPill } from "@/components/latency-pill"
import { selAwaitingReply } from "@/components/chat/presence"
import { CallControls } from "./call-controls"
import { CallDetails } from "./call-details"
import { formatClock } from "./clock"
import { useLeavingCue } from "./use-leaving-cue"

const SPEAKING_LEVEL = 0.12
const THINKING_LEVEL = 0.35

const PRESENCE = {
  paused: { orb: BloopState.idle, label: "Paused" },
  speaking: { orb: BloopState.speak, label: "Speaking" },
  thinking: { orb: BloopState.think, label: "Thinking" },
  listening: { orb: BloopState.listen, label: "Listening" },
  prospect: { orb: BloopState.listen, label: "Listening to the prospect" },
  rep: { orb: BloopState.idle, label: "You are speaking" },
  idle: { orb: BloopState.idle, label: "Waiting for speech" },
} as const

type Presence = keyof typeof PRESENCE

const selPractice = (s: SessionState): Presence =>
  s.paused ? "paused" : s.partials.prospect || s.levels.prospect > SPEAKING_LEVEL ? "speaking" : selAwaitingReply(s) ? "thinking" : "listening"
const selLive = (s: SessionState): Presence =>
  s.paused
    ? "paused"
    : s.thinking
      ? "thinking"
      : s.partials.prospect || s.levels.prospect > SPEAKING_LEVEL
        ? "prospect"
        : s.partials.rep || s.levels.rep > SPEAKING_LEVEL
          ? "rep"
          : "idle"
const selSeconds = (s: SessionState) => Math.floor(s.elapsedMs / 1000)
const selPaused = (s: SessionState) => s.paused
const selLastMs = (s: SessionState) => s.latency.total.samples.at(-1)
const selCue = (s: SessionState) => s.currentCue
const selSolo = (s: SessionState) => s.status === "live" && !s.hearsProspect
const selQueued = (s: SessionState) => s.queuedCues.length

function Clock({ session }: { session: CallSession }) {
  const seconds = useCallSession(session, selSeconds)
  const paused = useCallSession(session, selPaused)
  return (
    <span role="timer" aria-label="Call time" className="inline-flex shrink-0 items-center gap-2 font-mono text-sm font-medium tabular-nums text-muted-foreground">
      <span aria-hidden className={cn("ds-dot", !paused && "ds-dot--live")} />
      {formatClock(seconds * 1000)}
    </span>
  )
}

function LastLatency({ session }: { session: CallSession }) {
  const ms = useCallSession(session, selLastMs)
  return ms === undefined ? null : <LatencyPill ms={ms} />
}

/** The voice: the orb, who is talking and the clock. Levels drive the orb through a ref, so nothing re-renders at frame rate. */
function Voice({ session, mode, title }: { session: CallSession; mode: CallMode; title: string }) {
  const presence = PRESENCE[useCallSession(session, mode === "practice" ? selPractice : selLive)]
  const levelRef = useRef(0)

  useEffect(() => {
    let frame = 0
    const tick = () => {
      const { levels, thinking } = session.getState()
      levelRef.current = thinking ? THINKING_LEVEL : Math.max(levels.prospect, levels.rep * 0.6)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [session])

  return (
    <div className="my-auto flex w-full min-w-0 flex-col items-center gap-fluid-3 py-fluid-3 text-center">
      <Orb state={presence.orb} levelRef={levelRef} size="clamp(5rem, min(30cqi, 30dvh), 22rem)" />
      <h1 className="max-w-full font-display text-xl font-semibold leading-snug tracking-tight text-balance [overflow-wrap:anywhere]">{title}</h1>
      <p role="status" className="text-sm font-medium text-muted-foreground">
        {presence.label}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-x-fluid-4 gap-y-1">
        <Clock session={session} />
        <LastLatency session={session} />
      </div>
    </div>
  )
}

/** Live mode coaches on the prospect, so a mic-only call has nothing to react to until their tab is shared. */
function SoloNotice() {
  return (
    <div role="status" className="flex flex-col items-center gap-fluid-3 p-fluid-3 text-center">
      <p className="text-sm text-muted-foreground text-balance">Cue coaches on what the other person says. Share your call tab or screen from the controls below so it can hear them.</p>
      <Button variant="ghost" render={<Link href="/live?mode=practice" />}>
        Practice with an AI buyer
      </Button>
    </div>
  )
}

/** One cue card in the flow above the capsule, so it never covers the voice. Takes no room while there is nothing to show. */
function CueSlot({ session }: { session: CallSession }) {
  const cue = useCallSession(session, selCue)
  const solo = useCallSession(session, selSolo)
  const queued = useCallSession(session, selQueued)
  const { leaving, markClicked } = useLeavingCue(session, cue)
  const { useCue: markUsed, skipCue } = session
  const shown = leaving ?? (cue && { cue, status: "open" as const, confirm: false })
  if (!shown && !solo) return null
  return (
    <div className="mx-auto flex max-h-[40dvh] w-full max-w-xl shrink-0 flex-col items-center gap-fluid-2 overflow-y-auto px-fluid-4">
      <p aria-live="polite" className="sr-only">
        {cue && `New cue: ${cue.title}`}
      </p>
      {shown ? (
        <CueCard
          key={shown.cue.seq}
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
          className={cn("ds-enter w-full", shown.confirm && "[--leave-delay:450ms]")}
        />
      ) : (
        <SoloNotice />
      )}
      {queued > 0 && !leaving && (
        <Button variant="outline" size="xs" className="rounded-full text-muted-foreground" onClick={() => session.nextQueued()} aria-label={`Show the next queued cue, ${queued} waiting`}>
          {queued} more queued
          <Repeat2 />
        </Button>
      )}
    </div>
  )
}

interface CallPanelProps {
  session: CallSession
  mode: CallMode
  title: string
  botName?: string
  /** Live calls and buyer practice run a copilot; the coach is the one giving advice. */
  cues: boolean
  ending: boolean
  poppedOut: boolean
  transcriptOpen: boolean
  detailsOpen: boolean
  onToggleTranscript: () => void
  onToggleDetails: () => void
  onTogglePopOut: () => void
  onShowShortcuts: () => void
  onEnd: () => void
}

/** The stage: the voice on top, the current cue, and the call controls in one pill at the bottom. */
export function CallPanel({ session, mode, title, botName, cues, detailsOpen, onToggleDetails, ...controls }: CallPanelProps) {
  return (
    <section aria-label="Call" className="@container relative flex min-h-0 min-w-0 flex-col @3xl:rounded-xl @3xl:border @3xl:border-border @3xl:bg-surface">
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-fluid-4 pt-fluid-4">
        <Voice session={session} mode={mode} title={title} />
      </div>
      {cues && <CueSlot session={session} />}
      <div className="relative z-20 flex shrink-0 justify-center px-fluid-3 pt-fluid-3 pb-fluid-4">
        <CallControls session={session} mode={mode} detailsOpen={detailsOpen} onToggleDetails={onToggleDetails} {...controls} />
      </div>
      <Sheet open={detailsOpen} onOpenChange={(open) => open !== detailsOpen && onToggleDetails()}>
        <SheetPopup side="right">
          <SheetHeader>
            <SheetTitle>Details</SheetTitle>
          </SheetHeader>
          <SheetPanel>
            <CallDetails session={session} botName={botName} />
          </SheetPanel>
        </SheetPopup>
      </Sheet>
    </section>
  )
}
