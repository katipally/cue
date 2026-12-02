import { cachedBytes, speechAssets } from '../assets'
import { FRAME_MS } from '../types'

export interface VadAssets {
  /** Defaults to the copy under public/speech. */
  modelUrl?: string
  /** Folder holding onnxruntime-web's ort-wasm-simd-threaded.{mjs,wasm}, with a trailing slash. Defaults to the copy under public/speech. */
  onnxWasmBaseUrl?: string
}

export const VAD_OPTIONS = {
  // Room noise and keyboard clatter stay under 0.6 where speech clears it; the lower negative bound keeps a word's soft tail inside the segment.
  positiveSpeechThreshold: 0.6,
  negativeSpeechThreshold: 0.45,
  // Silence waited out before a segment is closed: the main lever on how fast finals arrive.
  redemptionMs: 400,
  // Silero fires a few frames after a word begins: this much audio before it keeps a soft first word.
  preSpeechPadMs: 480,
  minSpeechMs: 280,
  submitUserSpeechOnPause: false,
}

export type FrameVad = Awaited<ReturnType<typeof loadVad>>

/**
 * vad-web's mic pipeline is bypassed: its FrameProcessor takes our 512-sample 16 kHz frames directly.
 * Returns a factory because Silero keeps recurrent state, so each stream needs its own session.
 */
export async function loadVad(assets: VadAssets = {}) {
  const [vad, ort, { Silero }] = await Promise.all([
    import('@ricky0123/vad-web'),
    import('onnxruntime-web/wasm'),
    import('@ricky0123/vad-web/dist/models'),
  ])
  ort.env.wasm.wasmPaths = assets.onnxWasmBaseUrl ?? speechAssets().ortBase
  const bytes = await cachedBytes(assets.modelUrl ?? speechAssets().vadModel)

  return {
    Message: vad.Message,
    async create() {
      const model = await Silero.new(ort, async () => bytes.slice(0))
      const processor = new vad.FrameProcessor(model.process, model.reset_state, VAD_OPTIONS, FRAME_MS)
      processor.resume()
      return processor
    },
  }
}
