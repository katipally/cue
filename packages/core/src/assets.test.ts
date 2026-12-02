import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SPEECH_ASSETS } from './assets'

const installed = (pkg: string) => JSON.parse(readFileSync(new URL(`../node_modules/${pkg}/package.json`, import.meta.url), 'utf8')).version

describe('SPEECH_ASSETS', () => {
  it('names the versions that are installed, which is what copy-speech-assets.mjs copies', () => {
    expect(SPEECH_ASSETS).toEqual({
      phonon: `phonon-tts-${installed('phonon-tts')}`,
      ort: `onnxruntime-web-${installed('onnxruntime-web')}`,
      vad: `vad-web-${installed('@ricky0123/vad-web')}`,
      denoise: `web-noise-suppressor-${installed('@sapphi-red/web-noise-suppressor')}`,
    })
  })
})
