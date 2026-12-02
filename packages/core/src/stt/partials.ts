/** Words from the end that a new hypothesis may revise at once; deeper rewrites must repeat before they show. */
const TAIL_WORDS = 2

const key = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '')

/**
 * Keeps live captions from flickering. A hypothesis that extends what is on screen, or only revises
 * its last words, shows at once. One that rewrites or drops earlier words shows only when the next
 * hypothesis agrees, so a single noisy decode never retracts text the reader has already taken in.
 * O(words) per hypothesis.
 */
export class PartialGate {
  private shown: string[] = []
  private pending = ''

  /** The text to show for this hypothesis, or null to keep what is showing. */
  next(text: string): string | null {
    const keys = text.split(' ').map(key)
    let common = 0
    while (common < keys.length && common < this.shown.length && keys[common] === this.shown[common]) common++
    const joined = keys.join(' ')
    if (this.shown.length && common < this.shown.length - TAIL_WORDS && this.pending !== joined) {
      this.pending = joined
      return null
    }
    this.shown = keys
    this.pending = ''
    return text
  }

  reset(): void {
    this.shown = []
    this.pending = ''
  }
}
