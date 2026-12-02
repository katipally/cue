import type { Speaker } from '@cue/shared'
import type { Frame, SttEngine, SttFinal } from '../types'
import { SttStreamBase } from './base'

export interface FeedOptions extends Partial<SttFinal> {
  /** Partials delivered before the final, in order. */
  partials?: string[]
}

/** Replaces audio with scripted text: `push` is ignored and `feed` drives every open stream of a speaker. */
export class MockSttEngine implements SttEngine {
  private streams = new Set<MockStream>()

  async load(onProgress?: (p: number) => void): Promise<void> {
    onProgress?.(1)
  }

  createStream(speaker: Speaker): MockStream {
    const stream = new MockStream(speaker, (s) => this.streams.delete(s))
    this.streams.add(stream)
    return stream
  }

  feed(speaker: Speaker, text: string, { partials = [], ...timings }: FeedOptions = {}): void {
    const tStart = timings.tStart ?? performance.now()
    const final: SttFinal = { text, tStart, tEnd: tStart, vadMs: 0, sttMs: 0, ...timings }
    for (const s of this.streams) if (s.speaker === speaker) s.deliver(partials, final)
  }

  dispose(): void {
    for (const s of [...this.streams]) s.close()
  }
}

class MockStream extends SttStreamBase {
  constructor(readonly speaker: Speaker, private onClose: (s: MockStream) => void) {
    super()
  }

  push(_frame: Frame, _t: number): void {}

  deliver(partials: string[], final: SttFinal): void {
    for (const p of partials) this.emitPartial(p)
    this.emitFinal(final)
  }

  close(): void {
    this.onClose(this)
    super.close()
  }
}
