import type { Methodology, PlaybookDoc, TranscriptSegment } from '@cue/shared'
import type { Hit } from './retrieval'
import { methodologyItems } from './meddpicc'
import type { Trigger } from './triggers'

const DIGEST_CHARS = 6000

/** One line per chunk, per-chunk budget scaled so the digest stays near DIGEST_CHARS. O(playbook chars). */
function playbookDigest(playbook: PlaybookDoc[]): string {
  const total = playbook.reduce((n, d) => n + d.chunks.length, 0)
  const per = Math.min(160, Math.max(40, Math.floor(DIGEST_CHARS / Math.max(1, total))))
  return playbook
    .map((d) => `## ${d.name} (${d.kind})\n` + d.chunks.map((c) => `[${c.id}] ${c.text.replace(/\s+/g, ' ').slice(0, per)}`).join('\n'))
    .join('\n')
}

export function buildSystemPrompt(methodology: Methodology, playbook: PlaybookDoc[]): string {
  const keys = methodologyItems(methodology).map((i) => i.key).join('|')
  return `You are a real-time sales call copilot. You whisper ONE short cue to the sales rep during a live call.

Output rules:
- Reply with exactly one JSON object. No prose, no code fences.
- Keys in this order: type, say, title, source, meddpicc, why. Stay under 90 tokens.
- type: objection|question|competitor|signal|product|process (best fit, usually the trigger type).
- say: at most 22 words. The exact words the rep can say next, first person, conversational.
- title: at most 6 words, starts with a verb.
- source: {"doc": <doc name>, "chunk": <chunk id>} of the playbook excerpt you relied on. Use {"doc":"","chunk":""} if none applies.
- meddpicc: optional array of keys the prospect just gave new information on. Allowed keys: ${keys}.
- why: at most 12 words. Why this works now.
- Ground every fact in the excerpts. Never invent prices, features, customers, or numbers. If the excerpts do not cover it, say so and ask a clarifying question instead.
- For a process trigger, say one natural discovery question for the named gap.
- Methodology: ${methodology.toUpperCase()}.

Playbook digest:
${playbookDigest(playbook)}`
}

const line = (s: TranscriptSegment) => `${s.speaker === 'rep' ? 'Rep' : 'Prospect'}: ${s.text.trim()}`

export function buildUserPrompt(recent: TranscriptSegment[], t: Trigger, hits: Hit[]): string {
  const gap = t.type === 'process' ? ` Gap: ${t.detail}.` : ''
  const excerpts = hits.length ? hits.map((h) => `[${h.chunkId}] (${h.doc}) ${h.text}`).join('\n') : '(none retrieved)'
  return `Recent transcript:\n${recent.map(line).join('\n')}\n\nTrigger (${t.type}):${gap} "${t.segment.text.trim()}"\n\nTop playbook excerpts:\n${excerpts}\n\nReturn the JSON cue now.`
}
