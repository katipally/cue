import { cn } from "@cue/ui"
import Link from "next/link"

const BARS = [
  { x: 2, y: 15, h: 10, lit: false },
  { x: 10, y: 8, h: 24, lit: true },
  { x: 18, y: 3, h: 34, lit: true },
  { x: 26, y: 10, h: 20, lit: false },
  { x: 34, y: 15, h: 10, lit: false },
]

export function Wordmark({ className }: { className?: string }) {
  return (
    <Link href="/" aria-label="Cue, home" className={cn("inline-flex min-h-11 items-center gap-2 rounded-md font-display text-lg font-semibold tracking-tight", className)}>
      <svg viewBox="0 0 40 40" aria-hidden className="size-6">
        {BARS.map((b) => (
          <rect key={b.x} x={b.x} y={b.y} width="5" height={b.h} rx="2.5" className={b.lit ? "fill-accent" : "fill-muted-foreground"} />
        ))}
      </svg>
      Cue
    </Link>
  )
}
