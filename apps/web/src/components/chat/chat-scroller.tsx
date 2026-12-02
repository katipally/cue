"use client"

import { Button } from "@cue/ui"
import { ArrowDown } from "lucide-react"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { MessageList, type MessageListProps } from "./message-list"

const NEAR_BOTTOM_PX = 48
const WINDOW = 100

interface ChatScrollerProps extends Omit<MessageListProps, "className" | "enter"> {
  label: string
  /** Segments that exist beyond the ones passed in, kept for the saved call. */
  total?: number
  empty: React.ReactNode
}

/**
 * Follows the newest message until the reader scrolls up, then offers a way back once something new arrives.
 * Only the newest WINDOW messages are mounted; the rest load on request without moving what the reader is looking at.
 */
export function ChatScroller({ label, total, empty, segments, ...list }: ChatScrollerProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const stuck = useRef(true)
  const keep = useRef<number | null>(null)
  const lastId = segments.at(-1)?.id
  const lastIdRef = useRef(lastId)
  lastIdRef.current = lastId
  const [limit, setLimit] = useState(WINDOW)
  const [away, setAway] = useState<{ seen?: string } | null>(null)

  const toBottom = useCallback(() => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on every change to what is shown
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && keep.current !== null) {
      el.scrollTop = el.scrollHeight - keep.current
      keep.current = null
    } else if (stuck.current) toBottom()
  }, [segments, list.typing, limit, toBottom])

  useEffect(() => {
    const el = scroller.current
    const body = content.current
    if (!el || !body) return
    const ro = new ResizeObserver(() => stuck.current && toBottom())
    ro.observe(el)
    ro.observe(body)
    return () => ro.disconnect()
  }, [toBottom])

  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX
    if (near === stuck.current) return
    stuck.current = near
    setAway(near ? null : { seen: lastIdRef.current })
  }

  const jump = () => {
    stuck.current = true
    setAway(null)
    toBottom()
  }

  const showEarlier = () => {
    const el = scroller.current
    if (el) keep.current = el.scrollHeight - el.scrollTop
    setLimit((n) => n + WINDOW)
  }

  const shown = segments.length > limit ? segments.slice(-limit) : segments
  const lastFinal = segments.findLast((s) => s.isFinal)
  const hasNew = away !== null && lastId !== away.seen

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scroller}
        onScroll={onScroll}
        role="log"
        aria-label={label}
        aria-live="off"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
        tabIndex={0}
        className="group/list min-h-0 flex-1 overflow-y-auto rounded-lg px-fluid-3 py-fluid-3 outline-none [scrollbar-width:thin] focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div ref={content} className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-end">
          {segments.length === 0 && !list.typing ? (
            <div className="my-auto">{empty}</div>
          ) : (
            <>
              {shown.length < segments.length ? (
                <Button size="sm" variant="ghost" onClick={showEarlier} className="mb-fluid-3 self-center">
                  Show earlier messages
                </Button>
              ) : (
                total !== undefined && total > segments.length && <p className="mb-fluid-3 text-center text-sm text-muted-foreground">Earlier lines are kept for the saved call.</p>
              )}
              <MessageList {...list} segments={shown} />
            </>
          )}
        </div>
      </div>
      <p aria-live="polite" className="sr-only">
        {lastFinal && `${lastFinal.speaker === "rep" ? (list.selfName ?? "You") : list.otherName}: ${lastFinal.text}`}
      </p>
      {hasNew && (
        <Button size="sm" variant="outline" onClick={jump} className="ds-enter absolute inset-x-0 bottom-fluid-2 mx-auto w-fit bg-surface shadow-md">
          <ArrowDown />
          New messages
        </Button>
      )}
    </div>
  )
}
