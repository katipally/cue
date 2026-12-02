"use client"

import { type CallSession, type SessionState, StoreQuotaError, StoreValidationError } from "@cue/core"
import { useCallSession } from "@cue/core/react"
import type { CallMode, CallRecord } from "@cue/shared"
import { Button, cn } from "@cue/ui"
import { useRouter } from "next/navigation"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useServices } from "@/lib/services"
import { downloadText } from "../post/export"
import { AudioNotice } from "./audio-controls"
import { CallPanel } from "./call-panel"
import { LeaveDialog, useLeaveGuard } from "./leave-guard"
import { Overlay } from "./overlay"
import { ShortcutsDialog } from "./shortcuts-dialog"
import { Conversation, useTranscriptOpen } from "./transcript"
import { usePopOut } from "./use-pop-out"

const selEnding = (s: SessionState) => s.status === "ending"

/** Letters act anywhere except while typing or over a dialog; Space also yields to the control that has focus. */
function useShortcuts(session: CallSession, enabled: boolean, toggleDetails: () => void, showHelp: () => void) {
  useEffect(() => {
    if (!enabled) return
    const { useCue: markUsed, skipCue } = session
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement
      if (target.closest("input, textarea, select, [contenteditable]")) return
      const cue = session.getState().currentCue
      switch (e.key.toLowerCase()) {
        case "u":
          if (cue) markUsed(cue.seq)
          break
        case "s":
          if (cue) skipCue(cue.seq)
          break
        case "n":
          session.nextQueued()
          break
        case "m":
          session.setMuted(!session.getState().muted)
          break
        case "d":
          toggleDetails()
          break
        case "?":
          showHelp()
          break
        case " ":
          if (target.closest("button, a, summary, [role=tab]")) return
          session.getState().paused ? session.resume() : session.pause()
          break
        default:
          return
      }
      e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [session, enabled, toggleDetails, showHelp])
}

function saveFailureMessage(error: unknown) {
  if (error instanceof StoreQuotaError) return "The call could not be saved because this device is out of storage. Free some space and try again, or download a copy."
  if (error instanceof StoreValidationError) return "The call could not be saved because its data is not valid. Download a copy to keep it."
  return "The call could not be saved. Try again, or download a copy to keep it."
}

const WIDE_REM = 56

/** True while the element is too narrow for the transcript beside the stage, which then becomes a sheet over it. */
function useCompact(ref: React.RefObject<HTMLElement | null>) {
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current!
    const measure = () => setCompact(el.clientWidth < WIDE_REM * Number.parseFloat(getComputedStyle(document.documentElement).fontSize))
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    return () => observer.disconnect()
  }, [ref])
  return compact
}

/** Sizes the element to the viewport space below everything above it, whatever the page header or banners take. */
function useFillViewport<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const fit = () => el.style.setProperty("--fill-height", `${Math.max(0, window.innerHeight - (el.getBoundingClientRect().top + window.scrollY))}px`)
    const above = new ResizeObserver(fit)
    for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) if (n.previousElementSibling) above.observe(n.previousElementSibling)
    window.addEventListener("resize", fit)
    fit()
    return () => {
      above.disconnect()
      window.removeEventListener("resize", fit)
    }
  }, [])
  return ref
}

