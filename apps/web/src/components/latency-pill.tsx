import { cn } from "@cue/ui"

const LATENCY_GOOD_MS = 800
const LATENCY_SLOW_MS = 1200

export type LatencyLevel = "good" | "ok" | "bad"

export const latencyLevel = (ms: number): LatencyLevel => (ms < LATENCY_GOOD_MS ? "good" : ms <= LATENCY_SLOW_MS ? "ok" : "bad")

const DOT: Record<LatencyLevel, string> = { good: "bg-lat-good", ok: "bg-lat-ok", bad: "bg-lat-bad" }
const WORD: Record<LatencyLevel, string> = { good: "fast", ok: "moderate", bad: "slow" }

export function LatencyPill({ ms, className }: { ms: number; className?: string }) {
  const level = latencyLevel(ms)
  const rounded = Math.round(ms)
  return (
    <span
      data-level={level}
      role="img"
      aria-label={`${rounded} milliseconds, ${WORD[level]}`}
      className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground", className)}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", DOT[level])} />
      <span aria-hidden className="font-mono tabular-nums">
        {rounded} ms
      </span>
    </span>
  )
}
