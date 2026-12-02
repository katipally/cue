import { byteProgress } from '../util'
import type { SttDevice } from './model'
import type { WhisperRequest, WhisperResponse } from './whisper-protocol'

export interface WorkerLike {
  onmessage: ((e: MessageEvent<WhisperResponse>) => void) | null
  onerror: ((e: ErrorEvent) => void) | null
  postMessage(msg: WhisperRequest, transfer?: Transferable[]): void
  terminate(): void
}

export type Priority = 'final' | 'partial'

interface Job {
  id: number
  audio: Float32Array
  priority: Priority
  /** A newer partial with the same key replaces a queued one: a stale live caption is never worth decoding. */
  key: unknown
  resolve(text: string | null): void
  reject(e: Error): void
}

const spawn = (): WorkerLike => new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike

/**
 * The one Whisper worker, shared by every stream. Jobs go to it one at a time so the queue can be reordered:
 * finals run oldest first and ahead of partials; of the partials, only the newest per stream survives.
 */
export class WhisperClient {
  private worker?: WorkerLike
  private queue: Job[] = []
  private running?: Job
  private count = 0

  constructor(private make: () => WorkerLike = spawn) {}

  /** Resolves with the device actually in use. A failed WebGPU session leaves its worker unusable, so WASM gets a fresh one. */
  async load(device: SttDevice, onProgress?: (p: number) => void): Promise<SttDevice> {
    try {
      return await this.start(device, onProgress)
    } catch (e) {
      if (device === 'wasm') throw e
      console.warn('[stt] WebGPU failed, using WASM', e)
      this.worker?.terminate()
      return this.start('wasm', onProgress)
    }
  }

  private start(device: SttDevice, onProgress?: (p: number) => void): Promise<SttDevice> {
    const worker = this.make()
    this.worker = worker
    const report = byteProgress(onProgress)
    return new Promise((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message || 'Whisper worker failed'))
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') report(data.file, data.loaded, data.total)
        else if (data.type === 'ready') {
          worker.onmessage = (e) => this.onMessage(e.data)
          worker.onerror = null
          resolve(data.device)
        } else if (data.type === 'error') reject(new Error(data.message))
      }
      worker.postMessage({ type: 'load', device })
    })
  }

  /** True while any decode is running or waiting. */
  get busy(): boolean {
    return !!this.running || this.queue.length > 0
  }

  /** Resolves with the text, or null when a newer partial of the same `key` replaced this one before it ran. */
  transcribe(audio: Float32Array, priority: Priority, key?: unknown): Promise<string | null> {
    return new Promise((resolve, reject) => {
      if (!this.worker) return reject(new Error('Whisper is not loaded'))
      if (priority === 'partial') {
        const stale = (j: Job) => j.priority === 'partial' && j.key === key
        for (const j of this.queue.filter(stale)) j.resolve(null)
        this.queue = this.queue.filter((j) => !stale(j))
      }
      this.queue.push({ id: ++this.count, audio, priority, key, resolve, reject })
      this.pump()
    })
  }

  dispose(): void {
    this.worker?.terminate()
    this.worker = undefined
    const jobs = [...(this.running ? [this.running] : []), ...this.queue]
    this.running = undefined
    this.queue = []
    for (const j of jobs) j.reject(new Error('Whisper disposed'))
  }

  private pump() {
    if (this.running || !this.worker) return
    const next = this.queue.findIndex((j) => j.priority === 'final')
    const [job] = this.queue.splice(Math.max(next, 0), 1)
    if (!job) return
    this.running = job
    this.worker.postMessage({ type: 'transcribe', id: job.id, audio: job.audio }, [job.audio.buffer])
  }

  private onMessage(msg: WhisperResponse) {
    const job = this.running
    if (!job || (msg.type !== 'result' && msg.type !== 'error') || msg.id !== job.id) return
    this.running = undefined
    if (msg.type === 'result') job.resolve(msg.text)
    else job.reject(new Error(msg.message))
    this.pump()
  }
}
