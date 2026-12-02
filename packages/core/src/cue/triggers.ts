import type { CueType, PlaybookDoc, TranscriptSegment } from '@cue/shared'
import { STOP } from './retrieval'

export interface Trigger { type: CueType; score: number; segment: TranscriptSegment; detail?: string }

export interface TriggerConfig { competitorRe?: RegExp; productRe: RegExp }
export interface DetectState { uncovered: string[]; finalCount: number; processAfter: number }

const TYPE_PRIORITY: Record<CueType, number> = { objection: 90, competitor: 80, product: 75, signal: 70, question: 60, process: 30 }
export const priority = (t: Trigger) => Math.round(TYPE_PRIORITY[t.type] * t.score)

const FAST_TYPES: ReadonlySet<CueType> = new Set(['objection', 'competitor', 'question', 'product'])
const FAST_SCORE = 0.8
/** Clear-cut moments worth acting on before the sentence is final, and ahead of the debounce. */
export const isFast = (t: Trigger) => FAST_TYPES.has(t.type) && t.score >= FAST_SCORE

const rx = (s: string) => new RegExp(s, 'i')
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const anyOf = (words: string[]) => (words.length ? new RegExp(`\\b(?:${words.map(escapeRe).join('|')})\\b`, 'i') : undefined)

const OBJECTION: [RegExp, number][] = [
  [rx("too (expensive|much|pricey|costly)|pricey|steep|out of (our )?budget|over budget|can'?t afford|cannot afford|no budget|budget (is |was )?(tight|limited|frozen)|(price|cost|pricing)s? (is|are|seems?|feels?|looks?) (too |a bit |kind of |pretty )?(high|steep|a lot|much|off)"), 0.95],
  [rx("not sure|too (complex|complicated)|hard to (use|adopt)|already (have|use|using|got)|happy with (what|our)|(don'?t|do not) (see|think) (the |a )?(need|value|why)|concern|worried|hesitant|skeptical|not convinced|locked in|switching costs?"), 0.8],
  [rx('\\b(price|pricing|costs?|budget|expensive|cheaper|discount)\\b'), 0.5],
]
const SIGNAL: [RegExp, number][] = [
  [rx('next steps?|when can we|go[- ]?live|contract|pilot|roll ?out|get started|kick ?off|sign up|how (soon|fast) can'), 0.9],
  [rx('timeline|\\bq[1-4]\\b|deadline|by (the )?end of|this (quarter|year)|next (quarter|month)|\\bsoon\\b|trial|proposal|\\bpoc\\b|proof of concept'), 0.7],
]
const GENERIC_COMPETITOR = rx('other vendors?|another vendor|competitors?|alternatives?|evaluating others|looked at (a few|other)')
const INTERROGATIVE = rx("^(?:(?:so|and|okay|ok|well|but|now)[, ]+)?(?:what|how|why|when|where|who|which|can|could|do|does|did|is|are|will|would|should|have|has)\\b")
const ASKING = rx("wonder(ing)? (if|whether|how)|curious (about|whether|if|how)|tell me (about|more)|walk me through")
const BASE_PRODUCT_TERMS = ['feature', 'integration', 'integrate', 'sso', 'saml', 'api', 'security', 'soc 2', 'compliance', 'webhook', 'dashboard', 'reporting', 'real-time', 'mobile app', 'sla', 'uptime', 'encryption', 'gdpr', 'erp', 'tms', 'wms', 'connector']

const wordCount = (s: string) => s.trim().split(/\s+/).length

export function isQuestion(text: string): number {
  const t = text.trim()
  if (wordCount(t) < 3) return 0
  if (t.includes('?')) return 0.9
  if (INTERROGATIVE.test(t)) return 0.75
  return ASKING.test(t) ? 0.7 : 0
}

/** Competitor names come from battlecard doc names ("battlecard-flexport.md" -> flexport) plus the configured list. */
export function buildTriggerConfig(playbook: PlaybookDoc[], competitors: string[] = []): TriggerConfig {
  const names = new Set(competitors.map((c) => c.toLowerCase()))
  const productTerms = new Set(BASE_PRODUCT_TERMS)
  const acronyms = new Map<string, number>()
  for (const doc of playbook) {
    if (doc.kind === 'battlecard') {
      const name = doc.name.replace(/\.\w+$/, '').toLowerCase().replace(/\b(battlecard|battle|card|vs|versus|competitor)\b/g, ' ')
      for (const part of name.split(/[^a-z0-9]+/)) if (part.length >= 3 && !/^\d+$/.test(part) && !STOP.has(part)) names.add(part)
    } else if (doc.kind === 'product') {
      for (const c of doc.chunks) for (const m of c.text.matchAll(/\b[A-Z][A-Z0-9/]{2,}\b/g)) acronyms.set(m[0].toLowerCase(), (acronyms.get(m[0].toLowerCase()) ?? 0) + 1)
    }
  }
  // Shouted words ("THE", "NOTE") are noise: keep an acronym only if it carries a digit or slash (S/4HANA) or recurs.
  for (const [term, n] of acronyms) if (!STOP.has(term) && (n >= 2 || /[\d/]/.test(term))) productTerms.add(term)
  return { competitorRe: anyOf([...names]), productRe: anyOf([...productTerms])! }
}

const best = (text: string, rules: [RegExp, number][]) => rules.reduce((s, [re, v]) => (v > s && re.test(text) ? v : s), 0)

/** Pure regex scans: O(text length) per segment, well under 5 ms. */
export function detectTriggers(seg: TranscriptSegment, cfg: TriggerConfig, state: DetectState): Trigger[] {
  const text = seg.text
  const out: Trigger[] = []
  const add = (type: CueType, score: number, detail?: string) => score > 0 && out.push({ type, score, segment: seg, detail })
  const prospect = seg.speaker === 'prospect'
  const asked = isQuestion(text)

  const competitor = cfg.competitorRe?.exec(text)
  if (competitor) add('competitor', prospect ? 0.95 : 0.7, competitor[0])
  else if (prospect && GENERIC_COMPETITOR.test(text)) add('competitor', 0.6)

  if (prospect) {
    // Plain price words in a question ("what does it cost?") are a question, not pushback.
    const o = best(text, OBJECTION)
    add('objection', asked && o < 0.8 ? 0 : o)
    add('question', asked)
    add('signal', best(text, SIGNAL))
  }
  const product = cfg.productRe.exec(text)
  if (product && prospect) add('product', asked ? 0.95 : 0.55, product[0])

  if (seg.isFinal && state.finalCount >= state.processAfter && state.uncovered.length) add('process', 0.55, state.uncovered[0])
  return out
}
