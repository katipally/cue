import type { ModelSpec, PhononTTS } from 'phonon-tts'
import { speechAssets } from '../assets'
import type { TtsEngine } from '../types'
import { byteProgress } from '../util'
import { voiceUrl } from './voices'

/** The bucket phonon-tts reads files from, by URL. Its name is private to that package. */
export const PHONON_CACHE = 'phonon-tts-v1'
const PHONON_MODEL_ID = 'gradium/phonon-31m-en@92741c5'
const MODEL_BASE = 'https://huggingface.co/gradium/phonon-31m-en/resolve/92741c5b07d085ff840e26fea8ce43110b87852f/'
const PHONON_VOICE_BYTES = 256_136

/** The one model, pinned to a commit. Handed to phonon-tts as a spec so loading never asks the Hub, and works offline once cached. */
const MODEL: ModelSpec = {
  weights: { q8: `${MODEL_BASE}model.q8.gguf` },
  tokenizer: `${MODEL_BASE}tokenizer.json`,
  config: `${MODEL_BASE}config.json`,
  voices: { default: `${MODEL_BASE}default-voice.safetensors` },
  defaultVoice: 'default',
}

/** Everything the model needs on the device, with exact sizes, in the cache bucket phonon-tts reads. */
export const phononFiles = () => [
  { id: 'phonon-weights', url: MODEL.weights.q8 as string, bytes: 64_512_352 },
  { id: 'phonon-tokenizer', url: MODEL.tokenizer as string, bytes: 277_967 },
  { id: 'phonon-config', url: MODEL.config as string, bytes: 4_634 },
  { id: 'phonon-default-voice', url: MODEL.voices!.default as string, bytes: PHONON_VOICE_BYTES },
]

/** A catalog voice is one small file of the same model, fetched on first use. Undefined for a name outside the catalog. */
export const phononVoiceFile = (name: string) => {
  const url = voiceUrl(name)
  return url ? { id: `phonon-voice-${name}`, url, bytes: PHONON_VOICE_BYTES } : undefined
}

/**
 * Fixed for the whole call so no sentence is sampled differently from the next. These are the package's own defaults, pinned so
 * an upgrade cannot change the voice. Measured on the 31m model: temperature 0.1 to 0.6 and any seed leave the spread of speaking
 * rate and pitch across sentences unchanged, which comes from the wording, so there is nothing further to tune here.
 */
export const SPEECH_PARAMS = { temperature: 0.3, seed: 4242424242424242 } as const

/** What the voice reads: markdown marks, ellipses and dashes pushed rushed or stretched words, so they become plain sentence punctuation. */
export const speechText = (text: string) =>
  text
    .replace(/[*_`#]/g, '')
    .replace(/\s*[\u2014\u2013]\s*/g, ', ')
    .replace(/\u2026|\.{2,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim()

export interface PhononOptions {
  device?: 'auto' | 'webgpu' | 'cpu'
}

export class PhononEngine implements TtsEngine {
  readonly sampleRate = 24000
  private tts?: PhononTTS
  private voiceLoads = new Map<string, Promise<void>>()

  constructor(private opts: PhononOptions = {}) {}

  async load(onProgress?: (p: number) => void): Promise<void> {
    // Loaded as plain ESM from public/: its worker, wasm and thread helpers locate each other relative to their own URLs.
    const { PhononTTS }: typeof import('phonon-tts') = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ speechAssets().phononModule)
    const report = byteProgress(onProgress)
    this.tts = await PhononTTS.load({
      lang: 'en',
      quant: 'q8',
      device: this.opts.device ?? 'auto',
      model: MODEL,
      onProgress: (p) => report(p.file, p.loaded, p.total),
    })
    onProgress?.(1)
  }

  /** Which model runs and where, once loaded. `device` is 'webgpu' or 'cpu' (wasm). */
  get info() {
    return this.tts && { model: PHONON_MODEL_ID, device: this.tts.device, reason: this.tts.deviceReason }
  }

  /** Catalog voices download on first use (then come from cache). Offline or unknown names speak in the model's own voice. */
  private async voiceFor(name?: string): Promise<string | undefined> {
    const tts = this.tts
    const url = name && voiceUrl(name)
    if (!tts || !name || !url) return name && tts?.voices.includes(name) ? name : undefined
    if (!tts.voices.includes(name)) {
      const load = this.voiceLoads.get(name) ?? tts.addVoice(name, url)
      this.voiceLoads.set(name, load)
      try {
        await load
      } catch (e) {
        this.voiceLoads.delete(name)
        console.warn(`[tts] voice ${name} unavailable, using the default`, e)
        return undefined
      }
    }
    return name
  }

  async *speak(text: string, opts: { voice?: string; signal?: AbortSignal } = {}): AsyncIterable<Float32Array> {
    if (!this.tts) throw new Error('PhononEngine.load() has not completed')
    const stream = this.tts.stream(speechText(text), { ...SPEECH_PARAMS, ...opts, voice: await this.voiceFor(opts.voice) })
    stream.done.catch(() => {})
    try {
      yield* stream
    } catch (e) {
      if (!opts.signal?.aborted) throw e
    } finally {
      stream.cancel()
    }
  }

  dispose(): void {
    this.tts?.dispose()
    this.tts = undefined
  }
}
