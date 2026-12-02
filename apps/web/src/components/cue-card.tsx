import type { Cue, CueStatus } from "@cue/shared"
import { Button, cn } from "@cue/ui"
import { Check, ChevronDown, X } from "lucide-react"
import { LatencyPill } from "./latency-pill"
import { CUE_META, TypeDot } from "./type-dot"

interface CueCardProps {
  cue: Cue
  /** `used` shows the delivered confirmation in place of the actions; any other status that is not `open` is on its way out. */
  status?: CueStatus
  onUse?: (cue: Cue) => void
  onSkip?: (cue: Cue) => void
  /** Drops the Why row, for small surfaces like the pop-out. */
  compact?: boolean
  className?: string
}

/** What to say, first. The reasoning behind it sits in the collapsed Why row. */
export function CueCard({ cue, status = "open", onUse, onSkip, compact, className }: CueCardProps) {
  const { label } = CUE_META[cue.type]
  const leaving = status !== "open"
  return (
    <article
      aria-label={`${label} cue: ${cue.title}`}
      data-status={status}
      className={cn(
        "flex min-w-0 flex-col gap-fluid-2 self-start rounded-xl border border-border bg-surface-raised p-fluid-4 text-foreground shadow-md",
        leaving && "ds-leave",
        className,
      )}
    >
      <header className="flex min-h-8 items-center gap-2 text-sm font-medium text-muted-foreground">
        <TypeDot type={cue.type} />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {status === "used" ? (
          <span className="inline-flex items-center gap-1.5 text-success">
            <Check aria-hidden className="ds-check size-4" />
            Used
          </span>
        ) : (
          !leaving &&
          (onUse || onSkip) && (
            <span className="flex shrink-0 items-center gap-1">
              {onUse && (
                <Button size="icon-sm" variant="ghost" aria-label="Mark as used" onClick={() => onUse(cue)}>
                  <Check />
                </Button>
              )}
              {onSkip && (
                <Button size="icon-sm" variant="ghost" aria-label="Dismiss" onClick={() => onSkip(cue)}>
                  <X />
                </Button>
              )}
            </span>
          )
        )}
      </header>
      <p className="line-clamp-3 font-display text-lg font-semibold leading-snug tracking-tight text-pretty [overflow-wrap:anywhere]">{cue.say}</p>
      {!compact && (
        <details className="group text-sm text-muted-foreground">
          <summary className="inline-flex w-fit cursor-pointer list-none items-center gap-1 rounded-md py-1 outline-none select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            Why
            <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className="flex flex-col gap-1.5 pt-1.5 text-pretty [overflow-wrap:anywhere]">
            <p className="font-medium text-foreground">{cue.title}</p>
            <p>{cue.why}</p>
            {cue.source?.doc && (
              <p className="min-w-0 truncate text-xs">
                Source <b className="font-medium text-foreground">{cue.source.doc}</b>
              </p>
            )}
            <p className="min-w-0 truncate text-xs">
              Heard <b className="font-medium text-foreground">&ldquo;{cue.trigger.text}&rdquo;</b>
            </p>
            <LatencyPill ms={cue.latency.total} className="w-fit" />
          </div>
        </details>
      )}
    </article>
  )
}
