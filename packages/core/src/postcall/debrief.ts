import { z } from 'zod'
import { type CallRecord, type LearningReport, LearningReportSchema, type Methodology } from '@cue/shared'
import type { LlmClient, LlmMessage } from '../types'
import { methodologyItems } from '../cue/meddpicc'
import { TimeoutError } from '../llm/errors'

const optional = z.string().nullish().transform((v) => v ?? undefined)

const DebriefSchema = z.object({
  summary: z.object({
    overview: z.string().min(1),
    keyPoints: z.array(z.string().min(1)).min(3).max(6),
    nextSteps: z.array(z.object({ owner: z.enum(['rep', 'prospect']), text: z.string().min(1) })),
  }),
  followUp: z.object({ subject: z.string().min(1), body: z.string().min(1) }),
  crm: z.array(z.object({ field: z.string().min(1), before: z.string().nullish().transform((v) => v ?? null), after: z.string().min(1) })),
  meddpicc: z.array(z.object({ key: z.string(), covered: z.boolean(), evidence: optional })),
})

/** The post-call fields of CallRecord, ready to merge into it. A coach call gets `learning` in place of a follow-up email and CRM diff. */
export type Debrief = Required<Pick<CallRecord, 'summary' | 'meddpicc'>> & Pick<CallRecord, 'followUp' | 'crm' | 'learning'>

type DebriefInput = Pick<CallRecord, 'segments' | 'cues' | 'cueStatus'> & Partial<Pick<CallRecord, 'botRole'>>

export class DebriefParseError extends Error {
  constructor(readonly raw: string, readonly issues: string) {
    super(`Debrief response was not valid: ${issues}`)
  }
}

const CRM_FIELDS = ['Stage', 'Amount', 'Close date', 'Competitor', 'Next step', 'Pain']
const MAX_TRANSCRIPT_CHARS = 40_000
const DEBRIEF_TIMEOUT_MS = 30_000

const systemPrompt = (keys: string) => `You write post-call debriefs for a B2B sales rep. Use only facts stated in the transcript. If something was not said, leave it out or mark it unknown. Never invent numbers or names.

Reply with exactly one JSON object, no prose, no code fences:
{
  "summary": {"overview": one sentence, "keyPoints": [3 to 5 short bullet strings], "nextSteps": [{"owner": "rep"|"prospect", "text": string}]},
  "followUp": {"subject": string, "body": string (short email from the rep, plain text, no placeholders left unfilled)},
  "crm": [one entry per field in ${JSON.stringify(CRM_FIELDS)}: {"field": string, "before": string or null if unknown, "after": string}],
  "meddpicc": [one entry per key in ${keys}: {"key": string, "covered": boolean, "evidence": short verbatim quote from the prospect, only when covered}]
}`

const learningPrompt = `You write end-of-session learning reports for a sales rep who just practiced with a sales coach. Use only what is in the transcript. Never invent quotes.

Reply with exactly one JSON object, no prose, no code fences:
{
  "skills": [skills practiced, short phrases],
  "drills": [one per hands-on drill the coach ran, in order: {"skill": string, "score": integer 1 to 5, "reason": one line}],
  "bestMoment": {"quote": short verbatim quote from the rep} or omit if there was none,
  "improvements": [at most 2: {"point": what to improve, "example": a better phrasing the rep could say}],
  "nextLesson": one sentence suggesting the next lesson
}
If the coach ran no drills, return an empty drills array.`

function transcriptText(call: DebriefInput, other: string): string {
  const lines = call.segments.filter((s) => s.isFinal).map((s) => `${s.speaker === 'rep' ? 'Rep' : other}: ${s.text.trim()}`)
  let text = lines.join('\n')
  // Keep the end of a very long call: next steps and commitments land there.
  if (text.length > MAX_TRANSCRIPT_CHARS) text = '[earlier transcript truncated]\n' + text.slice(-MAX_TRANSCRIPT_CHARS)
  return text
}

function learningUserPrompt(call: DebriefInput): string {
  return `Transcript:\n${transcriptText(call, 'Coach')}\n\nReturn the JSON learning report.`
}

