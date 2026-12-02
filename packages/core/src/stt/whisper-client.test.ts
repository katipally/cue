import { describe, expect, it, vi } from 'vitest'
import { WhisperClient, type WorkerLike } from './whisper-client'
import type { WhisperRequest, WhisperResponse } from './whisper-protocol'

function fakeWorker() {
  const sent: WhisperRequest[] = []
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (m) => void sent.push(m),
    terminate: vi.fn(),
  }
  const reply = (m: WhisperResponse) => worker.onmessage?.({ data: m } as MessageEvent<WhisperResponse>)
  return { worker, sent, reply }
}

const audio = (n = 4) => new Float32Array(n)
const ids = (sent: WhisperRequest[]) => sent.filter((m) => m.type === 'transcribe').map((m) => (m as { id: number }).id)

async function loaded() {
  const w = fakeWorker()
  const client = new WhisperClient(() => w.worker)
  const loading = client.load('webgpu')
  w.reply({ type: 'ready', device: 'webgpu' })
  await loading
  return { ...w, client }
}

describe('WhisperClient protocol', () => {
  it('asks the worker to load the device and resolves with the one it settled on', async () => {
    const w = fakeWorker()
    const onProgress = vi.fn()
    const loading = new WhisperClient(() => w.worker).load('webgpu', onProgress)
    expect(w.sent).toEqual([{ type: 'load', device: 'webgpu' }])
    w.reply({ type: 'progress', file: 'a', loaded: 50, total: 100 })
    expect(onProgress).toHaveBeenLastCalledWith(0.5)
    w.reply({ type: 'ready', device: 'wasm' })
    await expect(loading).resolves.toBe('wasm')
  })

  it('retries WebGPU failures on a fresh WASM worker', async () => {
    const workers = [fakeWorker(), fakeWorker()]
    const make = vi.fn(() => workers[make.mock.calls.length - 1]!.worker)
    const loading = new WhisperClient(make).load('webgpu')
    workers[0]!.reply({ type: 'error', message: 'no session' })
    await vi.waitFor(() => expect(workers[1]!.sent).toEqual([{ type: 'load', device: 'wasm' }]))
    workers[1]!.reply({ type: 'ready', device: 'wasm' })
    await expect(loading).resolves.toBe('wasm')
    expect(workers[0]!.worker.terminate).toHaveBeenCalled()
  })

  it('rejects the load on a worker error', async () => {
    const w = fakeWorker()
    const loading = new WhisperClient(() => w.worker).load('wasm')
    w.reply({ type: 'error', message: 'no model' })
    await expect(loading).rejects.toThrow('no model')
  })

  it('rejects a transcribe before load', async () => {
    await expect(new WhisperClient(() => fakeWorker().worker).transcribe(audio(), 'final')).rejects.toThrow(/not loaded/)
  })

  it('matches results to requests by id and sends one job at a time', async () => {
    const { client, sent, reply } = await loaded()
    const a = client.transcribe(audio(), 'final')
    const b = client.transcribe(audio(), 'final')
    expect(ids(sent)).toEqual([1])
    reply({ type: 'result', id: 1, text: 'first' })
    await expect(a).resolves.toBe('first')
    expect(ids(sent)).toEqual([1, 2])
    reply({ type: 'error', id: 2, message: 'boom' })
    await expect(b).rejects.toThrow('boom')
    expect(client.busy).toBe(false)
  })

  it('ignores a result for a job it is not running', async () => {
    const { client, reply } = await loaded()
    void client.transcribe(audio(), 'final')
    reply({ type: 'result', id: 99, text: 'stray' })
    expect(client.busy).toBe(true)
  })

  it('rejects every pending job on dispose and stops the worker', async () => {
    const { client, worker } = await loaded()
    const a = client.transcribe(audio(), 'final')
    const b = client.transcribe(audio(), 'final')
    client.dispose()
    await expect(a).rejects.toThrow(/disposed/)
    await expect(b).rejects.toThrow(/disposed/)
    expect(worker.terminate).toHaveBeenCalled()
  })
})

describe('WhisperClient queue', () => {
  it('runs finals ahead of waiting partials, oldest final first', async () => {
    const { client, sent, reply } = await loaded()
    void client.transcribe(audio(), 'final') // 1, runs now
    void client.transcribe(audio(), 'partial', 'rep') // 2
    void client.transcribe(audio(), 'final') // 3
    void client.transcribe(audio(), 'final') // 4
    reply({ type: 'result', id: 1, text: '' })
    reply({ type: 'result', id: 3, text: '' })
    reply({ type: 'result', id: 4, text: '' })
    reply({ type: 'result', id: 2, text: '' })
    expect(ids(sent)).toEqual([1, 3, 4, 2])
  })

  it('replaces a queued partial of the same stream and keeps other streams', async () => {
    const { client, sent, reply } = await loaded()
    void client.transcribe(audio(), 'final') // 1
    const old = client.transcribe(audio(), 'partial', 'rep') // 2, replaced
    void client.transcribe(audio(), 'partial', 'prospect') // 3
    void client.transcribe(audio(), 'partial', 'rep') // 4
    await expect(old).resolves.toBeNull()
    reply({ type: 'result', id: 1, text: '' })
    reply({ type: 'result', id: 3, text: '' })
    expect(ids(sent)).toEqual([1, 3, 4])
  })

  it('reports busy while a decode runs or waits', async () => {
    const { client, reply } = await loaded()
    expect(client.busy).toBe(false)
    void client.transcribe(audio(), 'partial', 'rep')
    expect(client.busy).toBe(true)
    reply({ type: 'result', id: 1, text: 'x' })
    expect(client.busy).toBe(false)
  })
})
