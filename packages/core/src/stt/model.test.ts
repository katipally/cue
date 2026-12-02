import { describe, expect, it } from 'vitest'
import { SPEECH_CACHE } from '../assets'
import { speechModelFiles, TRANSFORMERS_CACHE, whisperModel } from './model'

describe('speechModelFiles', () => {
  it('lists the pinned Whisper files for the GPU with the caches the engines read', async () => {
    const files = await speechModelFiles('webgpu')
    const whisper = files.filter((f) => f.id.startsWith('whisper:'))
    expect(whisper.map((f) => f.id)).toEqual(expect.arrayContaining(['whisper:onnx/encoder_model_fp16.onnx', 'whisper:onnx/decoder_model_merged_q4.onnx', 'whisper:tokenizer.json']))
    for (const f of whisper) {
      expect(f.url).toBe(`https://huggingface.co/${whisperModel('webgpu').id}/resolve/${whisperModel('webgpu').revision}/${f.id.slice('whisper:'.length)}`)
      expect(f.cache).toBe(TRANSFORMERS_CACHE)
    }
    expect(files.filter((f) => f.id === 'vad' || f.id === 'denoise').every((f) => f.cache === SPEECH_CACHE)).toBe(true)
  })

  it('lists the smaller int8 weights of base.en for WASM', async () => {
    const ids = (await speechModelFiles('wasm')).map((f) => f.id)
    expect(ids).toContain('whisper:onnx/encoder_model_quantized.onnx')
    expect(ids).toContain('whisper:onnx/decoder_model_merged_quantized.onnx')
    expect(ids).not.toContain('whisper:onnx/encoder_model_fp16.onnx')
  })

  it('has a size for every file, and WASM downloads less than WebGPU', async () => {
    const total = async (d: 'webgpu' | 'wasm') => (await speechModelFiles(d)).reduce((n, f) => n + f.bytes, 0)
    for (const f of await speechModelFiles('wasm')) expect(f.bytes).toBeGreaterThan(0)
    expect(await total('wasm')).toBeLessThan(await total('webgpu'))
  })
})
