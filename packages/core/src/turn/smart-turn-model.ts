const REVISION = 'f766f81d3cfdf7737ac64aad813d91bbfd56bf93'

/** pipecat-ai/smart-turn-v3, file smart-turn-v3.2-cpu.onnx: 8,679,182 bytes int8, BSD-2-Clause, pinned to a commit. */
export const SMART_TURN_URL = `https://huggingface.co/pipecat-ai/smart-turn-v3/resolve/${REVISION}/smart-turn-v3.2-cpu.onnx`
export const SMART_TURN_BYTES = 8_679_182
export const SMART_TURN_CACHE = 'cue-smart-turn-v1'

export type TurnRequest = { type: 'load' } | { type: 'turn'; id: number; audio: Float32Array }
export type TurnResponse = { type: 'ready' } | { type: 'result'; id: number; p: number } | { type: 'error'; id?: number; message: string }
