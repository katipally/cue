// What the mic picks up of the prospect's own voice reaches Whisper as if the rep said it.
const MEMORY_MS = 15_000
/** The prospect's voice is still in the room, and in Whisper's queue, this long after it stops. */
const TAIL_MS = 800
const OVERLAP = 0.6
const MIN_WORDS = 2

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []

export interface EchoFilter {
  /** The prospect's utterance as heard so far, at call time `at`; the same id replaces its earlier text. */
  spoke(id: string, text: string, at: number): void
  /** True when rep text that began at call time `at` is mostly the prospect's recent words. O(words in the last 15 s). */
  isEcho(text: string, at: number): boolean
}

export function createEchoFilter(): EchoFilter {
  const lines = new Map<string, { words: string[]; at: number }>()
  return {
    spoke(id, text, at) {
      lines.delete(id)
      lines.set(id, { words: words(text), at })
      for (const [key, line] of lines) {
        if (at - line.at <= MEMORY_MS) break
        lines.delete(key)
      }
    },
    isEcho(text, at) {
      const heard = words(text)
      if (heard.length < MIN_WORDS) return false
      const spoken = new Set<string>()
      let last = -Infinity
      for (const line of lines.values()) {
        if (at - line.at > MEMORY_MS) continue
        last = Math.max(last, line.at)
        for (const w of line.words) spoken.add(w)
      }
      return at - last <= TAIL_MS && heard.filter((w) => spoken.has(w)).length / heard.length > OVERLAP
    },
  }
}
