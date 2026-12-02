import { MEDDPICC_ITEMS, type MeddpiccCoverage, type Methodology, type TranscriptSegment } from '@cue/shared'

export interface QualItem { key: string; label: string; re: RegExp }

const rx = (s: string) => new RegExp(s, 'i')

const MEDDPICC: QualItem[] = [
  rx('\\d+\\s?(%|percent|hours?|days?|minutes?|trucks?|drivers?|dispatchers?|loads?|stops?)|\\$\\s?\\d|\\bkpis?\\b|\\bmetrics?\\b|on-time'),
  rx('budget owner|final say|signs? off|economic buyer|\\bcfo\\b|\\bcoo\\b|controls? the budget|holds? the budget'),
  rx('criteria|must[- ]have|requirements?|we need it to|looking for|deal[- ]?breaker'),
  rx('decision process|steering|committee|evaluation (process|steps)|who else|approval (process|steps)|stakeholders?'),
  rx('legal|paperwork|security review|procurement|\\bmsa\\b|redlines?|vendor onboarding|\\bnda\\b'),
  rx('problem|struggl|pain|challenge|manual|spreadsheets?|late deliver|delays?|frustrat|headache|firefight'),
  rx('champion|i can (push|bring|sponsor)|i\'ll (push|socialize|sponsor)|happy to (sponsor|advocate)'),
  rx("competit|other vendors?|alternatives?|evaluating|already (have|use|using)|\\bdemo(ed)?\\b|we looked at"),
].map((re, i) => ({ ...MEDDPICC_ITEMS[i]!, re }))

const BANT: QualItem[] = [
  { key: 'budget', label: 'Budget', re: rx('budget|\\$\\s?\\d|allocated|funding|spend') },
  { key: 'authority', label: 'Authority', re: rx('decision maker|signs? off|final say|approve|\\bcfo\\b|\\bvp\\b|budget owner') },
  { key: 'need', label: 'Need', re: rx('need|problem|struggl|pain|manual|challenge|delays?|frustrat') },
  { key: 'timeline', label: 'Timeline', re: rx('timeline|deadline|\\bq[1-4]\\b|go[- ]live|by (end of|next)|this (quarter|year)|next (quarter|month)') },
]

const SPICED: QualItem[] = [
  { key: 'situation', label: 'Situation', re: rx('we (run|have|use|manage|operate)|currently|today we|right now') },
  { key: 'pain', label: 'Pain', re: rx('problem|struggl|pain|manual|challenge|delays?|frustrat|spreadsheets?') },
  { key: 'impact', label: 'Impact', re: rx('\\d+\\s?(%|percent|hours?|days?)|\\$\\s?\\d|costs? us|lose|losing|penalt') },
  { key: 'critical_event', label: 'Critical event', re: rx('deadline|\\bq[1-4]\\b|go[- ]live|renewal|expires?|launch|peak season|by (end of|next)') },
  { key: 'decision', label: 'Decision', re: rx('decision|signs? off|approve|committee|final say|budget owner|procurement') },
]

export const methodologyItems = (m: Methodology): QualItem[] => (m === 'bant' ? BANT : m === 'spiced' ? SPICED : MEDDPICC)

export interface CoverageTracker {
  update(seg: TranscriptSegment): void
  mark(keys: string[], seg: TranscriptSegment): void
  uncovered(): string[]
  snapshot(): MeddpiccCoverage
}

/** Heuristic coverage: an item is covered once a prospect line matches its keywords. O(items) per segment. */
export function createCoverageTracker(methodology: Methodology, competitorRe: RegExp | undefined): CoverageTracker {
  const items = methodologyItems(methodology).map((it) =>
    it.key === 'competition' && competitorRe ? { ...it, re: new RegExp(`${it.re.source}|${competitorRe.source}`, 'i') } : it,
  )
  const covered = new Map<string, { evidence: string; segmentId: string }>()
  const hit = (key: string, seg: TranscriptSegment) => {
    if (!covered.has(key)) covered.set(key, { evidence: seg.text.trim().slice(0, 160), segmentId: seg.id })
  }
  return {
    update(seg) {
      if (seg.speaker !== 'prospect' || !seg.isFinal) return
      for (const it of items) if (it.re.test(seg.text)) hit(it.key, seg)
    },
    mark(keys, seg) {
      for (const k of keys) if (items.some((it) => it.key === k)) hit(k, seg)
    },
    uncovered: () => items.filter((it) => !covered.has(it.key)).map((it) => it.key),
    snapshot: () => Object.fromEntries(items.map((it) => [it.key, { covered: covered.has(it.key), ...covered.get(it.key) }])),
  }
}
