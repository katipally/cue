import { AuthError, CorsError, NetworkError, RateLimitError, TimeoutError } from "@cue/core"
import { useCallback, useEffect, useRef, useState } from "react"
import { NoKeyError } from "@/lib/services"

export type DebriefErrorKind = "no-key" | "bad-key" | "rate-limit" | "network" | "failed"
export type DebriefState = { phase: "idle" } | { phase: "busy" } | { phase: "error"; kind: DebriefErrorKind }

export function errorKind(err: unknown): DebriefErrorKind {
  if (err instanceof NoKeyError) return "no-key"
  if (err instanceof AuthError) return "bad-key"
  if (err instanceof RateLimitError) return "rate-limit"
  if (err instanceof NetworkError || err instanceof CorsError || err instanceof TimeoutError) return "network"
  return "failed"
}

/**
 * One request at a time. With `auto` it starts when the page mounts and is aborted when the page unmounts,
 * so a StrictMode remount starts one live request. `auto` is decided once per call, never from the saved result.
 */
export function useDebrief(generate: ((signal: AbortSignal) => Promise<void>) | undefined, auto: boolean) {
  const [state, setState] = useState<DebriefState>({ phase: "idle" })
  const latest = useRef(generate)
  const pending = useRef<AbortController>(undefined)

  useEffect(() => {
    latest.current = generate
  })

  const run = useCallback(async () => {
    if (!latest.current || pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setState({ phase: "busy" })
    try {
      await latest.current(controller.signal)
      setState({ phase: "idle" })
    } catch (err) {
      if (!controller.signal.aborted) setState({ phase: "error", kind: errorKind(err) })
    } finally {
      if (pending.current === controller) pending.current = undefined
    }
  }, [])

  useEffect(() => {
    if (auto) void run()
    return () => {
      pending.current?.abort()
      pending.current = undefined
    }
  }, [auto, run])

  return { state, run }
}