export function Workspace({ session, mode, title, botName, cues, onRestart }: { session: CallSession; mode: CallMode; title: string; botName?: string; cues: boolean; onRestart: () => void }) {
  const router = useRouter()
  const { store } = useServices()
  const ending = useCallSession(session, selEnding)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [unsaved, setUnsaved] = useState<{ record: CallRecord; error?: unknown } | null>(null)
  const { popOut, open, close } = usePopOut(title)
  const root = useFillViewport<HTMLDivElement>()
  const compact = useCompact(root)
  const [transcriptOpen, setTranscriptOpen] = useTranscriptOpen(compact)
  const [leaving, setLeaving] = useLeaveGuard(session, !ending && !unsaved)

  useShortcuts(
    session,
    !helpOpen && !leaving,
    () => setDetailsOpen((o) => !o),
    () => setHelpOpen(true),
  )

  const finish = (record: CallRecord) => router.push(`/post?id=${encodeURIComponent(record.id)}`)

  const endCall = async () => {
    const { status } = session.getState()
    if (status === "ending") return
    close()
    const record = await session.end()
    // A call that never went live is not saved, so there is nothing to open in /post.
    if (status === "idle" || status === "preparing") return onRestart()
    const { error, saveError } = session.getState()
    if (error === "save-failed") setUnsaved({ record, error: saveError })
    else finish(record)
  }

  const retrySave = async () => {
    if (!unsaved) return
    try {
      await store.saveCall(unsaved.record)
      finish(unsaved.record)
    } catch (error) {
      setUnsaved({ record: unsaved.record, error })
    }
  }

  const backToWorkspace = () => {
    close()
    window.focus()
  }

  return (
    <div ref={root} className="@container">
    <div className="flex h-[var(--fill-height)] min-h-[clamp(24rem,60dvh,32rem)] flex-col gap-fluid-4 pb-[calc(env(safe-area-inset-bottom)+var(--spacing-fluid-4,1rem))]">
      <AudioNotice session={session} />

      {unsaved && (
        <div role="alert" className="flex flex-wrap items-center gap-fluid-3 rounded-xl border border-border bg-danger-soft p-fluid-4 text-sm">
          <p className="min-w-0 flex-1 basis-60 text-pretty">{saveFailureMessage(unsaved.error)}</p>
          {!(unsaved.error instanceof StoreValidationError) && (
            <Button size="sm" onClick={retrySave}>
              Try again
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => downloadText(`${unsaved.record.title}.json`, JSON.stringify(unsaved.record, null, 2), "application/json")}>
            Download a copy
          </Button>
        </div>
      )}

      <main
        className={cn(
          "relative grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] transition-[grid-template-columns] duration-base ease-out",
          compact ? "grid-cols-[minmax(0,1fr)]" : transcriptOpen ? "grid-cols-[clamp(20rem,35cqi,32rem)_minmax(0,1fr)]" : "grid-cols-[0rem_minmax(0,1fr)]",
        )}
      >
        <section
          aria-label="Transcript"
          inert={!transcriptOpen}
          className={cn(
            "min-h-0 min-w-0",
            compact
              ? cn("pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[72%] pb-[5.5rem] transition-[translate,opacity] duration-base ease-out", !transcriptOpen && "translate-y-8 opacity-0")
              : "overflow-hidden",
          )}
        >
          <div className={cn("pointer-events-auto flex h-full min-h-0 flex-col", !compact && "w-[clamp(20rem,35cqi,32rem)] pe-fluid-4")}>
            <Conversation session={session} mode={mode} botName={botName} onClose={() => setTranscriptOpen(false)} />
          </div>
        </section>
        <CallPanel
          session={session}
          mode={mode}
          title={title}
          botName={botName}
          cues={cues}
          ending={ending}
          poppedOut={popOut !== null}
          transcriptOpen={transcriptOpen}
          detailsOpen={detailsOpen}
          onToggleTranscript={() => setTranscriptOpen(!transcriptOpen)}
          onToggleDetails={() => setDetailsOpen((o) => !o)}
          onTogglePopOut={() => (popOut ? close() : void open())}
          onShowShortcuts={() => setHelpOpen(true)}
          onEnd={endCall}
        />
      </main>

      <ShortcutsDialog open={helpOpen} onOpenChange={setHelpOpen} />
      <LeaveDialog open={leaving} onOpenChange={setLeaving} onEnd={endCall} />

      {popOut?.kind === "panel" && <Overlay session={session} floating onBack={backToWorkspace} />}
      {popOut?.kind === "window" && createPortal(<Overlay session={session} floating={false} onBack={backToWorkspace} />, popOut.win.document.body)}
    </div>
    </div>
  )
}
