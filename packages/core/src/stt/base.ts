import type { Frame, SttFinal, SttStream } from '../types'
import { Emitter } from '../util'
import { PartialGate } from './partials'
import { cleanTranscript, isJunk } from './text'

export abstract class SttStreamBase implements SttStream {
  private partials = new Emitter<[string]>()
  private finals = new Emitter<[SttFinal]>()
  private lastPartial = ''
  private gate = new PartialGate()

  /** Real engines pass their key terms (possibly none) and get cleaned, junk-filtered text; omitted, text passes through untouched (the scripted mock). */
  constructor(private keyterms?: readonly string[]) {}

  abstract push(frame: Frame, t: number): void

  pause(): void {}

  onPartial(cb: (text: string) => void): () => void {
    return this.partials.on(cb)
  }

  onFinal(cb: (f: SttFinal) => void): () => void {
    return this.finals.on(cb)
  }

  close(): void {
    this.partials.clear()
    this.finals.clear()
  }

  /** Only changed, non-junk text that does not retract words already shown is emitted. */
  protected emitPartial(raw: string): void {
    if (!this.keyterms) {
      this.show(raw)
      return
    }
    const text = cleanTranscript(raw, this.keyterms)
    if (!isJunk(text)) this.show(this.gate.next(text))
  }

  private show(text: string | null): void {
    if (!text || text === this.lastPartial) return
    this.lastPartial = text
    this.partials.emit(text)
  }

  /** Junk finals (silence hallucinations, sound tags) are dropped. */
  protected emitFinal(f: SttFinal): void {
    this.lastPartial = ''
    this.gate.reset()
    const text = this.keyterms ? cleanTranscript(f.text, this.keyterms, true) : f.text
    if (!this.keyterms || !isJunk(text)) this.finals.emit({ ...f, text })
  }
}
