import type { CueType } from "@cue/shared"
import { cn } from "@cue/ui"
import { Activity, CircleHelp, ListChecks, Package, Shield, Swords } from "lucide-react"

/** Cue type is shown as a dot, an icon stroke and a label, never as a fill. */
export const CUE_META = {
  objection: { label: "Objection", icon: Shield, dot: "bg-cue-objection", ink: "text-cue-objection-foreground" },
  question: { label: "Question", icon: CircleHelp, dot: "bg-cue-question", ink: "text-cue-question-foreground" },
  competitor: { label: "Competitor", icon: Swords, dot: "bg-cue-competitor", ink: "text-cue-competitor-foreground" },
  signal: { label: "Signal", icon: Activity, dot: "bg-cue-signal", ink: "text-cue-signal-foreground" },
  product: { label: "Product", icon: Package, dot: "bg-cue-product", ink: "text-cue-product-foreground" },
  process: { label: "Process", icon: ListChecks, dot: "bg-cue-process", ink: "text-cue-process-foreground" },
} as const satisfies Record<CueType, unknown>

export function TypeDot({ type, className }: { type: CueType; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", CUE_META[type].dot, className)} />
}
