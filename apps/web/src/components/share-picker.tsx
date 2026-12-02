"use client"

import type { DisplaySurface } from "@cue/core"
import { canShareScreenAudio, detectPlatform } from "@cue/core"
import { Button, Menu, MenuItem, MenuPopup, MenuTrigger } from "@cue/ui"
import { ChevronDown, Monitor } from "lucide-react"
import type { ReactNode } from "react"
import { useSyncExternalStore } from "react"

export interface ShareOption {
  surface: DisplaySurface
  label: string
  note: string
}

const noSubscription = () => () => {}

/** What each kind of share can carry, worded for this device. */
function shareOptions(screenAudio: boolean): readonly ShareOption[] {
  return [
    { surface: "browser", label: "Tab (recommended)", note: "Pick the call tab and tick Share tab audio." },
    {
      surface: "monitor",
      label: "Entire screen",
      note: screenAudio ? "Hears all system audio. Tick Share system audio." : "No audio on this device. Use a tab instead.",
    },
    { surface: "window", label: "Window", note: "No audio in most setups. Use a tab, or the entire screen on Windows." },
  ]
}

/** The options for this device, resolved after hydration so server and client markup match. */
export function useShareOptions() {
  const screenAudio = useSyncExternalStore(noSubscription, () => canShareScreenAudio(detectPlatform()), () => false)
  return shareOptions(screenAudio)
}

interface SharePickerProps {
  /** Called inside the click, so the browser opens its picker for the user gesture. Do not await before sharing. */
  onShare: (surface: DisplaySurface) => void
  busy?: boolean
  disabled?: boolean
  variant?: "default" | "outline" | "ghost"
  children?: ReactNode
}

/** A menu of what to share. Choosing an item starts the share. */
export function SharePicker({ onShare, busy, disabled, variant = "outline", children = "Share" }: SharePickerProps) {
  const options = useShareOptions()
  return (
    <Menu>
      <MenuTrigger render={<Button variant={variant} loading={busy} disabled={disabled} />}>
        <Monitor />
        {children}
        <ChevronDown />
      </MenuTrigger>
      <MenuPopup align="start" className="max-w-[min(22rem,calc(100vw-2rem))]">
        {options.map((o) => (
          <MenuItem key={o.surface} onClick={() => onShare(o.surface)} className="h-auto flex-col items-start gap-0 py-1.5">
            <span className="font-medium">{o.label}</span>
            <span className="text-sm text-muted-foreground text-pretty">{o.note}</span>
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  )
}
