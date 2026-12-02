import type { TranscriptSegment } from "@cue/shared"
import { cn } from "@cue/ui"
import { memo } from "react"
import { formatClock } from "@/app/live/clock"

function Avatar({ bot, name }: { bot: boolean; name: string }) {
  return bot ? (
    <span aria-hidden className="ds-orb ds-orb--idle shrink-0" style={{ "--orb-size": "1.75rem", "--orb-level": 0 } as React.CSSProperties} />
  ) : (
    <span aria-hidden className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground">
      {name.charAt(0)}
    </span>
  )
}

const AVATAR_SLOT = <span aria-hidden className="size-7 shrink-0" />

export interface BubbleProps {
  segment: TranscriptSegment
  /** Starts a run of messages from one speaker: gets spacing above and the avatar. */
  first: boolean
  /** The other side is the AI buyer, shown with the orb rather than an initial. */
  bot: boolean
  name: string
  hit?: boolean
  enter?: boolean
}

/** The rep sits on the right; whoever they talk to on the left. An unfinished line is a ghost that solidifies when final. */
export const Bubble = memo(function Bubble({ segment, first, bot, name, hit, enter = true }: BubbleProps) {
  const self = segment.speaker === "rep"
  const ghost = !segment.isFinal
  return (
    <li
      data-speaker={segment.speaker}
      data-ghost={ghost}
      data-segment-id={segment.id}
      className={cn(
        "group flex items-end gap-2 py-0.5 [contain-intrinsic-size:auto_3rem] [content-visibility:auto]",
        self ? "justify-end" : "justify-start",
        first && "mt-fluid-3 first:mt-0",
      )}
    >
      {!self && (first ? <Avatar bot={bot} name={name} /> : AVATAR_SLOT)}
      <div className={cn("relative min-w-0 max-w-[min(65ch,80%)]", enter && "ds-bubble-in")}>
        <p
          className={cn(
            "rounded-2xl border px-fluid-3 py-fluid-2 text-base leading-relaxed text-pretty transition-colors duration-base [overflow-wrap:anywhere]",
            self ? "rounded-ee-md" : "rounded-es-md",
            ghost
              ? "border-dashed border-border-strong bg-transparent text-muted-foreground"
              : cn("text-foreground", self ? "border-transparent bg-muted" : "border-border bg-card shadow-sm"),
            hit && "ring-2 ring-accent",
          )}
        >
          <span className="sr-only">{name}: </span>
          {segment.text}
          {segment.interrupted && <span className="text-muted-foreground">…</span>}
          {ghost && !self && <span aria-hidden className="ms-0.5 inline-block h-[1em] w-[0.5ch] translate-y-[0.15em] rounded-full bg-accent motion-safe:animate-pulse" />}
        </p>
        <span
          className={cn(
            "pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap font-mono text-xs tabular-nums text-faint opacity-0 transition-opacity duration-fast",
            "group-hover:opacity-100 group-focus-within:opacity-100 group-focus-visible/list:opacity-100 [@media(hover:none)]:opacity-100",
            self ? "end-full pe-2" : "start-full ps-2",
          )}
        >
          {formatClock(segment.tStart)}
        </span>
      </div>
    </li>
  )
})

/** Three dots while the other side is working on a reply and nothing has been said yet. */
export function TypingBubble({ bot, name }: { bot: boolean; name: string }) {
  return (
    <li className="mt-fluid-3 flex items-end gap-2 py-0.5">
      <Avatar bot={bot} name={name} />
      <p role="status" aria-label={`${name} is typing`} className="ds-bubble-in rounded-2xl rounded-es-md border border-border bg-card px-fluid-3 py-fluid-3 shadow-sm">
        <span aria-hidden className="ds-typing flex gap-1 *:size-1.5 *:rounded-full *:bg-muted-foreground">
          <span />
          <span />
          <span />
        </span>
      </p>
    </li>
  )
}
