const STOPWORDS = new Set(
  'a about all am an and any are as at be been but by can could did do does for from get got had has have how i if in into is it its just let me my no not of on one or our out so than that the their them then there these they this to up us was we were what when where which who will with would you your'.split(' '),
)

const words = (text: string) => (text.toLowerCase().replace(/['’]/g, '').match(/[a-z0-9]+/g) ?? []).filter((w) => !STOPWORDS.has(w))

/** True when `a` and `b` differ by at most `max` single-character edits. O(max * |a|). */
function withinEdits(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = row
  }
  return prev[b.length]! <= max
}

/** Speech-to-text drops endings and swaps near sounds, so short words must match exactly and longer ones within a typo or a shared stem. */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true
  const len = Math.min(a.length, b.length)
  if (len < 4) return false
  if (len >= 5 && (a.startsWith(b) || b.startsWith(a))) return true
  return withinEdits(a, b, len >= 8 ? 2 : 1)
}

const MIN_SHARE = 0.5

/** Whether `said` delivers the cue's line: at least half of the line's content words were spoken, and never just one. */
export function saidCue(said: string, say: string): boolean {
  const target = words(say)
  if (!target.length) return false
  const spoken = words(said)
  const hit = target.filter((t) => spoken.some((s) => sameWord(s, t))).length
  return hit >= Math.min(2, target.length) && hit / target.length >= MIN_SHARE
}
