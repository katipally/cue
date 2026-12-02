import type { TranscriptSegment } from "@cue/shared"
import { cn } from "@cue/ui"
import { Bubble, TypingBubble } from "./bubble"

export interface MessageListProps {
  segments: readonly TranscriptSegment[]
  selfName?: string
  otherName: string
  /** The other side is the AI buyer. */
  bot?: boolean
  /** The other side is working on a reply. */
  typing?: boolean
  hitId?: string
  enter?: boolean
  className?: string
}

/** The bubbles alone: no scrolling, so a page can host it read-only. Messages are memoized by id and only a changed segment re-renders. */
export function MessageList({ segments, selfName = "You", otherName, bot = false, typing = false, hitId, enter, className }: MessageListProps) {
  return (
    <ol className={cn("flex flex-col", className)}>
      {segments.map((segment, i) => (
        <Bubble
          key={segment.id}
          segment={segment}
          first={segments[i - 1]?.speaker !== segment.speaker}
          bot={bot}
          name={segment.speaker === "rep" ? selfName : otherName}
          hit={segment.id === hitId}
          enter={enter}
        />
      ))}
      {typing && <TypingBubble bot={bot} name={otherName} />}
    </ol>
  )
}
