"use client"

import { type CallSession, DisplaySource, MicSource, NoTabAudioError, type SessionState } from "@cue/core"
import { useCallSession } from "@cue/core/react"
import type { DisplaySurface } from "@cue/core"
import { cn, Menu, MenuItem, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger, toastManager } from "@cue/ui"
import { ChevronUp, Mic, MicOff, MonitorOff, MonitorUp } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { useShareOptions } from "@/components/share-picker"
import { DEFAULT_INPUT, useAudioInputs } from "@/lib/use-audio-inputs"
import { useSettings } from "@/lib/use-settings"
import { CapsuleButton } from "./capsule-button"

const selShare = (s: SessionState) => (s.sources.prospect ? (s.sources.prospect.hasAudio ? "audio" : "silent") : "off")
const selRep = (s: SessionState) => s.sources.rep
const selMicEnded = (s: SessionState) => (s.sourceError?.speaker === "rep" && s.sourceError.code === "source-ended" ? s.sourceError : null)

/** The one way to start, change or stop the prospect's shared audio during a call. */
function useShare(session: CallSession) {
  const [asking, setAsking] = useState(false)
  const share = useCallback(
    (surface: DisplaySurface) => {
      setAsking(true)
      // Called inside the click: addSource starts the source before awaiting, which is what lets the browser open its picker.
      void session.addSource("prospect", new DisplaySource({ surface })).finally(() => setAsking(false))
    },
    [session],
  )
  const stop = useCallback(() => session.removeSource("prospect"), [session])
  return { asking, share, stop }
}

function problemOf({ sourceError: e, sources }: SessionState): string | null {
  if (e?.speaker === "prospect") {
    if (e.code === "no-tab-audio") return new NoTabAudioError(e.surface).message
    return e.code === "source-ended" ? "Sharing stopped. Share again to bring the prospect back." : "Sharing was cancelled."
  }
  if (e?.speaker === "rep" && e.code === "mic-denied") return "Could not open that microphone. Check its permission or pick another."
  if (sources.rep?.fellBack) return `Your chosen microphone was not found. Using ${sources.rep.label} instead. Pick another from the microphone menu.`
  if (sources.prospect && !sources.prospect.hasAudio) return new NoTabAudioError(sources.prospect.surface).message
  return null
}

/** Says what is wrong with the call's audio, if anything. */
export function AudioNotice({ session }: { session: CallSession }) {
  const problem = useCallSession(session, problemOf)
  if (!problem) return null
  return (
    <p role="status" className="flex items-start gap-fluid-2 rounded-xl border border-border bg-warning-soft p-fluid-3 text-sm text-pretty">
      <MonitorOff aria-hidden className="mt-0.5 size-4 shrink-0 text-warning-foreground" />
      {problem}
    </p>
  )
}

const selMuted = (s: SessionState) => s.muted

const MENU_WIDTH = "max-w-[min(22rem,calc(100vw-2rem))]"

/** Mute, and a chevron that switches the rep's microphone mid-call. */
export function MicControl({ session }: { session: CallSession }) {
  const { settings, update } = useSettings()
  const { inputs, access, deviceId, requestAccess } = useAudioInputs(settings?.micDeviceId, settings?.micLabel)
  const muted = useCallSession(session, selMuted)
  const ended = useCallSession(session, selMicEnded)
  const live = useCallSession(session, selRep)

  const pick = async (id: unknown) => {
    const input = id === DEFAULT_INPUT ? undefined : inputs.find((i) => i.deviceId === id)
    const choice = { micDeviceId: input?.deviceId, micLabel: input?.label }
    if (await session.replaceSource("rep", new MicSource({ deviceId: choice.micDeviceId, label: choice.micLabel }))) update(choice)
  }

  // An unplugged microphone ends its source; carry on with the system default and keep the saved choice for when it returns.
  useEffect(() => {
    if (!ended) return
    toastManager.add({ title: "Microphone disconnected", description: "Switched to the system default.", type: "warning" })
    void session.replaceSource("rep", new MicSource())
  }, [ended, session])

  const tone = muted ? "danger" : undefined
  return (
    <div className={cn("flex items-center rounded-full transition-colors duration-fast", muted && "bg-danger-soft")}>
      <CapsuleButton label={muted ? "Unmute" : "Mute"} hint="M" tone={tone} onClick={() => session.setMuted(!muted)}>
        {muted ? <MicOff /> : <Mic />}
      </CapsuleButton>
      <Menu>
        <CapsuleButton label="Choose microphone" tone={tone} className="-ms-2 h-11 w-7" render={<MenuTrigger />}>
          <ChevronUp />
        </CapsuleButton>
        <MenuPopup side="top" sideOffset={12} className={MENU_WIDTH}>
          <MenuRadioGroup value={deviceId ?? DEFAULT_INPUT} onValueChange={pick}>
            {inputs.map((i) => (
              <MenuRadioItem key={i.deviceId} value={i.deviceId} disabled={access !== "granted"}>
                {i.label}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
          {access !== "granted" && (
            <>
              <MenuSeparator />
              <MenuItem onClick={requestAccess}>Allow microphone access</MenuItem>
            </>
          )}
        </MenuPopup>
      </Menu>
      {live && (
        <span data-testid="active-mic" data-device-id={live.deviceId} className="sr-only">
          Active microphone: {live.label}
        </span>
      )}
    </div>
  )
}

/** Share, change or stop the prospect's tab or screen audio. */
export function ShareControl({ session }: { session: CallSession }) {
  const { asking, share, stop } = useShare(session)
  const sharing = useCallSession(session, selShare) !== "off"
  const options = useShareOptions()
  return (
    <Menu>
      <CapsuleButton label={sharing ? "Change share" : "Share tab or screen"} tone={sharing ? "on" : undefined} loading={asking} render={<MenuTrigger />}>
        <MonitorUp />
      </CapsuleButton>
      <MenuPopup side="top" sideOffset={12} className={MENU_WIDTH}>
        {options.map((o) => (
          <MenuItem key={o.surface} onClick={() => share(o.surface)} className="h-auto flex-col items-start gap-0 py-1.5">
            <span className="font-medium">{o.label}</span>
            <span className="text-sm text-muted-foreground text-pretty">{o.note}</span>
          </MenuItem>
        ))}
        {sharing && (
          <>
            <MenuSeparator />
            <MenuItem variant="destructive" onClick={stop}>
              Stop sharing
            </MenuItem>
          </>
        )}
      </MenuPopup>
    </Menu>
  )
}
