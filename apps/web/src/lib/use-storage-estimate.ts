import { useEffect, useState } from "react"

/** Bytes this origin uses, or null when the browser cannot say. */
export function useStorageEstimate(refreshKey?: unknown): number | null {
  const [usage, setUsage] = useState<number | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshKey is the caller's signal to measure again
  useEffect(() => {
    let live = true
    navigator.storage?.estimate?.().then((e) => live && setUsage(e.usage ?? null), () => {})
    return () => {
      live = false
    }
  }, [refreshKey])
  return usage
}
