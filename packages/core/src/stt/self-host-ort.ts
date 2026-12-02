import type { env } from '@huggingface/transformers'
import { speechAssets } from '../assets'

/** transformers.js defaults to jsDelivr copies of its own onnxruntime-web build; point them at public/speech, keeping the file it picked. */
export function selfHostOrt({ wasm, versions }: typeof env.backends.onnx) {
  const paths = wasm?.wasmPaths
  if (!paths || typeof paths === 'string' || !versions?.web) return
  for (const key of ['mjs', 'wasm'] as const) {
    const url = paths[key]
    if (typeof url === 'string') paths[key] = speechAssets().transformersOrtBase(versions.web) + url.split('/').pop()
  }
}
