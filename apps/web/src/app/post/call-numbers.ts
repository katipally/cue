import { computeCallStats, percentile } from "@cue/core/session"
import { type CallRecord, MEDDPICC_ITEMS } from "@cue/shared"
import { formatDuration } from "@/lib/format"

/** Practice calls: ms from the rep's last word to the prospect's next line. Median, or null with no exchange. O(n log n). */
export function replyGapP50({ segments }: Pick<CallRecord, "segments">): number | null {
  const gaps: number[] = []
  let repEnd: number | undefined
  for (const s of segments) {
    if (!s.isFinal) continue
    if (s.speaker === "rep") repEnd = s.tEnd
    else if (repEnd !== undefined) {
      gaps.push(Math.max(0, s.tStart - repEnd))
      repEnd = undefined
    }
  }
  return gaps.length ? percentile(gaps, 0.5) : null
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

export function callNumbers(record: CallRecord): { label: string; value: string }[] {
  const stats = computeCallStats(record)
  const spoke = record.segments.length > 0
  const rows = [
    { label: "Duration", value: record.endedAt ? formatDuration(record.endedAt - record.startedAt) : "Open" },
    { label: "Your talk share", value: spoke ? `${Math.round(stats.talkRatioRep * 100)}%` : "None" },
    { label: "Questions asked", value: spoke ? String(stats.questionsAsked) : "None" },
  ]
  if (record.mode === "live") rows.push({ label: "Cue latency (p50)", value: stats.cuesShown ? `${Math.round(stats.latencyP50)} ms` : "None" })
  else {
    const gap = replyGapP50(record)
    rows.push({ label: "Reply latency (p50)", value: gap === null ? "None" : seconds(gap) })
  }
  if (record.botRole !== "coach") {
    const covered = MEDDPICC_ITEMS.filter((i) => record.meddpicc[i.key]?.covered).length
    rows.push({ label: "Cues used", value: `${stats.cuesUsed} of ${stats.cuesShown}` }, { label: "MEDDPICC coverage", value: `${Math.round((covered / MEDDPICC_ITEMS.length) * 100)}%` })
  }
  return rows
}
