import type { PlaybookDoc } from '@cue/shared'

export interface Hit { docId: string; doc: string; chunkId: string; text: string; score: number }
export interface Bm25Index { search(query: string, k: number): Hit[]; chunk(chunkId: string): Hit | undefined }

const K1 = 1.5
const B = 0.75
export const STOP = new Set('a an and are as at be but by for from has have he i in is it its of on or our so that the their them they this to us was we were what will with you your do does did can could would should how'.split(' '))

export function tokenize(text: string): string[] {
  const out: string[] = []
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 2 || STOP.has(raw)) continue
    out.push(stem(raw))
  }
  return out
}

function stem(w: string): string {
  if (w.length <= 3) return w
  if (w.endsWith('ies')) return w.slice(0, -3) + 'y'
  for (const suf of ['ing', 'ed', 'es', 's']) {
    if (w.endsWith(suf) && !w.endsWith('ss') && w.length - suf.length >= 3) return w.slice(0, -suf.length)
  }
  return w.endsWith('e') ? w.slice(0, -1) : w
}

/** Build O(N*L) for N chunks of average length L tokens. Query O(Q*postings) plus O(C log C) to rank C matching chunks. */
export function buildIndex(playbook: PlaybookDoc[]): Bm25Index {
  const chunks: Omit<Hit, 'score'>[] = []
  const lens: number[] = []
  const postings = new Map<string, [number, number][]>()
  for (const doc of playbook) {
    for (const c of doc.chunks) {
      const id = chunks.push({ docId: doc.id, doc: doc.name, chunkId: c.id, text: c.text }) - 1
      const tf = new Map<string, number>()
      const toks = tokenize(c.text)
      for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1)
      lens.push(toks.length)
      for (const [t, n] of tf) (postings.get(t) ?? postings.set(t, []).get(t)!).push([id, n])
    }
  }
  const N = chunks.length
  const avgLen = N ? lens.reduce((a, b) => a + b, 0) / N : 0
  const byId = new Map(chunks.map((c) => [c.chunkId, { ...c, score: 0 }]))

  return {
    chunk: (chunkId) => byId.get(chunkId),
    search(query, k) {
      const scores = new Map<number, number>()
      for (const term of new Set(tokenize(query))) {
        const list = postings.get(term)
        if (!list) continue
        const idf = Math.log(1 + (N - list.length + 0.5) / (list.length + 0.5))
        for (const [id, tf] of list) {
          const norm = tf + K1 * (1 - B + (B * lens[id]!) / avgLen)
          scores.set(id, (scores.get(id) ?? 0) + (idf * tf * (K1 + 1)) / norm)
        }
      }
      return [...scores]
        .sort((a, b) => b[1] - a[1] || a[0] - b[0])
        .slice(0, k)
        .map(([id, score]) => ({ ...chunks[id]!, score }))
    },
  }
}
