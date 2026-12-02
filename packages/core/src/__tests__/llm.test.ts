import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, AuthError, CorsError, createLlmClient, MockLlmClient, NetworkError, RateLimitError, sseEvents, testConnection } from '../llm'
import type { LlmClient, LlmRequest } from '../types'

const ANTHROPIC_SSE = [
  'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_1","role":"assistant","content":[]}}\n\n',
  'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
  'event: ping\ndata: {"type": "ping"}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"hmm"}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hel"}}\n\n',
  'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"lo \\"world\\""}}\n\n',
  'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
  'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":3}}\n\n',
  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
].join('')

const OPENAI_SSE = [
  'event: response.created\ndata: {"type":"response.created","response":{"id":"resp_1"}}\n\n',
  'event: response.output_item.added\ndata: {"type":"response.output_item.added","output_index":0,"item":{"type":"message"}}\n\n',
  'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","item_id":"m1","output_index":0,"content_index":0,"delta":"Hel"}\n\n',
  'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","item_id":"m1","output_index":0,"content_index":0,"delta":"lo"}\n\n',
  'event: response.output_text.done\ndata: {"type":"response.output_text.done","text":"Hello"}\n\n',
  'event: response.completed\ndata: {"type":"response.completed","response":{"id":"resp_1"}}\n\n',
].join('')

const GROQ_SSE = [
  'data: {"choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":null}]}\n\n',
  'data: {"choices":[{"index":0,"delta":{"content":"Hel"},"finish_reason":null}]}\n\n',
  'data: {"choices":[{"index":0,"delta":{"content":"lo"},"finish_reason":null}]}\n\n',
  'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n',
  'data: [DONE]\n\n',
].join('')

const bytes = (text: string, size: number) => {
  const enc = new TextEncoder().encode(text)
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < enc.length; i += size) c.enqueue(enc.slice(i, i + size))
      c.close()
    },
  })
}
const sse = (text: string, size = 1000, init: ResponseInit = {}) => new Response(bytes(text, size), { status: 200, headers: { 'content-type': 'text/event-stream' }, ...init })
const errorRes = (status: number, message: string, headers: Record<string, string> = {}) => new Response(JSON.stringify({ error: { message } }), { status, headers })
const collect = async (it: AsyncIterable<string>) => {
  let out = ''
  for await (const d of it) out += d
  return out
}
const REQ: LlmRequest = { system: 'sys', messages: [{ role: 'user', content: 'hi' }], maxTokens: 50, cacheSystem: true, temperature: 0.3 }
const client = (provider: 'anthropic' | 'openai' | 'groq', fetchImpl: typeof fetch, model?: string): LlmClient => createLlmClient({ provider, apiKey: 'KEY', model, fetchImpl })

describe('SSE parser', () => {
  it.each([1, 5, 64, 10_000])('reassembles events split at %i bytes', async (size) => {
    const events: unknown[] = []
    for await (const e of sseEvents(bytes(ANTHROPIC_SSE, size))) events.push(e)
    expect(events).toHaveLength(9)
    expect(events[2]).toEqual({ event: 'ping', data: '{"type": "ping"}' })
  })
  it('handles CRLF, comments, multi-line data, and a trailing event without a blank line', async () => {
    const events: unknown[] = []
    for await (const e of sseEvents(bytes(': keepalive\r\n\r\ndata: a\r\ndata: b\r\n\r\ndata: tail', 3))) events.push(e)
    expect(events).toEqual([{ event: undefined, data: 'a\nb' }, { event: undefined, data: 'tail' }])
  })
  it('does not split multi-byte characters across chunks', async () => {
    const events: { data: string }[] = []
    for await (const e of sseEvents(bytes('data: café \u{1F680}\n\n', 1))) events.push(e)
    expect(events[0]!.data).toBe('café \u{1F680}')
  })
})

describe('provider streaming from recorded fixtures', () => {
  it.each([1, 7, 1000])('anthropic yields text deltas only (chunk %i)', async (size) => {
    const f = vi.fn(async () => sse(ANTHROPIC_SSE, size))
    expect(await collect(client('anthropic', f).stream(REQ))).toBe('Hello "world"')
  })
  it.each([1, 9, 1000])('openai responses yields output_text deltas (chunk %i)', async (size) => {
    const f = vi.fn(async () => sse(OPENAI_SSE, size))
    expect(await collect(client('openai', f).stream(REQ))).toBe('Hello')
  })
  it.each([1, 11, 1000])('groq chat completions skips empty deltas and [DONE] (chunk %i)', async (size) => {
    const f = vi.fn(async () => sse(GROQ_SSE, size))
    expect(await collect(client('groq', f).stream(REQ))).toBe('Hello')
  })
  it('raises ApiError for an in-stream anthropic error event', async () => {
    const body = 'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"A"}}\n\nevent: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n'
    const err = await collect(client('anthropic', async () => sse(body)).stream(REQ)).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(529)
  })
  it('raises ApiError for an openai response.failed event', async () => {
    const body = 'data: {"type":"response.failed","response":{"error":{"message":"boom"}}}\n\n'
    await expect(collect(client('openai', async () => sse(body)).stream(REQ))).rejects.toThrow('boom')
  })
})

