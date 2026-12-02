import type { SttDevice } from './model'

export type WhisperRequest = { type: 'load'; device: SttDevice } | { type: 'transcribe'; id: number; audio: Float32Array }

export type WhisperResponse =
  | { type: 'progress'; file: string; loaded: number; total: number }
  | { type: 'ready'; device: SttDevice }
  | { type: 'result'; id: number; text: string }
  | { type: 'error'; id?: number; message: string }
