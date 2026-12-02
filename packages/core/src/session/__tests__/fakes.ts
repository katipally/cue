import type { Cue, Speaker, CallRecord, CueStatus } from '@cue/shared'
import type { AudioSource, CueEngine, Frame, SourceInfo, Store, SttEngine, SttFinal, SttStream } from '../../types'
import type { LessonMemo, PracticeProspect, ProspectUtterance } from '../../practice/prospect'

const emitter = <T>() => {
  const cbs = new Set<(v: T) => void>()
  return { on: (cb: (v: T) => void) => (cbs.add(cb), () => void cbs.delete(cb)), emit: (v: T) => cbs.forEach((cb) => { cb(v) }), size: () => cbs.size }
}

export class FakeSource implements AudioSource {
  frames = emitter<[Frame, number]>()
  started = false
  stopped = false
  lvl = 0
  bot?: PracticeProspect['bot']
  startError?: unknown
  ends = emitter<undefined>()
  changes = emitter<undefined>()
  infoValue?: SourceInfo
  constructor(readonly speaker: Speaker) {}
  async start() {
    if (this.startError) throw this.startError
    this.started = true
  }
  stop() { this.stopped = true }
  onFrame(cb: (frame: Frame, t: number) => void) { return this.frames.on(([f, t]) => cb(f, t)) }
  level() { return this.lvl }
  onEnded(cb: () => void) { return this.ends.on(cb) }
  onChange(cb: () => void) { return this.changes.on(cb) }
  info() { return this.infoValue ?? { label: this.speaker === 'rep' ? 'Fake mic' : 'Fake tab' } }
  frame(t = 0) { this.frames.emit([new Float32Array(4), t]) }
}

export class FakeStream implements SttStream {
  partials = emitter<string>()
  finals = emitter<SttFinal>()
  pushed: number[] = []
  closed = false
  pauses = 0
  push(_f: Frame, t: number) { this.pushed.push(t) }
  onPartial(cb: (t: string) => void) { return this.partials.on(cb) }
  onFinal(cb: (f: SttFinal) => void) { return this.finals.on(cb) }
  pause() { this.pauses++ }
  close() { this.closed = true }
  final(text: string, tStart = 0, tEnd = 1000) { this.finals.emit({ text, tStart, tEnd, vadMs: 5, sttMs: 40 }) }
}

export class FakeStt implements SttEngine {
  streams: Record<string, FakeStream> = {}
  created: FakeStream[] = []
  loadError?: unknown
  disposed = false
  async load(onProgress?: (p: number) => void) {
    onProgress?.(0.5)
    if (this.loadError) throw this.loadError
    onProgress?.(1)
  }
  createStream(speaker: Speaker) {
    const stream = (this.streams[speaker] = new FakeStream())
    this.created.push(stream)
    return stream
  }
  dispose() { this.disposed = true }
}

export class FakeCueEngine implements CueEngine {
  ingested: unknown[] = []
  partials: unknown[] = []
  statuses: [number, CueStatus][] = []
  cueEm = emitter<Cue>()
  thinkEm = emitter<boolean>()
  coverage: ReturnType<CueEngine['meddpicc']> = {}
  disposed = false
  ingest(seg: unknown) { ((seg as { isFinal: boolean }).isFinal ? this.ingested : this.partials).push(seg) }
  onCue(cb: (c: Cue) => void) { return this.cueEm.on(cb) }
  onThinking(cb: (t: boolean) => void) { return this.thinkEm.on(cb) }
  setStatus(seq: number, s: CueStatus) { this.statuses.push([seq, s]) }
  meddpicc() { return this.coverage }
  dispose() { this.disposed = true }
}

export class FakePractice implements PracticeProspect {
  heard: string[] = []
  opened = 0
  utterances = emitter<ProspectUtterance>()
  errors = emitter<unknown>()
  interrupted = 0
  disposed = false
  lvl = 0
  open() { this.opened++ }
  hear(t: string) { this.heard.push(t) }
  frames = 0
  partials: string[] = []
  hearFrame() { this.frames++ }
  hearPartial(t: string) { this.partials.push(t) }
  interrupt() { this.interrupted++ }
  level() { return this.lvl }
  onUtterance(cb: (u: ProspectUtterance) => void) { return this.utterances.on(cb) }
  onError(cb: (e: unknown) => void) { return this.errors.on(cb) }
  latencies = emitter<number>()
  onLatency(cb: (ms: number) => void) { return this.latencies.on(cb) }
  lessons = emitter<LessonMemo>()
  onLesson(cb: (m: LessonMemo) => void) { return this.lessons.on(cb) }
  dispose() { this.disposed = true }
}

export const memoryStore = (): Store & { saved: CallRecord[]; failSave?: boolean } => {
  const saved: CallRecord[] = []
  const unused = async () => { throw new Error('unused') }
  return {
    saved,
    failSave: false,
    async saveCall(c) {
      if (this.failSave) throw new Error('quota')
      saved.push(c)
    },
    getSettings: unused, saveSettings: unused, setApiKey: unused, getApiKey: unused, listCalls: unused, getCall: unused, deleteCall: unused, deleteCalls: unused,
    deleteAll: unused, listBots: unused, getBot: unused, saveBot: unused, deleteBot: unused,
  } as Store & { saved: CallRecord[]; failSave?: boolean }
}

export const cue = (seq: number, priority = 1, total = 100): Cue => ({
  seq, type: 'objection', title: `cue ${seq}`, say: 'say', why: 'why', source: { doc: 'd', chunk: 'c' },
  trigger: { segmentId: 's', text: 't' }, priority, createdAt: seq,
  latency: { trigger: 10, llmFirstToken: 50, total },
})
