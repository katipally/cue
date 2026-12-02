"use client"

import { Button } from "@cue/ui"
import { GraduationCap, MessagesSquare, Radio, X } from "lucide-react"
import { useEffect, useState } from "react"

const HIDDEN_KEY = "cue.guide.hidden"

/** `open` is null until storage is read, so the server and first client render match. */
export function useGuide() {
  const [open, setOpenState] = useState<boolean | null>(null)
  useEffect(() => {
    let hidden = false
    try {
      hidden = localStorage.getItem(HIDDEN_KEY) === "1"
    } catch {}
    setOpenState(!hidden)
  }, [])
  const setOpen = (next: boolean) => {
    setOpenState(next)
    try {
      if (next) localStorage.removeItem(HIDDEN_KEY)
      else localStorage.setItem(HIDDEN_KEY, "1")
    } catch {}
  }
  return { loaded: open !== null, open: open ?? false, setOpen }
}

export const MODES = [
  {
    id: "coach",
    icon: GraduationCap,
    title: "Learn with a coach",
    promise: "Talks back and teaches one skill at a time.",
    bullets: ["Drills and scores you as you go", "A learning report after the call", "Theo (discovery), Ray (objections), Nora (closing)"],
  },
  {
    id: "buyer",
    icon: MessagesSquare,
    title: "Practice with a buyer",
    promise: "An AI buyer talks back and pushes back while you sell.",
    bullets: ["Cue cards suggest what to say", "A sales debrief after the call", "Dana, Marcus, Sam"],
  },
  {
    id: "real",
    icon: Radio,
    title: "Real call",
    promise: "A silent copilot for your actual Zoom or Meet in Chrome. It never speaks.",
    bullets: ["Hears you (mic) and the other side (share the call tab with tab audio)", "One cue card at a time, grounded in your docs", "Add your product docs first"],
  },
] as const

export function HowCueWorks({ onHide }: { onHide: () => void }) {
  return (
    <section aria-labelledby="how-title" className="flex flex-col gap-fluid-4 rounded-2xl border border-border bg-surface-sunken p-fluid-4">
      <div className="flex items-start gap-fluid-3">
        <h2 id="how-title" className="min-w-0 flex-1 font-display text-lg font-semibold leading-snug text-balance">
          How Cue works
        </h2>
        <Button variant="ghost" size="icon-sm" aria-label="Hide how Cue works" onClick={onHide}>
          <X />
        </Button>
      </div>
      <ul className="grid list-none grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-fluid-3 p-0">
        {MODES.map(({ id, icon: Icon, title, promise, bullets }) => (
          <li key={id} className="flex min-w-0 flex-col gap-fluid-2 rounded-xl border border-border bg-surface p-fluid-4">
            <h3 className="flex items-center gap-fluid-2 font-medium">
              <Icon aria-hidden className="size-4 shrink-0 text-primary" />
              {title}
            </h3>
            <p className="text-sm text-pretty">{promise}</p>
            <ul className="flex list-disc flex-col gap-1 pl-fluid-4 text-sm text-muted-foreground marker:text-border-strong">
              {bullets.map((b) => (
                <li key={b} className="text-pretty">
                  {b}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  )
}
