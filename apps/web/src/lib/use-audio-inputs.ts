"use client"

import { matchMic } from "@cue/core"
import { useCallback, useEffect, useState } from "react"

export interface AudioInput {
  deviceId: string
  label: string
}

/** Chrome's pseudo-device that follows the system setting. Selecting it means "no preference". */
export const DEFAULT_INPUT = "default"
const NO_INPUTS: AudioInput[] = [{ deviceId: DEFAULT_INPUT, label: "System default" }]

type MicAccess = "unknown" | "prompt" | "granted" | "denied"

/**
 * Chrome adds "default" and "communications" entries that repeat a real device. "communications" is dropped, "default" becomes
 * the first entry named after the device it points to, and Firefox and Safari, which have none, get one made up.
 */
export function toAudioInputs(devices: readonly MediaDeviceInfo[]): AudioInput[] {
  const seen = new Set<string>()
  const real: AudioInput[] = []
  let systemName = ""
  for (const d of devices) {
    if (d.kind !== "audioinput" || !d.deviceId || d.deviceId === "communications" || seen.has(d.deviceId)) continue
    seen.add(d.deviceId)
    if (d.deviceId === DEFAULT_INPUT) systemName = d.label.replace(/^default\s*-\s*/i, "")
    else real.push({ deviceId: d.deviceId, label: d.label || `Microphone ${real.length + 1}` })
  }
  return [{ deviceId: DEFAULT_INPUT, label: systemName ? `System default (${systemName})` : "System default" }, ...real]
}

/**
 * The microphones this browser offers, kept current on `devicechange`. Names stay blank until the page holds microphone permission,
 * which `requestAccess` asks for once. `deviceId` is what to open: the saved `selected` device (found by `label` when its id was reissued),
 * or undefined (system default) when it is "default" or no longer plugged in, in which case `unplugged` is true.
 * The saved choice is never overwritten, so it returns on replug.
 */
export function useAudioInputs(selected?: string, label?: string) {
  const [inputs, setInputs] = useState(NO_INPUTS)
  const [labelled, setLabelled] = useState(false)
  const [permission, setPermission] = useState<PermissionState>()
  const [loaded, setLoaded] = useState(false)
  const supported = typeof navigator !== "undefined" && !!navigator.mediaDevices?.enumerateDevices

  const refresh = useCallback(async () => {
    if (!supported) return
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      setInputs(toAudioInputs(devices))
      setLabelled(devices.some((d) => d.kind === "audioinput" && !!d.label))
    } catch {}
    setLoaded(true)
  }, [supported])

  useEffect(() => {
    if (!supported) return
    const { mediaDevices } = navigator
    refresh()
    mediaDevices.addEventListener("devicechange", refresh)
    let status: PermissionStatus | undefined
    const sync = () => {
      setPermission(status?.state)
      refresh()
    }
    // Firefox rejects the "microphone" name; the labels still tell whether access was granted.
    navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((s) => {
        status = s
        s.addEventListener("change", sync)
        setPermission(s.state)
      })
      .catch(() => {})
    return () => {
      mediaDevices.removeEventListener("devicechange", refresh)
      status?.removeEventListener("change", sync)
    }
  }, [supported, refresh])

  const requestAccess = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      for (const t of stream.getTracks()) t.stop()
      setPermission("granted")
    } catch (e) {
      if ((e as Error).name === "NotAllowedError") setPermission("denied")
    }
    await refresh()
  }, [refresh])

  const access: MicAccess = !loaded ? "unknown" : permission === "denied" ? "denied" : labelled || permission === "granted" ? "granted" : "prompt"
  const wanted = !!selected && selected !== DEFAULT_INPUT
  const match = wanted ? matchMic(inputs, { deviceId: selected, label }) : undefined
  const unplugged = wanted && access === "granted" && !match
  const deviceId = wanted && !unplugged ? (match?.deviceId ?? selected) : undefined
  return { inputs, access, deviceId, unplugged, requestAccess, refresh }
}