function userPrompt(call: DebriefInput): string {
  const cues = call.cues.map((c) => `- [${call.cueStatus[c.seq] ?? 'open'}] ${c.type}: ${c.title}`).join('\n') || '(none)'
  return `Transcript:\n${transcriptText(call, 'Prospect')}\n\nCues shown to the rep during the call:\n${cues}\n\nReturn the JSON debrief.`
}

function extractJson(raw: string): unknown {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end < start) throw new Error('no JSON object found')
  return JSON.parse(raw.slice(start, end + 1))
}

async function collect(llm: LlmClient, system: string, messages: LlmMessage[], signal: AbortSignal): Promise<string> {
  let out = ''
  for await (const d of llm.stream({ system, messages, maxTokens: 2000, temperature: 0.2, signal })) out += d
  return out
}

function parse<T>(schema: z.ZodType<T>, raw: string): T {
  try {
    const r = schema.safeParse(extractJson(raw))
    if (r.success) return r.data
    throw new Error(z.prettifyError(r.error))
  } catch (e) {
    throw new DebriefParseError(raw, e instanceof Error ? e.message : String(e))
  }
}

/**
 * One LLM call, plus one repair call that shows the model its own invalid output and the validation error.
 * The whole run is cut off after 30 s (TimeoutError) or when `signal` aborts.
 */
export async function generateDebrief(llm: LlmClient, call: DebriefInput, methodology: Methodology, signal?: AbortSignal): Promise<Debrief> {
  const timeout = AbortSignal.timeout(DEBRIEF_TIMEOUT_MS)
  const sig = signal ? AbortSignal.any([signal, timeout]) : timeout
  try {
    return await run(llm, call, methodology, sig)
  } catch (e) {
    throw timeout.aborted && !signal?.aborted ? new TimeoutError('The debrief took too long') : e
  }
}

/** One call, plus one repair call that shows the model its own invalid output and the validation error. */
async function ask<T>(llm: LlmClient, schema: z.ZodType<T>, system: string, prompt: string, signal: AbortSignal): Promise<T> {
  const messages: LlmMessage[] = [{ role: 'user', content: prompt }]
  const first = await collect(llm, system, messages, signal)
  try {
    return parse(schema, first)
  } catch (e) {
    if (!(e instanceof DebriefParseError)) throw e
    messages.push(
      { role: 'assistant', content: first },
      { role: 'user', content: `That was invalid: ${e.issues}\nReturn only the corrected JSON object.` },
    )
    return parse(schema, await collect(llm, system, messages, signal))
  }
}

/** The coach call's summary panel reads from the learning report, so it needs no second model call. */
function learningDebrief(learning: LearningReport): Debrief {
  return {
    summary: {
      overview: learning.skills.length ? `Practiced ${learning.skills.join(', ')}.` : 'No drills were completed in this session.',
      keyPoints: learning.drills.map((d) => `${d.skill}: ${d.score}/5, ${d.reason}`),
      nextSteps: learning.improvements.map((i) => ({ owner: 'rep', text: i.point })),
    },
    meddpicc: {},
    learning,
  }
}

async function run(llm: LlmClient, call: DebriefInput, methodology: Methodology, signal: AbortSignal): Promise<Debrief> {
  if (call.botRole === 'coach') return learningDebrief(await ask(llm, LearningReportSchema, learningPrompt, learningUserPrompt(call), signal))
  const items = methodologyItems(methodology)
  const data = await ask(llm, DebriefSchema, systemPrompt(items.map((i) => i.key).join('|')), userPrompt(call), signal)
  const byKey = new Map(data.meddpicc.map((m) => [m.key, m]))
  return {
    summary: data.summary,
    followUp: data.followUp,
    crm: { fields: data.crm },
    meddpicc: Object.fromEntries(
      items.map((i) => {
        const m = byKey.get(i.key)
        return [i.key, { covered: m?.covered ?? false, ...(m?.covered && m.evidence && { evidence: m.evidence }) }]
      }),
    ),
  }
}
