"use client"

import type { CallSession, SessionState } from "@cue/core"
import { useCallSession } from "@cue/core/react"
import type { CallMode } from "@cue/shared"
import { Button, Menu, MenuItem, MenuPopup, MenuTrigger, Spinner, Tooltip, TooltipPopup, TooltipTrigger } from "@cue/ui"
import { Captions, Ellipsis, Info, Keyboard, PhoneOff, Pause, PictureInPicture2, Play } from "lucide-react"
import { MicControl, ShareControl } from "./audio-controls"
import { CapsuleButton } from "./capsule-button"

const selPaused = (s: SessionState) => s.paused

interface CallControlsProps {
  session: CallSession
  mode: CallMode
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

/** Every in-call control in one pill. The details button folds into the More menu when the stage is narrow. */
export function CallControls({ session, mode, ending, poppedOut, transcriptOpen, detailsOpen, onToggleTranscript, onToggleDetails, onTogglePopOut, onShowShortcuts, onEnd }: CallControlsProps) {
  const paused = useCallSession(session, selPaused)
  return (
    <fieldset aria-label="Call controls" className="m-0 flex min-w-0 max-w-full items-center gap-0.5 rounded-full border border-border bg-surface-raised p-1 shadow-lg @min-[26rem]:gap-1 @min-[26rem]:p-1.5">
      <MicControl session={session} />
      <CapsuleButton label={paused ? "Resume" : "Pause"} hint="Space" onClick={() => (paused ? session.resume() : session.pause())}>
        {paused ? <Play /> : <Pause />}
      </CapsuleButton>
      {mode === "live" && <ShareControl session={session} />}
      <CapsuleButton label="Transcript" aria-pressed={transcriptOpen} tone={transcriptOpen ? "on" : undefined} onClick={onToggleTranscript}>
        <Captions />
      </CapsuleButton>
      <CapsuleButton label="Details" hint="D" aria-pressed={detailsOpen} tone={detailsOpen ? "on" : undefined} onClick={onToggleDetails} className="hidden @min-[26rem]:inline-flex">
        <Info />
      </CapsuleButton>
      <Menu>
        <CapsuleButton label="More" render={<MenuTrigger />}>
          <Ellipsis />
        </CapsuleButton>
        <MenuPopup side="top" sideOffset={12} align="end">
          <MenuItem onClick={onToggleDetails}>
            <Info />
            Details
          </MenuItem>
          <MenuItem onClick={onTogglePopOut}>
            <PictureInPicture2 />
            {poppedOut ? "Bring the call back" : "Pop out"}
          </MenuItem>
          <MenuItem onClick={onShowShortcuts}>
            <Keyboard />
            Keyboard shortcuts
          </MenuItem>
        </MenuPopup>
      </Menu>
      <Tooltip>
        {/* Not disabled while ending, so keyboard focus stays on the button. */}
        <TooltipTrigger
          render={<Button variant="destructive" aria-label="End call" aria-busy={ending} onClick={() => !ending && onEnd()} className="ms-1 h-11 w-11 rounded-full before:rounded-full @min-[22rem]:w-14 sm:h-11 [&_svg:not([class*='size-'])]:size-5 sm:[&_svg:not([class*='size-'])]:size-5" />}
        >
          {ending ? <Spinner aria-hidden /> : <PhoneOff />}
        </TooltipTrigger>
        <TooltipPopup>End call</TooltipPopup>
      </Tooltip>
      <span role="status" className="sr-only">
        {ending && "Saving the call"}
      </span>
    </fieldset>
  )
}
