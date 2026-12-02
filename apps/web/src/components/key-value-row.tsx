import { cn } from "@cue/ui"
import type { ReactNode } from "react"

/** Rows share one hairline-divided surface. */
export function RowGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface", className)}>{children}</div>
}

interface KeyValueRowProps {
  label: ReactNode
  description?: ReactNode
  /** The control, aligned right when the row is wide and stacked under the label when it is narrow. */
  children?: ReactNode
  /** Full-width content under the row, such as a progress bar. */
  footer?: ReactNode
  /** Associates the label with a control by id. */
  htmlFor?: string
}

export function KeyValueRow({ label, description, children, footer, htmlFor }: KeyValueRowProps) {
  const labelClass = "font-medium [overflow-wrap:anywhere]"
  return (
    <div className="@container px-fluid-5 py-fluid-4">
      <div className="grid gap-fluid-3 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-fluid-6">
        <div className="flex min-w-0 flex-col gap-0.5">
          {htmlFor ? (
            <label htmlFor={htmlFor} className={labelClass}>
              {label}
            </label>
          ) : (
            <div className={labelClass}>{label}</div>
          )}
          {description && <div className="text-sm text-muted-foreground text-pretty">{description}</div>}
        </div>
        {children && <div className="flex min-w-0 flex-wrap items-center gap-fluid-2 @lg:justify-end">{children}</div>}
      </div>
      {footer && <div className="mt-fluid-3">{footer}</div>}
    </div>
  )
}
