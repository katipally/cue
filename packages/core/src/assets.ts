/** Folders scripts/copy-speech-assets.mjs fills under the web app's public/speech. The names carry the package version. */
export const SPEECH_ASSETS = {
  phonon: 'phonon-tts-0.8.0',
  ort: 'onnxruntime-web-1.31.1',
  vad: 'vad-web-0.0.31',
  denoise: 'web-noise-suppressor-0.4.2',
} as const

const url = (path: string) => new URL(`/speech/${path}`, globalThis.location?.origin ?? 'http://localhost').href

/**
 * Self-hosted runtime files, resolved against the page origin on each call.
 * The phonon module is a whole package: its workers and wasm sit beside it and are found relative to the module URL.
 */
export const speechAssets = () => ({
  phononModule: url(`${SPEECH_ASSETS.phonon}/index.js`),
  /** Folder holding ort-wasm-simd-threaded.{mjs,wasm} for the VAD. Ends with a slash. */
  ortBase: url(`${SPEECH_ASSETS.ort}/`),
  vadModel: url(`${SPEECH_ASSETS.vad}/silero_vad_v5.onnx`),
  rnnoiseWorklet: url(`${SPEECH_ASSETS.denoise}/workletProcessor.js`),
  rnnoiseWasm: url(`${SPEECH_ASSETS.denoise}/rnnoise.wasm`),
  rnnoiseSimdWasm: url(`${SPEECH_ASSETS.denoise}/rnnoise_simd.wasm`),
  /** transformers.js bundles its own onnxruntime-web build, so its folder is named by that build's version. */
  transformersOrtBase: (version: string) => url(`onnxruntime-web-${version}/`),
})

/** Cache API bucket for the self-hosted speech files the engines read before the network. */
export const SPEECH_CACHE = 'cue-speech-v1'

/** Bytes of `url`, from `SPEECH_CACHE` when a model download put it there. A blocked Cache API (private window) falls through to a plain fetch. */
export async function cachedBytes(url: string): Promise<ArrayBuffer> {
  const cache = await caches.open(SPEECH_CACHE).catch(() => undefined)
  const hit = await cache?.match(url)
  if (hit) return hit.arrayBuffer()
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url} failed: ${res.status}`)
  void cache?.put(url, res.clone()).catch(() => {})
  return res.arrayBuffer()
}
