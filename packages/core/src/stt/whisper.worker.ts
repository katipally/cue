/// <reference lib="webworker" />
// Whisper in its own thread: decoding never blocks the page, and both speakers share one model.
import type { AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'
import { SAMPLE_RATE } from '../types'
import { whisperModel, type SttDevice } from './model'
import { selfHostOrt } from './self-host-ort'
import type { WhisperRequest, WhisperResponse } from './whisper-protocol'

// A longer utterance than the 15 s split is a runaway; this bounds a decode that loops.
const MAX_NEW_TOKENS = 160

let asr: AutomaticSpeechRecognitionPipeline | undefined
// One decode at a time: the session keeps wasm and GPU state across its awaits.
let chain: Promise<unknown> = Promise.resolve()

const post = (m: WhisperResponse) => (self as unknown as Worker).postMessage(m)

async function load(device: SttDevice) {
  const tf = await import('@huggingface/transformers')
  selfHostOrt(tf.env.backends.onnx)
  const create = (d: SttDevice) => {
    const { id, revision, dtype } = whisperModel(d)
    return tf.pipeline('automatic-speech-recognition', id, {
      revision,
      device: d,
      dtype,
      progress_callback: (p) => p.status === 'progress' && post({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total }),
    })
  }
  asr = await create(device)
  // The first decode compiles the GPU shaders; paying for it here keeps it off the first utterance.
  await transcribe(new Float32Array(SAMPLE_RATE))
}

async function transcribe(audio: Float32Array): Promise<string> {
  const out = await asr!(audio, { max_new_tokens: MAX_NEW_TOKENS })
  return (Array.isArray(out) ? out[0]?.text : out.text)?.trim() ?? ''
}

self.onmessage = (e: MessageEvent<WhisperRequest>) => {
  const msg = e.data
  chain = chain.then(async () => {
    try {
      if (msg.type === 'load') {
        await load(msg.device)
        post({ type: 'ready', device: msg.device })
      } else post({ type: 'result', id: msg.id, text: await transcribe(msg.audio) })
    } catch (err) {
      post({ type: 'error', id: msg.type === 'transcribe' ? msg.id : undefined, message: String((err as Error)?.message ?? err) })
    }
  })
}
