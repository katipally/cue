import type { Speaker } from '@cue/shared'
import { FRAME_MS, type AudioSource, type Frame, type SourceInfo } from '../types'
import { Emitter } from '../util'
import { CAPTURE_PROCESSOR, CAPTURE_WORKLET_SOURCE, type CaptureMessage } from './capture-worklet'
import { createDenoiser, DENOISE_RATE, type Denoiser } from './denoise'
import { smoothLevel } from './level'

abstract class BaseSource implements AudioSource {
  private frames = new Emitter<[Frame, number]>()
  private ends = new Emitter<[]>()
  private changes = new Emitter<[]>()
  private smoothed = 0
  private lastT = 0

  constructor(readonly speaker: Speaker) {}

  abstract start(): Promise<void>
  abstract stop(): void

  onFrame(cb: (frame: Frame, t: number) => void): () => void {
    return this.frames.on(cb)
  }

  /** Fires when the underlying audio ends on its own (track ended, file finished). */
  onEnded(cb: () => void): () => void {
    return this.ends.on(cb)
  }

  /** Fires when `info()` changes while running, e.g. after switching the shared tab. */
  onChange(cb: () => void): () => void {
    return this.changes.on(cb)
  }

  level(): number {
    return this.smoothed
  }

  protected emitFrame(frame: Frame, t: number, rms: number): void {
    this.smoothed = smoothLevel(this.smoothed, rms, this.lastT ? t - this.lastT : FRAME_MS)
    this.lastT = t
    this.frames.emit(frame, t)
  }

  protected emitEnded(): void {
    this.ends.emit()
  }

  protected emitChange(): void {
    this.changes.emit()
  }

  protected reset(): void {
    this.smoothed = 0
    this.lastT = 0
  }
}

/** Captures any MediaStream through an AudioWorklet that downmixes and resamples to 16 kHz, after RNNoise when `denoise` is set (the rep's mic, not the prospect's audio). */
export class StreamSource extends BaseSource {
  private ctx?: AudioContext
  protected stream?: MediaStream
  private node?: AudioWorkletNode
  private tap?: MediaStreamAudioSourceNode
  private denoiser?: Denoiser
  private offsetMs = Infinity

  constructor(speaker: Speaker, stream?: MediaStream, private denoise = false) {
    super(speaker)
    this.stream = stream
  }

  /** Subclasses that open their own stream override this. */
  protected async acquire(): Promise<MediaStream> {
    if (!this.stream) throw new Error('StreamSource has no MediaStream')
    return this.stream
  }

  info(): SourceInfo {
    const track = this.stream?.getAudioTracks().find((t) => t.readyState === 'live')
    return { label: track?.label ?? '', deviceId: track?.getSettings().deviceId }
  }

  async start(): Promise<void> {
    if (this.ctx) return
    const stream = await this.acquire()
    this.stream = stream
    const ctx = new AudioContext({ latencyHint: 'interactive', ...(this.denoise && { sampleRate: DENOISE_RATE }) })
    this.ctx = ctx
    try {
      const url = URL.createObjectURL(new Blob([CAPTURE_WORKLET_SOURCE], { type: 'text/javascript' }))
      await ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url))
      const node = new AudioWorkletNode(ctx, CAPTURE_PROCESSOR, { numberOfOutputs: 1, outputChannelCount: [1] })
      node.port.onmessage = (e: MessageEvent<CaptureMessage>) => this.onMessage(e.data)
      if (this.denoise) {
        // Without the denoiser the mic still carries the browser's own suppression, which is better than no input.
        this.denoiser = await createDenoiser(ctx).catch((e) => {
          console.warn('[audio] RNNoise unavailable, capturing without it', e)
          return undefined
        })
        this.denoiser?.connect(node)
      }
      // Chrome only pulls a worklet that reaches the destination; it writes silence, so nothing is heard.
      node.connect(ctx.destination)
      this.node = node
      stream.addEventListener('addtrack', this.onTracksChanged)
      stream.addEventListener('removetrack', this.onTracksChanged)
      this.bind()
      await ctx.resume()
    } catch (e) {
      this.stop()
      throw e
    }
  }

  stop(): void {
    this.node?.port.close()
    this.node?.disconnect()
    this.tap?.disconnect()
    this.denoiser?.destroy()
    this.denoiser?.disconnect()
    this.node = undefined
    this.tap = undefined
    this.denoiser = undefined
    void this.ctx?.close()
    this.ctx = undefined
    this.stream?.removeEventListener('addtrack', this.onTracksChanged)
    this.stream?.removeEventListener('removetrack', this.onTracksChanged)
    for (const track of this.stream?.getTracks() ?? []) {
      track.removeEventListener('ended', this.onTrackEnded)
      track.stop()
    }
    this.stream = undefined
    this.offsetMs = Infinity
    this.reset()
  }

  /** (Re)connects the live audio tracks. A MediaStreamAudioSourceNode never follows tracks that arrive or end later, so a surface switch needs a fresh one. */
  private bind() {
    this.tap?.disconnect()
    this.tap = undefined
    const { ctx, node, stream } = this
    if (!ctx || !node || !stream) return
    for (const track of stream.getTracks()) track.addEventListener('ended', this.onTrackEnded)
    const live = stream.getAudioTracks().filter((t) => t.readyState === 'live')
    if (!live.length) return
    this.tap = ctx.createMediaStreamSource(new MediaStream(live))
    this.tap.connect(this.denoiser ?? node)
  }

  private onTracksChanged = () => {
    this.bind()
    this.emitChange()
  }

  /** The capture is over once no track is live. One track ending while others live on (a switch to a window with no audio) keeps it running. */
  private onTrackEnded = () => {
    if (this.stream?.getTracks().some((t) => t.readyState === 'live')) return this.onTracksChanged()
    this.stop()
    this.emitEnded()
  }

  /** Maps AudioContext time onto performance.now(). Arrival lag is never negative, so the minimum offset is the best estimate and also absorbs drift. */
  private onMessage({ frame, t, rms }: CaptureMessage) {
    const ctxEndMs = t * 1000 + FRAME_MS
    this.offsetMs = Math.min(this.offsetMs, performance.now() - ctxEndMs)
    this.emitFrame(frame, t * 1000 + this.offsetMs, rms)
  }
}
