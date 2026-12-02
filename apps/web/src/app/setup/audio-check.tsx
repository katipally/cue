"use client"

import { type DisplaySurface, DisplaySource, NoTabAudioError } from "@cue/core"
import { Button } from "@cue/ui"
import { Check } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { DevicePicker } from "@/components/device-picker"
import { SharePicker } from "@/components/share-picker"
import { Waveform } from "@/components/waveform"
import { useCapabilities } from "@/lib/services"
import { useSettings } from "@/lib/use-settings"

type Share = { name: "idle" | "sharing" | "ok" | "cancelled" | "error" } | { name: "no-audio"; message: string }

const SHARE_NOTE = {
  idle: "Choose what your call plays in. Cue hears its audio, never your screen.",
  sharing: "Waiting for you to pick something to share.",
  ok: "Audio came through. Play something in the call and the wave should move.",
  cancelled: "Sharing was cancelled. Try again when you are ready.",
  error: "Could not capture the audio. Try again.",
} as const

export function AudioCheck() {
  const capabilities = useCapabilities()
  const { settings, update } = useSettings()
  const [share, setShare] = useState<Share>({ name: "idle" })
  const source = useRef<DisplaySource | undefined>(undefined)

  const stop = useCallback(() => {
    source.current?.stop()
    source.current = undefined
  }, [])
  useEffect(() => stop, [stop])

  /** Runs inside the click: the browser only opens the share picker for a user gesture. */
  const test = useCallback(
    async (surface: DisplaySurface) => {
      stop()
      const next = new DisplaySource({ surface })
      source.current = next
      setShare({ name: "sharing" })
      try {
        await next.start()
        if (source.current !== next) return next.stop()
        next.onEnded(() => {
          if (source.current === next) {
            source.current = undefined
            setShare({ name: "idle" })
          }
        })
        setShare({ name: "ok" })
      } catch (e) {
        next.stop()
        if (source.current !== next) return
        source.current = undefined
        setShare(
          e instanceof NoTabAudioError
            ? { name: "no-audio", message: e.message }
            : { name: e instanceof DOMException && e.name === "NotAllowedError" ? "cancelled" : "error" },
        )
      }
    },
    [stop],
  )

  return (
    <div className="flex flex-col gap-fluid-6">
      <div className="flex flex-col gap-fluid-3 rounded-xl border border-border bg-surface p-fluid-5">
        <span className="text-sm font-medium text-muted-foreground">Microphone</span>
        {settings && <DevicePicker value={settings.micDeviceId} label={settings.micLabel} onChange={update} meter autoRequest />}
      </div>

      <div className="flex flex-col gap-fluid-3 rounded-xl border border-border bg-surface p-fluid-5">
        <span className="text-sm font-medium text-muted-foreground">The other side of the call</span>
        {share.name === "ok" && <Waveform getLevel={() => source.current?.level() ?? 0} active label="Shared audio level" />}
        <div className="flex flex-wrap items-center gap-fluid-2">
          <SharePicker busy={share.name === "sharing"} disabled={!capabilities.tabAudio} onShare={test}>
            {share.name === "ok" ? "Share something else" : "Share a tab or screen"}
          </SharePicker>
          {share.name === "ok" && (
            <>
              <Check aria-hidden className="size-4 text-success" />
              <Button variant="ghost" onClick={() => { stop(); setShare({ name: "idle" }) }}>
                Stop
              </Button>
            </>
          )}
        </div>
        <p role="status" className="text-sm text-muted-foreground text-pretty">
          {!capabilities.tabAudio
            ? "Sharing needs Chrome or Edge on desktop. Without it Cue hears your microphone only."
            : share.name === "no-audio"
              ? share.message
              : SHARE_NOTE[share.name]}
        </p>
      </div>
    </div>
  )
}
