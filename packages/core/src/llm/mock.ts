import type { LlmClient, LlmRequest } from '../types'

export interface MockTiming { firstTokenMs?: number; tokenMs?: number; chunkChars?: number }

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const abort = () => {
      clearTimeout(timer)
      reject(signal!.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', abort, { once: true })
  })

/** Streams script(req) in small chunks with deterministic delays. Records every request in `calls`. */
export class MockLlmClient implements LlmClient {
  readonly calls: LlmRequest[] = []
  readonly warmed: string[] = []

  constructor(
    private script: (req: LlmRequest) => string,
    private timing: MockTiming = {},
  ) {}

  async *stream(req: LlmRequest): AsyncGenerator<string> {
    this.calls.push(req)
    const { firstTokenMs = 0, tokenMs = 0, chunkChars = 6 } = this.timing
    const text = this.script(req)
    await wait(firstTokenMs, req.signal)
    for (let i = 0; i < text.length; i += chunkChars) {
      if (i > 0) await wait(tokenMs, req.signal)
      yield text.slice(i, i + chunkChars)
    }
  }

  async warm(system: string): Promise<void> {
    this.warmed.push(system)
  }
}
