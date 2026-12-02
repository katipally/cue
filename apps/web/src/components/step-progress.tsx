import { cn } from "@cue/ui"

/** 1-based `step` of `total`. */
export function StepProgress({ step, total, className }: { step: number; total: number; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-fluid-2", className)}>
      <p className="text-sm text-muted-foreground">
        Step <span className="font-mono tabular-nums">{step}</span> of <span className="font-mono tabular-nums">{total}</span>
      </p>
      <div
        role="progressbar"
        aria-label="Setup progress"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={step}
        aria-valuetext={`Step ${step} of ${total}`}
        className="grid gap-1.5"
        style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }}
      >
        {[...Array(total).keys()].map((n) => (
          <span key={n} data-done={n < step ? "" : undefined} className="h-0.5 rounded-full bg-border-strong transition-colors duration-base data-done:bg-foreground" />
        ))}
      </div>
    </div>
  )
}
