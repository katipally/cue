import type { FrameProcessor, FrameProcessorEvent } from '@ricky0123/vad-web/dist/frame-processor'
import { frameRms } from '../audio/level'
import { FRAME_MS, SAMPLE_RATE, type Frame, type SttEngine } from '../types'
import { SttStreamBase } from './base'
import { ECHO_GAIN, NoiseGate, Voiced } from './gate'
import { cleanKeyterms } from './keyterms'
import { sttDevice, type SttDevice } from './model'
import { concat, FrameRing } from './ring'
import { isTooDense } from './text'
import { loadVad, VAD_OPTIONS, type FrameVad, type VadAssets } from './vad'
import { WhisperClient, type WorkerLike } from './whisper-client'

// Every decode re-encodes a full 30 s window, so partials are paced to what a laptop GPU sustains.
const PARTIAL_EVERY_MS = 600
const PRE_ROLL_FRAMES = Math.ceil(VAD_OPTIONS.preSpeechPadMs / FRAME_MS)
/** A longer utterance is split here so a monologue never grows one ever-slower decode. */
const MAX_UTTERANCE_MS = 15_000
const MAX_ECHO_BAR = 0.95

export interface WhisperOptions {
  /** Spelled in the text as given; Whisper cannot be biased toward them through transformers.js. */
  keyterms?: string[]
  vad?: VadAssets
  /** Detected when omitted. */
  device?: SttDevice
  /** Replaces the Whisper web worker, for tests. */
  worker?: () => WorkerLike
}

class WhisperEngine implements SttEngine {
  /** The backend in use once `load()` has settled; WebGPU can fail over to WASM. */
  device: SttDevice | null = null
  private client: WhisperClient
  private vad?: FrameVad

  constructor(private opts: WhisperOptions = {}) {
    this.client = new WhisperClient(opts.worker)
  }

  async load(onProgress?: (p: number) => void): Promise<void> {
    const device = this.opts.device ?? (await sttDevice())
    const [used, vad] = await Promise.all([this.client.load(device, onProgress), loadVad(this.opts.vad)])
    this.device = used
    this.vad = vad
    onProgress?.(1)
  }

  createStream(): WhisperStream {
    if (!this.vad) throw new Error('WhisperEngine.load() has not completed')
    return new WhisperStream(this.client, this.vad, cleanKeyterms(this.opts.keyterms ?? []))
  }

  dispose(): void {
    this.client.dispose()
    this.vad = undefined
    this.device = null
  }
}

export class WhisperStream extends SttStreamBase {
  private vad: Promise<FrameProcessor>
  private chain: Promise<void>
  private pre = new FrameRing(PRE_ROLL_FRAMES)
  private noise = new NoiseGate()
  private voiced = new Voiced()
  private seg: Float32Array[] | null = null
  /** The open utterance was cut at MAX_UTTERANCE_MS, so the VAD's own audio for it also holds what was already sent. */
  private split = false
  private segId = 0
  private segStart = 0
  private lastSpeechEnd = 0
  private lastFrameEnd = 0
  private lastPartialT = -Infinity
  echoLevel?: () => number

  constructor(private client: WhisperClient, private v: FrameVad, keyterms: string[]) {
    super(keyterms)
    this.vad = v.create()
    this.chain = this.vad.then(() => {})
  }

  push(frame: Frame, t: number): void {
    this.chain = this.chain.then(() => this.step(frame, t)).catch((e) => console.error('[stt]', e))
  }

  /** Finalizes the open utterance and resets the VAD so speech after the gap is not glued to speech before it. */
  pause(): void {
    this.chain = this.chain
      .then(() => {
        const open = this.seg
        this.seg = null
        this.pre.clear()
        this.split = false
        this.vad = this.v.create()
        if (open && this.lastSpeechEnd > this.segStart + VAD_OPTIONS.minSpeechMs) void this.finalize(concat(open), this.lastFrameEnd)
      })
      .catch((e) => console.error('[stt]', e))
  }

  close(): void {
    this.seg = null
    super.close()
  }

  private async step(frame: Frame, t: number) {
    const events: FrameProcessorEvent[] = []
    await (await this.vad).process(frame, (e) => events.push(e))
    const frameEnd = t + FRAME_MS
    this.lastFrameEnd = frameEnd
    const rms = frameRms(frame)
    const { Message } = this.v
    let ended = false

    for (const e of events) {
      if (e.msg === Message.FrameProcessed) {
        if (e.probs.isSpeech >= VAD_OPTIONS.positiveSpeechThreshold) {
          this.lastSpeechEnd = frameEnd
          if (this.seg && e.probs.isSpeech >= Math.min(MAX_ECHO_BAR, VAD_OPTIONS.positiveSpeechThreshold + ECHO_GAIN * (this.echoLevel?.() ?? 0))) this.voiced.add(rms, FRAME_MS)
        } else if (e.probs.isSpeech < VAD_OPTIONS.negativeSpeechThreshold) this.noise.ambient(rms)
      } else if (e.msg === Message.SpeechStart) {
        this.segId++
        this.split = false
        this.segStart = t - this.pre.size * FRAME_MS
        this.seg = [this.pre.drain()]
        this.voiced = new Voiced()
        this.lastPartialT = t
      } else if (e.msg === Message.VADMisfire) {
        this.seg = null
      } else if (e.msg === Message.SpeechEnd) {
        ended = true
        const audio = this.split && this.seg ? concat([...this.seg, frame]) : e.audio
        this.seg = null
        this.split = false
        void this.finalize(audio, frameEnd)
      }
    }

    this.pre.push(frame)
    if (!this.seg || ended) return
    this.seg.push(frame)
    if (frameEnd - this.segStart >= MAX_UTTERANCE_MS) {
      void this.finalize(concat(this.seg), frameEnd)
      this.segId++
      this.seg = []
      this.segStart = frameEnd
      this.split = true
      this.voiced = new Voiced()
    }
    if (frameEnd - this.lastPartialT >= PARTIAL_EVERY_MS && !this.client.busy && this.noise.admits(this.voiced)) {
      this.lastPartialT = frameEnd
      void this.partial(this.segId, concat(this.seg))
    }
  }

  private async partial(id: number, audio: Float32Array) {
    const ms = (audio.length / SAMPLE_RATE) * 1000
    const text = await this.client.transcribe(audio, 'partial', this).catch(() => null)
    if (text && this.seg && id === this.segId && !isTooDense(text, ms)) this.emitPartial(text)
  }

  /** Reads the segment's stats and timing before its first await, because the caller resets them right after. */
  private async finalize(audio: Float32Array, decidedAt: number) {
    if (!this.noise.admits(this.voiced)) return
    const decidedWall = performance.now()
    const tStart = this.segStart
    const tEnd = this.lastSpeechEnd
    const vadMs = Math.max(0, decidedAt - tEnd)
    const ms = (audio.length / SAMPLE_RATE) * 1000
    const text = await this.client.transcribe(audio, 'final').catch((e) => (console.error('[stt]', e), null))
    if (text && !isTooDense(text, ms)) this.emitFinal({ text, tStart, tEnd, vadMs, sttMs: performance.now() - decidedWall })
  }
}

export const createSttEngine = (opts?: WhisperOptions) => new WhisperEngine(opts)
