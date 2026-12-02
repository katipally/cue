"use client"

import type { CallSession, SessionState } from "@cue/core"
import { useCallSession } from "@cue/core/react"
import type { CallMode } from "@cue/shared"
import { Button, Tooltip, TooltipPopup, TooltipTrigger } from "@cue/ui"
import { X } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { ChatScroller } from "@/components/chat/chat-scroller"
import { Composer, type MicStatus } from "@/components/chat/composer"
import { selAwaitingReply } from "@/components/chat/presence"

const OPEN_KEY = "cue.transcript.open"
const SPEAKING_LEVEL = 0.12
// The buyer may decline to answer a backchannel, so the dots must not wait forever.
const TYPING_MAX_MS = 15_000

const selSegments = (s: SessionState) => s.segments
const selTotal = (s: SessionState) => s.totalSegments
const selTriggerId = (s: SessionState) => s.currentCue?.trigger.segmentId
const selMic = (s: SessionState): MicStatus => (s.paused ? "paused" : s.muted ? "muted" : s.partials.rep || s.levels.rep > SPEAKING_LEVEL ? "speaking" : "listening")

/** Wide screens remember the choice across calls and start open; the narrow sheet always starts closed. */
export function useTranscriptOpen(compact: boolean) {
  const [wide, setWide] = useState(() => {
    try {
      return localStorage.getItem(OPEN_KEY) !== "0"
    } catch {
      return true
    }
  })
  const [sheet, setSheet] = useState(false)
  const setOpen = (open: boolean) => {
    if (compact) return setSheet(open)
    setWide(open)
    try {
      localStorage.setItem(OPEN_KEY, open ? "1" : "0")
    } catch {}
  }
  return [compact ? sheet : wide, setOpen] as const
}

function useTyping(session: CallSession, enabled: boolean) {
  const pending = useCallSession(session, selAwaitingReply)
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    setExpired(false)
    if (!pending) return
    const timer = setTimeout(() => setExpired(true), TYPING_MAX_MS)
    return () => clearTimeout(timer)
  }, [pending])
  return enabled && pending !== null && !expired
}

function PracticeComposer({ session }: { session: CallSession }) {
  const status = useCallSession(session, selMic)
  const getLevel = useCallback(() => session.getState().levels.rep, [session])
  return <Composer status={status} getLevel={getLevel} onSend={session.sendText} />
}

/** The call as a chat: the rep on the right, the other side on the left, new words streaming in. Practice adds a mic bar and typing. */
export function Conversation({ session, mode, botName, onClose }: { session: CallSession; mode: CallMode; botName?: string; onClose: () => void }) {
  const practice = mode === "practice"
  const segments = useCallSession(session, selSegments)
  const total = useCallSession(session, selTotal)
  const hitId = useCallSession(session, selTriggerId)
  const typing = useTyping(session, practice)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-fluid-2 rounded-xl border border-border bg-surface pb-fluid-3 shadow-lg @3xl:shadow-none">
      <header className="flex items-center justify-between gap-fluid-3 border-b border-border py-fluid-2 ps-fluid-4 pe-fluid-2">
        <h2 className="text-sm font-semibold">Transcript</h2>
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label="Close transcript" onClick={onClose} className="pointer-coarse:size-11" />}>
            <X />
          </TooltipTrigger>
          <TooltipPopup>Close transcript</TooltipPopup>
        </Tooltip>
      </header>
      <ChatScroller
        label="Conversation"
        segments={segments}
        total={total}
        otherName={practice ? (botName ?? "Buyer") : "Prospect"}
        bot={practice}
        typing={typing}
        hitId={practice ? undefined : hitId}
        empty={<p className="p-fluid-4 text-center text-muted-foreground text-pretty">Waiting for the first words.</p>}
      />
      {practice && <PracticeComposer session={session} />}
    </div>
  )
}
