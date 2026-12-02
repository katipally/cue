"use client"

import type { CallSession } from "@cue/core"
import { Button, Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from "@cue/ui"
import { useEffect, useState } from "react"

const isLeavingLink = (a: HTMLAnchorElement) =>
  a.origin === location.origin && a.target !== "_blank" && !a.hasAttribute("download") && a.pathname + a.search !== location.pathname + location.search

/**
 * While `active`, saves a checkpoint when the page is hidden and turns in-app link clicks into
 * a `blocked` prompt. Hard navigations are covered by the checkpoint alone.
 */
export function useLeaveGuard(session: CallSession, active: boolean) {
  const [blocked, setBlocked] = useState(false)

  useEffect(() => {
    if (!active) return
    const checkpoint = () => void session.checkpoint()
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const link = (e.target as Element).closest<HTMLAnchorElement>("a[href]")
      if (!link || !isLeavingLink(link)) return
      // Capture phase, so the router never sees the click.
      e.preventDefault()
      e.stopPropagation()
      setBlocked(true)
    }
    window.addEventListener("pagehide", checkpoint)
    document.addEventListener("click", onClick, true)
    return () => {
      window.removeEventListener("pagehide", checkpoint)
      document.removeEventListener("click", onClick, true)
    }
  }, [session, active])

  return [blocked, setBlocked] as const
}

export function LeaveDialog({ open, onOpenChange, onEnd }: { open: boolean; onOpenChange: (open: boolean) => void; onEnd: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-sm" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Leave this call?</DialogTitle>
          <DialogDescription>The call is still running. End it to save the transcript and cues, or keep going.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Keep call going
          </Button>
          <Button
            onClick={() => {
              onOpenChange(false)
              onEnd()
            }}
          >
            End and save
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
