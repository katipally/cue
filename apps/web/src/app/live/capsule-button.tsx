"use client"

import { Button, type ButtonProps, cn, Kbd, Tooltip, TooltipPopup, TooltipTrigger } from "@cue/ui"

const TONE = {
  on: "bg-accent-soft text-foreground hover:bg-accent-soft",
  danger: "bg-danger-soft text-danger-foreground hover:bg-danger-soft",
} as const

interface CapsuleButtonProps extends ButtonProps {
  /** Names the button for assistive tech and in its tooltip. */
  label: string
  /** The keyboard shortcut, shown in the tooltip. */
  hint?: string
  tone?: keyof typeof TONE
}

/** A round icon button for the call capsule: 44px target, tooltip, and a tint when it holds a state. */
export function CapsuleButton({ label, hint, tone, className, children, ...props }: CapsuleButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost" aria-label={label} className={cn("size-11 rounded-full before:rounded-full sm:size-11 [&_svg:not([class*='size-'])]:size-5 sm:[&_svg:not([class*='size-'])]:size-5", tone && TONE[tone], className)} {...props} />}
      >
        {children}
      </TooltipTrigger>
      <TooltipPopup className="items-center gap-2">
        {label}
        {hint && <Kbd>{hint}</Kbd>}
      </TooltipPopup>
    </Tooltip>
  )
}
