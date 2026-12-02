/// <reference lib="webworker" />
// Adapted from OpenLive (Apache-2.0), apps/web/src/lib/live/turn.worker.ts.
// Smart-Turn v3 (pipecat, BSD-2-Clause): a Whisper-tiny encoder that reads the last 8 s of the rep's audio
// and outputs P(the speaker is done). It runs on its own thread so STT and TTS never queue behind it.
import { env, WhisperFeatureExtractor } from '@huggingface/transformers'
import * as ort from 'onnxruntime-web/wasm'
import { speechAssets } from '../assets'
import { selfHostOrt } from '../stt/self-host-ort'
import { SAMPLE_RATE } from '../types'
import { SMART_TURN_CACHE, SMART_TURN_URL, type TurnRequest, type TurnResponse } from './smart-turn-model'

const SAMPLES = 8 * SAMPLE_RATE
const FRAMES = 800

// The feature settings of WhisperFeatureExtractor(chunk_length=8) in pipecat's inference.py, built offline.
const features = new WhisperFeatureExtractor({ feature_size: 80, sampling_rate: SAMPLE_RATE, hop_length: 160, n_fft: 400, chunk_length: 8, n_samples: SAMPLES, nb_max_frames: FRAMES })
let session: ort.InferenceSession | undefined
// One run at a time: a session keeps wasm stack state across its awaits.
let chain: Promise<unknown> = Promise.resolve()

/** The device's copy only: the download manager is the one way the model gets here, so a removed model stays removed. */
async function modelBytes(): Promise<ArrayBuffer> {
  const hit = await (await caches.open(SMART_TURN_CACHE)).match(SMART_TURN_URL)
  if (!hit) throw new Error('Smart-Turn is not on this device')
  return hit.arrayBuffer()
}

/** The last 8 s, zero-padded at the front, then zero-mean unit-variance as the reference does, then log-mel. */
async function inputFeatures(audio: Float32Array): Promise<ort.Tensor> {
  const wave = new Float32Array(SAMPLES)
  wave.set(audio.length > SAMPLES ? audio.subarray(audio.length - SAMPLES) : audio, Math.max(0, SAMPLES - audio.length))
  let mean = 0
  for (const v of wave) mean += v
  mean /= SAMPLES
  let variance = 0
  for (const v of wave) variance += (v - mean) ** 2
  const scale = 1 / Math.sqrt(variance / SAMPLES + 1e-7)
  for (let i = 0; i < SAMPLES; i++) wave[i] = (wave[i]! - mean) * scale
  const { input_features } = await features._call(wave)
  return new ort.Tensor('float32', input_features.data as Float32Array, [1, 80, FRAMES])
}

async function probability(audio: Float32Array): Promise<number> {
  const out = await session!.run({ [session!.inputNames[0]!]: await inputFeatures(audio) })
  return out[session!.outputNames[0]!]!.data[0] as number
}

const post = (m: TurnResponse) => (self as unknown as Worker).postMessage(m)

self.onmessage = (e: MessageEvent<TurnRequest>) => {
  const msg = e.data
  chain = chain.then(async () => {
    try {
      if (msg.type === 'load') {
        selfHostOrt(env.backends.onnx)
        ort.env.wasm.wasmPaths = speechAssets().ortBase
        // One thread needs no cross-origin isolation.
        ort.env.wasm.numThreads = 1
        session = await ort.InferenceSession.create(await modelBytes(), { executionProviders: ['wasm'] })
        await probability(new Float32Array(SAMPLE_RATE))
        post({ type: 'ready' })
      } else post({ type: 'result', id: msg.id, p: await probability(msg.audio) })
    } catch (err) {
      post({ type: 'error', id: msg.type === 'turn' ? msg.id : undefined, message: String((err as Error)?.message ?? err) })
    }
  })
}
