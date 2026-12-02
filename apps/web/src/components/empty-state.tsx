import { cn } from "@cue/ui"
import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

interface EmptyStateProps {
  title: string
  description: string
  icon?: LucideIcon
  action?: ReactNode
  className?: string
}

export function EmptyState({ title, description, icon: Icon, action, className }: EmptyStateProps) {
  return (
    <div className={cn("flex max-w-lg flex-col items-start gap-fluid-4 rounded-xl border border-border bg-surface p-fluid-6", className)}>
      {Icon && <Icon aria-hidden className="size-6 text-muted-foreground" />}
      <div className="flex flex-col gap-fluid-2">
        <h2 className="font-display text-xl font-semibold leading-snug tracking-tight text-balance">{title}</h2>
        <p className="text-sm text-muted-foreground text-pretty">{description}</p>
      </div>
      {action}
    </div>
  )
}
