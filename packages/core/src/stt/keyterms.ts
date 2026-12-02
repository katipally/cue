import type { PlaybookDoc } from '@cue/shared'

/** Only the most telling terms are worth correcting for; a long list rewrites ordinary words. */
const MAX_KEYTERMS = 40
/** A token worth biasing toward: CamelCase, ALL CAPS, or letters with digits. */
const DISTINCTIVE = /^(?:[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*|[A-Z]{2,}[A-Za-z0-9]*|[A-Za-z]+\d[A-Za-z0-9]*)$/

/** Commas become spaces; blanks and repeats go. */
export function cleanKeyterms(terms: readonly string[], max = MAX_KEYTERMS): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of terms) {
    const term = raw.replace(/,/g, ' ').replace(/\s+/g, ' ').trim()
    const id = term.toLowerCase()
    if (term.length < 2 || seen.has(id)) continue
    seen.add(id)
    out.push(term)
    if (out.length === max) break
  }
  return out
}

/**
 * Terms the speech model is unlikely to spell unaided: competitor names first, then distinctive tokens
 * (CamelCase, acronyms, letters with digits) from the document text, most frequent first.
 * O(total document words).
 */
export function knowledgeKeyterms({ docs, competitors }: { docs: readonly PlaybookDoc[]; competitors: readonly string[] }, max = MAX_KEYTERMS): string[] {
  const counts = new Map<string, number>()
  for (const doc of docs)
    for (const chunk of doc.chunks)
      for (const token of chunk.text.match(/[\p{L}\p{N}]+/gu) ?? []) {
        if (token.length > 1 && DISTINCTIVE.test(token)) counts.set(token, (counts.get(token) ?? 0) + 1)
      }
  const frequent = [...counts].sort((a, b) => b[1] - a[1]).map(([t]) => t)
  return cleanKeyterms([...competitors, ...frequent], max)
}
