import { Check } from "lucide-react"
import { REQUIREMENT, type RequirementId, type RequirementStatus } from "@/lib/requirements"

export function RequirementLabel({ id }: { id: RequirementId }) {
  const { icon: Icon, label } = REQUIREMENT[id]
  return (
    <span className="inline-flex items-center gap-fluid-2">
      <Icon aria-hidden className="size-4 shrink-0 text-primary" />
      {label}
    </span>
  )
}

export function RequirementState({ status }: { status: RequirementStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
      {status.state === "done" && <Check aria-hidden className="size-4 shrink-0 text-success" />}
      {status.text}
    </span>
  )
}
