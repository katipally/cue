import type { CallMode, CallRecord } from "@cue/shared"

export type ModeFilter = "all" | CallMode

export type SortKey = "newest" | "oldest" | "longest"

const length = (c: CallRecord) => (c.endedAt ? c.endedAt - c.startedAt : 0)
const SORTERS: Record<SortKey, (a: CallRecord, b: CallRecord) => number> = {
  newest: (a, b) => b.startedAt - a.startedAt,
  oldest: (a, b) => a.startedAt - b.startedAt,
  longest: (a, b) => length(b) - length(a) || b.startedAt - a.startedAt,
}

export const sortCalls = (calls: readonly CallRecord[], sort: SortKey): CallRecord[] => calls.toSorted(SORTERS[sort])

/** Case-insensitive match of `query` against title and account, then an optional mode filter and bot id (`"all"` for any). O(n). */
export function filterCalls(calls: readonly CallRecord[], query: string, mode: ModeFilter, botId = "all"): CallRecord[] {
  const needle = query.trim().toLowerCase()
  return calls.filter(
    (c) => (mode === "all" || c.mode === mode) && (botId === "all" || c.botId === botId) && (!needle || `${c.title} ${c.account ?? ""}`.toLowerCase().includes(needle)),
  )
}

export const usedCueCount = (c: CallRecord): number => c.cues.reduce((n, cue) => n + (c.cueStatus[String(cue.seq)] === "used" ? 1 : 0), 0)
