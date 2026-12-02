"use client"

import type { Settings } from "@cue/shared"
import { Button, cn, Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "@cue/ui"
import { useEffect } from "react"
import { Waveform } from "@/components/waveform"
import { DEFAULT_INPUT, useAudioInputs } from "@/lib/use-audio-inputs"
import { type MicStatus, useMicLevel } from "@/lib/use-mic-level"

const MIC_NOTE: Record<MicStatus, string> = {
  idle: "",
  starting: "Waiting for microphone permission.",
  live: "Say something. The wave should move.",
  denied: "Microphone access is blocked. Allow it in your browser's site settings, then retry.",
  missing: "No microphone found. Plug one in, then retry.",
  error: "Could not open the microphone.",
}

interface DevicePickerProps {
  /** The saved device id. Undefined means the system default. */
  value?: string
  /** The saved device's name, which finds it again if its id was reissued. */
  label?: string
  /** Gets the whole choice so the name is saved with the id. */
  onChange: (choice: Pick<Settings, "micDeviceId" | "micLabel">) => void
  /** Show a live level for the selected microphone. */
  meter?: boolean
  /** Ask for microphone permission as soon as this mounts. Otherwise a button asks. */
  autoRequest?: boolean
  size?: "default" | "sm"
  className?: string
}

/** Microphone choice from the browser's own list, with an optional live level meter. */
export function DevicePicker({ value, label, onChange, meter = false, autoRequest = false, size, className }: DevicePickerProps) {
  const { inputs, access, deviceId, unplugged, requestAccess, refresh } = useAudioInputs(value, label)
  const mic = useMicLevel({ deviceId, enabled: meter && (autoRequest || access === "granted") })

  // Names only appear once a stream has been opened.
  useEffect(() => {
    if (mic.status === "live") refresh()
  }, [mic.status, refresh])

  const needsRetry = access === "denied" || (meter && ["denied", "missing", "error"].includes(mic.status))
  const canAsk = access === "prompt" && !autoRequest
  const note = unplugged
    ? "Your saved microphone is not connected. Using the system default."
    : access === "denied"
      ? MIC_NOTE.denied
      : canAsk
        ? "Allow microphone access to pick one and see its level."
        : meter
          ? MIC_NOTE[mic.status]
          : ""

  return (
    <div className={cn("flex w-[min(100%,22rem)] min-w-0 flex-col gap-fluid-3", className)}>
      <Select
        value={deviceId ?? DEFAULT_INPUT}
        items={inputs.map((i) => ({ value: i.deviceId, label: i.label }))}
        disabled={access !== "granted"}
        onValueChange={(v) => {
          if (typeof v !== "string") return
          const pick = v === DEFAULT_INPUT ? undefined : inputs.find((i) => i.deviceId === v)
          onChange({ micDeviceId: pick?.deviceId, micLabel: pick?.label })
        }}
      >
        <SelectTrigger aria-label="Microphone" size={size} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectPopup>
          {inputs.map((i) => (
            <SelectItem key={i.deviceId} value={i.deviceId}>
              {i.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      {meter && <Waveform getLevel={mic.getLevel} active={mic.status === "live"} label="Microphone level" />}
      {note && (
        <p role="status" className="text-sm text-muted-foreground text-pretty">
          {note}
        </p>
      )}
      {(canAsk || needsRetry) && (
        <Button variant="outline" className="self-start" onClick={access === "granted" ? mic.retry : requestAccess}>
          {canAsk ? "Allow microphone" : "Retry"}
        </Button>
      )}
    </div>
  )
}
