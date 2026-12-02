// Transcript text as the coach should see it: no silence hallucinations, fillers or sound tags,
// proper casing, and playbook terms spelled the way the playbook spells them.
// Every pass is one linear scan, so a line of n words costs O(n).

/** What Whisper invents on silence and noise. Real short answers ("okay", "yeah", "no") are not here. */
const HALLUCINATIONS = new Set([
  'you',
  'thank you',
  'thanks for watching',
  'thank you for watching',
  'thank you so much for watching',
  'please subscribe',
  'like and subscribe',
  'see you in the next video',
  'bye',
  'subtitles by the amaraorg community',
  'transcribed by',
])

const norm = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, '').trim()
/** Longest repeating phrase checked; Whisper's decoding loops repeat short phrases. */
const MAX_LOOP_WORDS = 4
/** Speech tops out near 5 words a second; more means the model is spewing text over noise. */
const MAX_WORDS_PER_SEC = 8

/** One phrase of up to MAX_LOOP_WORDS words said over and over: at least 4 words, and 80% of them repeat the one n places back. O(words). */
export function isRepeatLoop(text: string): boolean {
  const words = norm(text).split(/\s+/)
  for (let n = 1; n <= MAX_LOOP_WORDS; n++) {
    if (words.length < Math.max(4, 3 * n)) continue
    let same = 0
    for (let i = n; i < words.length; i++) if (words[i] === words[i - n]) same++
    if (same >= 0.8 * (words.length - n)) return true
  }
  return false
}

/** More words than `ms` of audio can hold. */
export function isTooDense(text: string, ms: number): boolean {
  const words = text.split(/\s+/).length
  return words > 3 && words / (ms / 1000) > MAX_WORDS_PER_SEC
}

/** Empty, a single letter, a known silence hallucination, or a decoding loop. */
export function isJunk(text: string): boolean {
  const t = norm(text)
  return t.length < 2 || HALLUCINATIONS.has(t) || isRepeatLoop(text)
}

const SOUND_TAG = /\[[^\]]*\]|\([^)]*\)|[♪♫]+/g
const FILLER = /(?:^|\s)(?:um+|uh+|uhm|erm?)(?=[\s,.!?]|$)[,.]?/gi
const PRONOUN_I = /\bi(?=$|[\s,.!?;:]|'(?:m|ll|ve|d)\b)/g
const ENDS = /[.!?…]$/
const QUESTION_WORDS = new Set(['what', 'why', 'how', 'when', 'where', 'who', 'which', 'whose', 'does', 'did', 'do', 'is', 'are', 'could', 'would', 'should', 'can'])
/** Longer than this and a leading question word is more likely a clause than a question. */
const MAX_QUESTION_WORDS = 12

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
/** The longest run of spoken words one term may be heard as ("sales force"). */
const MAX_SPAN = 4

/** A capital inside the term (OpenLive), or all capitals (GSAP): safe to apply to a lone word that differs only in case. */
const caseSafe = (term: string) => /\p{Ll}\p{Lu}/u.test(term) || (term.length > 1 && term === term.toUpperCase())

const termMap = (terms: readonly string[]) => {
  const map = new Map<string, string>()
  for (const t of terms) {
    const key = squash(t)
    if (key.length > 1) map.set(key, t)
  }
  return map
}

/** Each run of up to MAX_SPAN words whose letters, joined, match a term is written as that term: "sales force" becomes "Salesforce". Longest match first. */
export function applyKeyterms(text: string, terms: readonly string[]): string {
  const map = termMap(terms)
  if (!map.size) return text
  const words = text.split(' ')
  const out: string[] = []
  for (let i = 0; i < words.length; ) {
    let hit: { n: number; term: string; tail: string } | undefined
    let key = ''
    for (let n = 1; n <= MAX_SPAN && i + n <= words.length; n++) {
      const [, core = '', tail = ''] = /^(.*?)([^\p{L}\p{N}]*)$/u.exec(words[i + n - 1]!) ?? []
      key += squash(core)
      const term = map.get(key)
      const run = words.slice(i, i + n).join(' ')
      if (term && !run.startsWith(term) && (n > 1 || run.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') !== term.toLowerCase() || caseSafe(term))) hit = { n, term, tail }
      if (tail) break
    }
    out.push(hit ? hit.term + hit.tail : words[i]!)
    i += hit?.n ?? 1
  }
  return out.join(' ')
}

/**
 * The words as meant: sound tags and fillers gone, "I" and sentence capitals, terms spelled as given.
 * A `closing` line (a final) also gets the full stop or question mark the streaming model leaves off.
 */
export function cleanTranscript(raw: string, terms: readonly string[] = [], closing = false): string {
  let text = raw.replace(SOUND_TAG, ' ').replace(FILLER, ' ').replace(/\s+/g, ' ').trim()
  if (!text) return ''
  text = applyKeyterms(text.replace(PRONOUN_I, 'I'), terms)
  text = text[0]!.toUpperCase() + text.slice(1)
  if (closing && !ENDS.test(text)) {
    const words = text.split(' ')
    text += words.length <= MAX_QUESTION_WORDS && QUESTION_WORDS.has(words[0]!.toLowerCase()) ? '?' : '.'
  }
  return text
}
