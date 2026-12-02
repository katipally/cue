import type { TurnRequest, TurnResponse } from './smart-turn-model'

/** Smart-Turn v3 in a worker. `complete` resolves with P(the rep has finished), and rejects when the model never loaded. */
export class SmartTurn {
  private worker?: Worker
  private waiting = new Map<number, { resolve(p: number): void; reject(e: Error): void }>()
  private count = 0

  /** Rejects when the worker or model cannot start; callers then fall back to the text heuristic. */
  load(): Promise<void> {
    const worker = new Worker(new URL('./smart-turn.worker.ts', import.meta.url), { type: 'module' })
    this.worker = worker
    return new Promise((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message || 'Smart-Turn worker failed'))
      worker.onmessage = ({ data }: MessageEvent<TurnResponse>) => {
        if (data.type === 'ready') return resolve()
        if (data.type === 'error' && data.id === undefined) return reject(new Error(data.message))
        if (data.type === 'result' || data.type === 'error') {
          const call = this.waiting.get(data.id!)
          this.waiting.delete(data.id!)
          if (data.type === 'result') call?.resolve(data.p)
          else call?.reject(new Error(data.message))
        }
      }
      worker.postMessage({ type: 'load' } satisfies TurnRequest)
    })
  }

  complete = (audio: Float32Array): Promise<number> =>
    new Promise((resolve, reject) => {
      if (!this.worker) return reject(new Error('Smart-Turn is not loaded'))
      const id = ++this.count
      this.waiting.set(id, { resolve, reject })
      this.worker.postMessage({ type: 'turn', id, audio } satisfies TurnRequest)
    })

  dispose(): void {
    this.worker?.terminate()
    this.worker = undefined
    for (const { reject } of this.waiting.values()) reject(new Error('Smart-Turn disposed'))
    this.waiting.clear()
  }
}
