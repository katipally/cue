import { cachedBytes, speechAssets } from '../assets'
import { detectSimd } from '../capabilities'

export type Denoiser = InstanceType<typeof import('@sapphi-red/web-noise-suppressor').RnnoiseWorkletNode>

/** RNNoise is trained on 48 kHz audio, so the capture context runs at this rate when it denoises. */
export const DENOISE_RATE = 48000

/** RNNoise (xiph, BSD-3) as an AudioWorklet node: a small recurrent net that removes steady and non-stationary noise but keeps voice. Mono in, mono out. */
export async function createDenoiser(ctx: AudioContext): Promise<Denoiser> {
  if (ctx.sampleRate !== DENOISE_RATE) throw new Error(`RNNoise needs a ${DENOISE_RATE} Hz context, got ${ctx.sampleRate}`)
  const { RnnoiseWorkletNode } = await import('@sapphi-red/web-noise-suppressor')
  const assets = speechAssets()
  const [wasmBinary] = await Promise.all([cachedBytes(detectSimd() ? assets.rnnoiseSimdWasm : assets.rnnoiseWasm), ctx.audioWorklet.addModule(assets.rnnoiseWorklet)])
  const node = new RnnoiseWorkletNode(ctx, { maxChannels: 1, wasmBinary })
  // Explicit mono makes the graph downmix before the node, which only reads one channel.
  node.channelCount = 1
  node.channelCountMode = 'explicit'
  return node
}
