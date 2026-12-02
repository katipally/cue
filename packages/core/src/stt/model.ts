import { detectCapabilities, detectSimd } from '../capabilities'
import { speechAssets, SPEECH_CACHE } from '../assets'

/** transformers.js keeps Hugging Face files here, keyed by their full resolve URL. */
export const TRANSFORMERS_CACHE = 'transformers-cache'

export type SttDevice = 'webgpu' | 'wasm'

type Weight = { dtype: 'fp16' | 'q4' | 'q8'; suffix: string; bytes: number }
type Files = [file: string, bytes: number][]

/**
 * One OpenAI Whisper (Apache-2.0) per backend, as ONNX with the commit pinned so the file lists stay true:
 * small.en on the GPU (fp16 encoder, 4-bit decoder) and base.en on the CPU (int8), where small.en takes seconds per decode.
 * The fp16 merged decoder is rejected by onnxruntime-web 1.31 ("outer scope value returned directly"), so the GPU decoder is q4.
 */
const MODELS: Record<SttDevice, { id: string; revision: string; label: string; shared: Files; encoder: Weight; decoder: Weight }> = {
  webgpu: {
    id: 'onnx-community/whisper-small.en',
    revision: '482fb8ba081b6e906f92efe103622316b2a0cc69',
    label: 'Whisper small.en',
    shared: [['config.json', 2203], ['generation_config.json', 1956], ['preprocessor_config.json', 339], ['tokenizer.json', 2_405_679], ['tokenizer_config.json', 282_662]],
    encoder: { dtype: 'fp16', suffix: 'fp16', bytes: 176_607_756 },
    decoder: { dtype: 'q4', suffix: 'q4', bytes: 233_146_255 },
  },
  wasm: {
    id: 'onnx-community/whisper-base.en',
    revision: '51eefc0af78b103839eda9e7e4f4186acc6517fe',
    label: 'Whisper base.en',
    shared: [['config.json', 2197], ['generation_config.json', 1556], ['preprocessor_config.json', 339], ['tokenizer.json', 2_405_679], ['tokenizer_config.json', 282_662]],
    encoder: { dtype: 'q8', suffix: 'quantized', bytes: 23_201_320 },
    decoder: { dtype: 'q8', suffix: 'quantized', bytes: 53_692_803 },
  },
}

export const whisperModel = (device: SttDevice) => ({
  id: MODELS[device].id,
  revision: MODELS[device].revision,
  dtype: { encoder_model: MODELS[device].encoder.dtype, decoder_model_merged: MODELS[device].decoder.dtype },
})

/** WebGPU with fp16 shaders when the browser has them, else WASM. */
export async function sttDevice(): Promise<SttDevice> {
  if (!(await detectCapabilities()).webgpu) return 'wasm'
  try {
    const gpu = (navigator as { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu
    return (await gpu?.requestAdapter())?.features.has('shader-f16') ? 'webgpu' : 'wasm'
  } catch {
    return 'wasm'
  }
}

export interface SpeechModelFile {
  id: string
  label: string
  url: string
  bytes: number
  /** Cache API bucket the engine reads this file from, keyed by `url`. */
  cache: string
}

/**
 * Every file the speech input needs for this browser: Whisper (weights for the device it will run on),
 * the Silero VAD and the RNNoise denoiser. Fetch each `url` into its `cache` and the engine loads from there.
 */
export async function speechModelFiles(device?: SttDevice): Promise<SpeechModelFile[]> {
  const m = MODELS[device ?? (await sttDevice())]
  const hf = (file: string) => `https://huggingface.co/${m.id}/resolve/${m.revision}/${file}`
  const whisper: Files = [
    ...m.shared,
    [`onnx/encoder_model_${m.encoder.suffix}.onnx`, m.encoder.bytes],
    [`onnx/decoder_model_merged_${m.decoder.suffix}.onnx`, m.decoder.bytes],
  ]
  const assets = speechAssets()
  const simd = detectSimd()
  return [
    ...whisper.map(([file, bytes]) => ({ id: `whisper:${file}`, label: m.label, url: hf(file), bytes, cache: TRANSFORMERS_CACHE })),
    { id: 'vad', label: 'Voice activity (Silero)', url: assets.vadModel, bytes: 2_327_524, cache: SPEECH_CACHE },
    { id: 'denoise', label: 'Noise suppression (RNNoise)', url: simd ? assets.rnnoiseSimdWasm : assets.rnnoiseWasm, bytes: simd ? 157_234 : 152_656, cache: SPEECH_CACHE },
  ]
}
