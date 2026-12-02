"use client"

import type { CallRecord, TranscriptSegment } from "@cue/shared"
import { MEDDPICC_ITEMS } from "@cue/shared"
import { cn } from "@cue/ui"
import { ChevronRight } from "lucide-react"
import { useMemo, useState } from "react"
import { MessageList } from "@/components/chat/message-list"
import { Segmented } from "@/components/segmented"
import { TypeDot } from "@/components/type-dot"
import { formatClock } from "../live/clock"

type View = "cues" | "evidence" | "transcript"

const VIEWS = [
  { value: "cues", label: "Cues" },
  { value: "evidence", label: "MEDDPICC evidence" },
  { value: "transcript", label: "Transcript" },
] as const

interface Moment {
  key: string
  time: string
  title: string
  tag: string
  quote: string
  /** The quoted line was cut off by the rep. */
  cutOff?: boolean
  note: string
  dot: React.ReactNode
}

const STATUS_TAG = { used: "Used", skipped: "Skipped", expired: "Passed", open: "Not marked" } as const

function buildMoments(record: CallRecord, view: Exclude<View, "transcript">, lines: Map<string, TranscriptSegment>): Moment[] {
  if (view === "cues") {
    return record.cues.map((cue) => {
      const status = record.cueStatus[String(cue.seq)] ?? "open"
      const line = lines.get(cue.trigger.segmentId)
      return {
        key: String(cue.seq),
        time: line ? formatClock(line.tStart) : "",
        title: cue.title,
        tag: STATUS_TAG[status],
        quote: `“${cue.trigger.text}”`,
        cutOff: line?.interrupted,
        note: `Suggested: ${cue.say} Fired in ${Math.round(cue.latency.total)} ms.`,
        dot: <TypeDot type={cue.type} />,
      }
    })
  }
  return MEDDPICC_ITEMS.map(({ key, label }) => {
    const item = record.meddpicc[key]
    const line = item?.segmentId ? lines.get(item.segmentId) : undefined
    return {
      key,
      time: line ? formatClock(line.tStart) : "",
      title: label,
      tag: item?.covered ? "Covered" : "Gap",
      quote: item?.covered ? (item.evidence ?? "Covered") : "No evidence yet.",
      note: item?.covered ? "" : "Not raised on this call.",
      dot: <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", item?.covered ? "bg-success" : "bg-warning")} />,
    }
  })
}

export function Moments({ record }: { record: CallRecord }) {
  const [view, setView] = useState<View>("cues")
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const lines = useMemo(() => new Map(record.segments.map((s) => [s.id, s])), [record.segments])
  const moments = useMemo(() => (view === "transcript" ? [] : buildMoments(record, view, lines)), [record, view, lines])

  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (!next.delete(key)) next.add(key)
      return next
    })

  return (
    <div className="@container flex max-w-3xl flex-col gap-fluid-5">
      <Segmented
        label="Moments view"
        options={VIEWS}
        value={view}
        onChange={(v) => {
          setView(v)
          setOpen(new Set())
        }}
        className="self-start"
      />
      {view === "transcript" ? (
        record.segments.length === 0 ? (
          <p className="text-muted-foreground">Nothing was said on this call.</p>
        ) : (
          <MessageList segments={record.segments} otherName={record.mode === "practice" ? "Buyer" : "Prospect"} bot={record.mode === "practice"} enter={false} />
        )
      ) : moments.length === 0 ? (
        <p className="text-muted-foreground">No cues were shown on this call.</p>
      ) : (
        <ul>
          {moments.map((m) => {
            const expanded = open.has(`${view}:${m.key}`)
            return (
              <li key={m.key} className="border-b border-border [contain-intrinsic-size:auto_3rem] [content-visibility:auto]">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => toggle(`${view}:${m.key}`)}
                  className="flex min-h-11 w-full cursor-pointer items-center gap-fluid-3 rounded-md py-fluid-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {m.dot}
                  <span className="min-w-10 shrink-0 font-mono text-xs tabular-nums text-muted-foreground">{m.time}</span>
                  <span className="min-w-0 flex-1 text-pretty [overflow-wrap:anywhere]">{m.title}</span>
                  <span className="hidden shrink-0 text-xs text-muted-foreground @md:inline">{m.tag}</span>
                  <ChevronRight aria-hidden className={cn("size-4 shrink-0 text-faint transition-transform duration-base", expanded && "rotate-90")} />
                </button>
                {expanded && (
                  <div className="flex flex-col gap-fluid-2 pb-fluid-4 ps-fluid-5">
                    <p className="leading-relaxed text-pretty [overflow-wrap:anywhere]">
                      {m.quote}
                      {m.cutOff && <span className="text-muted-foreground">…</span>}
                    </p>
                    <p className="text-sm text-muted-foreground text-pretty [overflow-wrap:anywhere]">
                      <span className="@md:hidden">{m.tag}. </span>
                      {m.note}
                    </p>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
