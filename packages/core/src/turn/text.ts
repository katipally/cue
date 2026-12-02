// Adapted from OpenLive (Apache-2.0), apps/web/src/lib/live/voiceText.ts: English only.

// Whisper-style engines write these for silence and room noise; none is a turn.
const HALLUCINATIONS = new Set(['you', 'thank you', 'thanks for watching', 'thank you for watching', 'please subscribe'])

export function isJunk(text: string): boolean {
  const t = text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, '').trim()
  return t.length < 2 || HALLUCINATIONS.has(t)
}

// Words that at the very end of an utterance usually mean "I'm not done yet". Not "it" or "this":
// "what time is it" is a whole question and the engine writes no question mark to tell them apart.
const TRAILING = new Set(['to', 'the', 'a', 'an', 'and', 'but', 'so', 'or', 'of', 'for', 'with', 'my', 'your', 'is', 'are', 'that', 'on', 'at', 'in', 'because', 'if', 'when', 'then', 'like', 'about', 'into', 'um', 'uh'])

export function endsMidThought(text: string): boolean {
  if (/\?\s*$/.test(text)) return false
  // Digits stay: "set it to 250" ends on "250", not on the filler "to".
  const last = text.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim().split(/\s+/).at(-1)
  return !!last && TRAILING.has(last)
}

// What a listener says to keep a speaker going. Over the prospect's voice none of it asks them to stop.
// Longest first so "uh huh" is read as one entry, not "uh" then "huh".
const BACKCHANNELS = [
  'yeah', 'yea', 'ya', 'yep', 'yup', 'yes', 'kay', 'right', 'all right', 'alright', 'sure', 'got it', 'gotcha', 'i see', 'cool', 'nice', 'great', 'wow', 'exactly', 'totally', 'true', 'uh huh', 'mm hmm',
  'ok', 'okay', 'mm', 'mhm', 'hmm', 'uh', 'um', 'ah', 'oh', 'eh', 'aha', 'huh',
].sort((a, b) => b.length - a.length)
// A laugh is one syllable repeated; a throat sound is "ugh", "ahem", "hmph".
const SOUNDS = String.raw`[ae]?([hj][aeiou])\1+h?|(?:[ae]h){2,}|[hj]ah?|heh|lol|(?:h?c?kh?)+|[au]r?gh|ah?em|hem|ahm|hmp[hf]|h?m(?:h?m)*|pft?|tsk|[pw]hew`
const BACKCHANNEL = new RegExp(`(?:${BACKCHANNELS.join('|')}|${SOUNDS})(?= |$)`, 'y')

/** Words left once backchannels, fillers, laughs and throat sounds are taken out. O(n * entries). */
export function contentWords(text: string): number {
  const words = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
  let count = 0
  for (let i = 0; i < words.length; ) {
    let matched = false
    for (const take of [2, 1]) {
      const phrase = words.slice(i, i + take).join(' ')
      BACKCHANNEL.lastIndex = 0
      if (phrase && BACKCHANNEL.test(phrase) && BACKCHANNEL.lastIndex === phrase.length) {
        i += take
        matched = true
        break
      }
    }
    if (!matched) {
      count++
      i++
    }
  }
  return count
}

export const isBackchannel = (text: string) => !isJunk(text) && contentWords(text) === 0
