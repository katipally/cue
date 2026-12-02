"use client"

import type { Settings } from "@cue/shared"
import { useEffect } from "react"
import { useSettings } from "@/lib/use-settings"

const MOTION = { system: null, on: "reduce", off: "full" } as const

export function applyMotion(pref: Settings["reducedMotion"]) {
  const value = MOTION[pref]
  if (value) document.documentElement.dataset.motion = value
  else delete document.documentElement.dataset.motion
}

/** Applies the stored motion preference to <html>. Theme is owned by next-themes. */
export function AppearanceSync() {
  const { settings } = useSettings()
  useEffect(() => {
    if (settings) applyMotion(settings.reducedMotion)
  }, [settings])
  return null
}
