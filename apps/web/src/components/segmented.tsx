import { cn } from "@cue/ui"
import { useId } from "react"

interface SegmentedProps<T extends string> {
  value: T
  onChange: (value: T) => void
  options: readonly { value: T; label: string }[]
  /** Names the group for assistive tech. */
  label: string
  className?: string
}

/** Native radios, so arrow keys, roving focus and form semantics come from the browser. */
export function Segmented<T extends string>({ value, onChange, options, label, className }: SegmentedProps<T>) {
  const name = useId()
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("flex w-fit max-w-full flex-wrap gap-0.5 rounded-lg border border-border bg-surface-sunken p-0.5", className)}
    >
      {options.map((o) => (
        <label
          key={o.value}
          className="flex min-h-9 flex-auto cursor-pointer items-center justify-center whitespace-nowrap rounded-md px-fluid-3 text-sm font-medium text-muted-foreground transition-colors duration-fast hover:text-foreground has-checked:bg-surface-raised has-checked:text-foreground has-checked:shadow-sm has-focus-visible:outline-2 has-focus-visible:outline-ring"
        >
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={o.value === value}
            onChange={() => onChange(o.value)}
            className="sr-only"
          />
          {o.label}
        </label>
      ))}
    </div>
  )
}
