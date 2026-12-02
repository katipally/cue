import { describe, expect, it, vi } from 'vitest'
import { FRAME_MS, FRAME_SAMPLES, type SttFinal } from '../types'
import { VAD_OPTIONS, type FrameVad } from './vad'
import { WhisperStream } from './whisper'
import type { WhisperClient } from './whisper-client'

const Message = { FrameProcessed: 'frame', SpeechStart: 'start', SpeechEnd: 'end', VADMisfire: 'misfire' }
const SPEECH = VAD_OPTIONS.positiveSpeechThreshold + 0.2
const QUIET = 0.05

/** A VAD scripted through the frames' samples; see `frame`. */
function fakeVad(): FrameVad {
  return {
    Message,
    create: async () => {
      let speaking = false
      return {
        process: async (frame: Float32Array, cb: (e: unknown) => void) => {
          cb({ msg: Message.FrameProcessed, probs: { isSpeech: Math.abs(frame[1]!) > 0 ? SPEECH : QUIET } })
          if (frame[2]! > 0) {
            speaking = true
            cb({ msg: Message.SpeechStart })
          } else if (frame[2]! < 0 && speaking) {
            speaking = false
            cb({ msg: Message.SpeechEnd, audio: new Float32Array(FRAME_SAMPLES * 10) })
          }
        },
      }
    },
  } as unknown as FrameVad
}

/** frame[1] != 0 marks speech, frame[2] > 0 starts a segment and < 0 ends it; the value of frame[1] is the level. */
const frame = (level: number, mark = 0) => {
  const f = new Float32Array(FRAME_SAMPLES).fill(level)
  f[1] = level
  f[2] = mark
  return f
}
const silence = () => new Float32Array(FRAME_SAMPLES)
/** Non-speech frames at a given background level. */
const room = (level: number) => {
  const f = new Float32Array(FRAME_SAMPLES).fill(level)
  f[1] = 0
  return f
}

function setup() {
  const client = { busy: false, transcribe: vi.fn(async (_a: Float32Array, _p: string) => 'Hello there') }
  const stream = new WhisperStream(client as unknown as WhisperClient, fakeVad(), [])
  const finals: SttFinal[] = []
  const partials: string[] = []
  stream.onFinal((f) => finals.push(f))
  stream.onPartial((p) => partials.push(p))
  let t = 1000
  const push = async (f: Float32Array) => {
    stream.push(f, t)
    t += FRAME_MS
    await new Promise((r) => setTimeout(r, 0))
  }
  return { client, stream, finals, partials, push }
}

describe('WhisperStream', () => {
  it('transcribes a loud segment and reports honest timings', async () => {
    const { client, finals, push } = setup()
    for (let i = 0; i < 5; i++) await push(silence())
    await push(frame(0.2, 1))
    for (let i = 0; i < 12; i++) await push(frame(0.2))
    await push(frame(0.2, -1))
    await vi.waitFor(() => expect(finals).toHaveLength(1))
    expect(client.transcribe.mock.calls.at(-1)![1]).toBe('final')
    expect(finals[0]!.text).toMatch(/^Hello there/)
    expect(finals[0]!.vadMs).toBeGreaterThanOrEqual(0)
    expect(finals[0]!.sttMs).toBeGreaterThanOrEqual(0)
    expect(finals[0]!.tEnd).toBeGreaterThan(finals[0]!.tStart)
  })

  it('drops a segment that never rose clearly above the ambient floor', async () => {
    const { client, finals, push } = setup()
    for (let i = 0; i < 40; i++) await push(room(0.05))
    await push(frame(0.08, 1))
    for (let i = 0; i < 12; i++) await push(frame(0.08))
    await push(frame(0.08, -1))
    await new Promise((r) => setTimeout(r, 20))
    expect(client.transcribe).not.toHaveBeenCalled()
    expect(finals).toHaveLength(0)
  })

  it('drops a burst shorter than the minimum', async () => {
    const { client, push } = setup()
    await push(frame(0.3, 1))
    await push(frame(0.3, -1))
    await new Promise((r) => setTimeout(r, 20))
    expect(client.transcribe).not.toHaveBeenCalled()
  })

  it('decodes a growing partial about every 600 ms and never while a decode is running', async () => {
    const { client, push, partials } = setup()
    await push(frame(0.2, 1))
    const partialCalls = () => client.transcribe.mock.calls.filter((c) => c[1] === 'partial').length
    for (let i = 0; i < 30; i++) await push(frame(0.2)) // ~960 ms
    expect(partialCalls()).toBe(1)
    for (let i = 0; i < 30; i++) await push(frame(0.2)) // ~1920 ms
    expect(partialCalls()).toBe(3)
    expect(partials.length).toBeGreaterThan(0)
    client.busy = true
    for (let i = 0; i < 60; i++) await push(frame(0.2))
    expect(partialCalls()).toBe(3)
  })

  it('drops text that cannot fit the audio', async () => {
    const { client, finals, push } = setup()
    client.transcribe.mockResolvedValue('one two three four five six seven eight nine ten eleven twelve')
    await push(frame(0.2, 1))
    for (let i = 0; i < 12; i++) await push(frame(0.2))
    await push(frame(0.2, -1))
    await new Promise((r) => setTimeout(r, 20))
    expect(finals).toHaveLength(0)
  })
})
