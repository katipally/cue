import { useCallback, useEffect, useRef, useState } from "react"

export type MicStatus = "idle" | "starting" | "live" | "denied" | "missing" | "error"

const statusOf = (e: unknown): MicStatus =>
  e instanceof DOMException ? (e.name === "NotAllowedError" ? "denied" : e.name === "NotFoundError" ? "missing" : "error") : "error"

/**
 * Opens the microphone (the given device, or the system default) and exposes its level (0 to 1) through a getter that never re-renders.
 * Switching `deviceId` reopens it; tracks stop on unmount or while `enabled` is false.
 */
export function useMicLevel({ deviceId, enabled = true }: { deviceId?: string; enabled?: boolean } = {}) {
  const [status, setStatus] = useState<MicStatus>("idle")
  const levelRef = useRef(0)
  const cleanup = useRef<() => void>(() => {})
  const generation = useRef(0)

  const stop = useCallback(() => {
    generation.current++
    cleanup.current()
    cleanup.current = () => {}
    levelRef.current = 0
  }, [])

  const start = useCallback(async () => {
    stop()
    const mine = generation.current
    setStatus("starting")
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { deviceId: { exact: deviceId } } : true })
      if (mine !== generation.current) {
        for (const t of stream.getTracks()) t.stop()
        return
      }
      const ctx = new AudioContext()
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 1024
      ctx.createMediaStreamSource(stream).connect(analyser)
      const samples = new Float32Array(analyser.fftSize)
      let raf = 0
      const tick = () => {
        analyser.getFloatTimeDomainData(samples)
        let sum = 0
        for (const s of samples) sum += s * s
        // Speech sits around 0.05 to 0.2 RMS; the gain makes normal talking fill most of the range.
        levelRef.current = Math.min(1, Math.sqrt(sum / samples.length) * 5)
        raf = requestAnimationFrame(tick)
      }
      tick()
      cleanup.current = () => {
        cancelAnimationFrame(raf)
        for (const t of stream.getTracks()) t.stop()
        ctx.close()
      }
      setStatus("live")
    } catch (e) {
      if (mine === generation.current) setStatus(statusOf(e))
    }
  }, [stop, deviceId])

  useEffect(() => {
    if (!enabled) return setStatus("idle")
    start()
    return stop
  }, [start, stop, enabled])

  const getLevel = useCallback(() => levelRef.current, [])
  return { status, getLevel, retry: start }
}