describe('request shape', () => {
  const capture = async (provider: 'anthropic' | 'openai' | 'groq', req: LlmRequest, model?: string, body = ANTHROPIC_SSE) => {
    const f = vi.fn(async (_url: unknown, _init?: RequestInit) => sse(body))
    await collect(client(provider, f as unknown as typeof fetch, model).stream(req))
    const [url, init] = f.mock.calls[0]!
    return { url: url as string, headers: init!.headers as Record<string, string>, body: JSON.parse(init!.body as string) }
  }

  it('anthropic: browser-direct headers, cached system block, thinking off for Haiku, no temperature', async () => {
    const r = await capture('anthropic', REQ)
    expect(r.url).toBe('https://api.anthropic.com/v1/messages')
    expect(r.headers).toMatchObject({ 'x-api-key': 'KEY', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' })
    expect(r.body).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 50, stream: true, thinking: { type: 'disabled' } })
    expect(r.body.system).toEqual([{ type: 'text', text: 'sys', cache_control: { type: 'ephemeral' } }])
    expect(r.body).not.toHaveProperty('temperature')
  })
  it('anthropic: plain string system without cacheSystem, between_tools for Sonnet 5.5, nothing for Opus', async () => {
    expect((await capture('anthropic', { ...REQ, cacheSystem: false })).body.system).toBe('sys')
    expect((await capture('anthropic', REQ, 'claude-sonnet-5-5')).body.thinking).toEqual({ type: 'between_tools' })
    expect(await capture('anthropic', REQ, 'claude-opus-5-5')).toSatisfy((r: { body: object }) => !('thinking' in r.body))
  })
  it('openai: responses endpoint, bearer auth, instructions, min 16 output tokens, reasoning off for gpt-6', async () => {
    const r = await capture('openai', { ...REQ, maxTokens: 1 }, undefined, OPENAI_SSE)
    expect(r.url).toBe('https://api.openai.com/v1/responses')
    expect(r.headers.authorization).toBe('Bearer KEY')
    expect(r.body).toMatchObject({ model: 'gpt-6-luna', instructions: 'sys', input: REQ.messages, max_output_tokens: 16, stream: true, store: false, reasoning: { effort: 'none' } })
    expect(await capture('openai', REQ, 'gpt-4.1-mini', OPENAI_SSE)).toSatisfy((x: { body: object }) => !('reasoning' in x.body))
  })
  it('groq: openai-compatible chat completions with system message and max_completion_tokens', async () => {
    const r = await capture('groq', REQ, undefined, GROQ_SSE)
    expect(r.url).toBe('https://api.groq.com/openai/v1/chat/completions')
    expect(r.body).toMatchObject({ model: 'llama-3.3-70b-versatile', max_completion_tokens: 50, stream: true, temperature: 0.3 })
    expect(r.body.messages[0]).toEqual({ role: 'system', content: 'sys' })
    expect((await capture('groq', REQ, 'openai/gpt-oss-20b', GROQ_SSE)).body.reasoning_effort).toBe('low')
  })
  it('warm sends a 1-token cached request and stops reading', async () => {
    const r = await (async () => {
      const f = vi.fn(async (_u: unknown, _i?: RequestInit) => sse(ANTHROPIC_SSE))
      await client('anthropic', f as unknown as typeof fetch).warm('SYSTEM')
      return JSON.parse(f.mock.calls[0]![1]!.body as string)
    })()
    expect(r).toMatchObject({ max_tokens: 1, system: [{ text: 'SYSTEM', cache_control: { type: 'ephemeral' } }] })
  })
})

describe('typed errors', () => {
  it('maps 401 to AuthError without retrying', async () => {
    const f = vi.fn(async () => errorRes(401, 'invalid x-api-key'))
    const err = await collect(client('anthropic', f).stream(REQ)).catch((e) => e)
    expect(err).toBeInstanceOf(AuthError)
    expect(err.message).toBe('invalid x-api-key')
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('maps a non-retryable 400 to ApiError', async () => {
    const f = vi.fn(async () => errorRes(400, 'bad request'))
    await expect(collect(client('openai', f).stream(REQ))).rejects.toBeInstanceOf(ApiError)
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('maps a fetch TypeError to CorsError, or NetworkError when offline', async () => {
    const f = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(collect(client('groq', f).stream(REQ))).rejects.toBeInstanceOf(CorsError)
    vi.stubGlobal('navigator', { onLine: false })
    await expect(collect(client('groq', f).stream(REQ))).rejects.toBeInstanceOf(NetworkError)
    vi.unstubAllGlobals()
  })
  it('maps a mid-stream read failure to NetworkError', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"A"}}]}\n\n'))
        c.error(new TypeError('network error'))
      },
    })
    await expect(collect(client('groq', async () => new Response(body)).stream(REQ))).rejects.toBeInstanceOf(NetworkError)
  })
  it('passes an abort through untouched', async () => {
    const ctrl = new AbortController()
    const f = vi.fn(async () => {
      throw ctrl.signal.reason
    })
    ctrl.abort()
    await expect(collect(client('groq', f).stream({ ...REQ, signal: ctrl.signal }))).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('retry before the stream starts', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('retries a 429 after the Retry-After delay and then streams', async () => {
    const f = vi.fn<typeof fetch>().mockResolvedValueOnce(errorRes(429, 'slow down', { 'retry-after': '2' })).mockResolvedValueOnce(sse(GROQ_SSE))
    const p = collect(client('groq', f).stream(REQ))
    await vi.advanceTimersByTimeAsync(1900)
    expect(f).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(f).toHaveBeenCalledTimes(2)
    expect(await p).toBe('Hello')
  })
  it('honors an HTTP-date Retry-After', async () => {
    const at = new Date(Date.now() + 1500).toUTCString()
    const f = vi.fn<typeof fetch>().mockResolvedValueOnce(errorRes(429, 'x', { 'retry-after': at })).mockResolvedValueOnce(sse(GROQ_SSE))
    const p = collect(client('groq', f).stream(REQ))
    await vi.advanceTimersByTimeAsync(2100)
    expect(f).toHaveBeenCalledTimes(2)
    expect(await p).toBe('Hello')
  })
  it('does not wait out a long Retry-After: throws RateLimitError with retryAfterMs', async () => {
    const f = vi.fn(async () => errorRes(429, 'quota', { 'retry-after': '60' }))
    const err = await collect(client('openai', f).stream(REQ)).catch((e) => e)
    expect(err).toBeInstanceOf(RateLimitError)
    expect(err.retryAfterMs).toBe(60_000)
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('retries 5xx with exponential backoff, at most twice', async () => {
    const f = vi.fn(async () => errorRes(503, 'overloaded'))
    const p = collect(client('anthropic', f).stream(REQ)).catch((e) => e)
    await vi.advanceTimersByTimeAsync(399)
    expect(f).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2)
    expect(f).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(801)
    expect(f).toHaveBeenCalledTimes(3)
    const err = await p
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(503)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(f).toHaveBeenCalledTimes(3)
  })
  it('an abort during the backoff wait cancels the retry', async () => {
    const ctrl = new AbortController()
    const f = vi.fn(async () => errorRes(429, 'x', { 'retry-after': '2' }))
    const p = collect(client('groq', f).stream({ ...REQ, signal: ctrl.signal })).catch((e) => e)
    await vi.advanceTimersByTimeAsync(500)
    ctrl.abort()
    expect(await p).toMatchObject({ name: 'AbortError' })
    await vi.advanceTimersByTimeAsync(5000)
    expect(f).toHaveBeenCalledTimes(1)
  })
})

describe('testConnection', () => {
  it('reports ok with time to first token', async () => {
    const r = await testConnection(client('groq', async () => sse(GROQ_SSE)))
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.firstTokenMs).toBeGreaterThanOrEqual(0)
  })
  it('returns the typed error instead of throwing', async () => {
    const r = await testConnection(client('anthropic', async () => errorRes(401, 'nope')))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toBeInstanceOf(AuthError)
  })
  it('treats an empty stream as a failure', async () => {
    const r = await testConnection(client('groq', async () => sse('data: [DONE]\n\n')))
    expect(r.ok).toBe(false)
  })
})

describe('MockLlmClient', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('streams the scripted text in chunks with first-token and per-token delays', async () => {
    const llm = new MockLlmClient(() => 'abcdefghij', { firstTokenMs: 100, tokenMs: 10, chunkChars: 4 })
    const seen: [number, string][] = []
    const t0 = Date.now()
    const p = (async () => {
      for await (const d of llm.stream(REQ)) seen.push([Date.now() - t0, d])
    })()
    await vi.advanceTimersByTimeAsync(200)
    await p
    expect(seen).toEqual([[100, 'abcd'], [110, 'efgh'], [120, 'ij']])
    expect(llm.calls).toHaveLength(1)
  })
  it('stops when aborted', async () => {
    const llm = new MockLlmClient(() => 'abcdefghij', { firstTokenMs: 100 })
    const ctrl = new AbortController()
    const p = collect(llm.stream({ ...REQ, signal: ctrl.signal })).catch((e) => e)
    ctrl.abort()
    expect(await p).toMatchObject({ name: 'AbortError' })
  })
})
