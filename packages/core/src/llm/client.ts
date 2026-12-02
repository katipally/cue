import type { ProviderId } from '@cue/shared'
import type { LlmClient, LlmRequest } from '../types'
import { defaultModel } from './providers'
import { ApiError, AuthError, CorsError, LlmError, NetworkError, RateLimitError, TimeoutError } from './errors'
import { sseEvents, type SseEvent } from './sse'

export interface LlmClientConfig {
  provider: ProviderId
  apiKey: string
  model?: string
  fetchImpl?: typeof fetch
}

interface Provider {
  url: string
  headers(apiKey: string): Record<string, string>
  body(req: LlmRequest, model: string): unknown
  /** Returns a text delta, or undefined to skip the event. Throws on in-stream error events. */
  delta(ev: SseEvent): string | undefined
}

const MAX_RETRIES = 2
const BASE_BACKOFF_MS = 400
// A real-time cue is worthless after a long wait, so surface the rate limit instead.
const MAX_RETRY_WAIT_MS = 5000
const WARM_TIMEOUT_MS = 6000

const json = (ev: SseEvent) => {
  try {
    return JSON.parse(ev.data)
  } catch {
    return undefined
  }
}

const PROVIDERS: Record<ProviderId, Provider> = {
  // Docs: platform.claude.com/docs/en/build-with-claude/streaming, .../models/haiku-5-5/overview
  anthropic: {
    url: 'https://api.anthropic.com/v1/messages',
    headers: (key) => ({
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    }),
    // Claude 5.x rejects temperature, so it is never sent. Thinking is on by default and adds seconds before the first token.
    body: (req, model) => ({
      model,
      max_tokens: req.maxTokens,
      stream: true,
      system: req.cacheSystem
        ? [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }]
        : req.system,
      messages: req.messages,
      ...anthropicThinking(model),
    }),
    delta(ev) {
      const d = json(ev)
      if (d?.type === 'error') throw new ApiError(d.error?.message ?? 'stream error', d.error?.type === 'overloaded_error' ? 529 : undefined)
      return d?.type === 'content_block_delta' && d.delta?.type === 'text_delta' ? d.delta.text : undefined
    },
  },
  // Responses API: the current models are documented there, and its CORS preflight allows any origin.
  openai: {
    url: 'https://api.openai.com/v1/responses',
    headers: (key) => ({ authorization: `Bearer ${key}` }),
    body: (req, model) => ({
      model,
      instructions: req.system,
      input: req.messages,
      max_output_tokens: Math.max(16, req.maxTokens), // API minimum is 16
      stream: true,
      store: false,
      ...(model.startsWith('gpt-6') && { reasoning: { effort: 'none' } }),
    }),
    delta(ev) {
      const d = json(ev)
      if (d?.type === 'error') throw new ApiError(d.message ?? 'stream error')
      if (d?.type === 'response.failed') throw new ApiError(d.response?.error?.message ?? 'response failed')
      return d?.type === 'response.output_text.delta' ? d.delta : undefined
    },
  },
  groq: {
    url: 'https://api.groq.com/openai/v1/chat/completions',
    headers: (key) => ({ authorization: `Bearer ${key}` }),
    body: (req, model) => ({
      model,
      messages: [{ role: 'system', content: req.system }, ...req.messages],
      max_completion_tokens: req.maxTokens,
      stream: true,
      ...(req.temperature !== undefined && { temperature: req.temperature }),
      ...(model.startsWith('openai/gpt-oss') && { reasoning_effort: 'low' }),
    }),
    delta(ev) {
      if (ev.data === '[DONE]') return undefined
      const d = json(ev)
      if (d?.error) throw new ApiError(d.error.message ?? 'stream error')
      return d?.choices?.[0]?.delta?.content || undefined
    },
  },
}

function anthropicThinking(model: string) {
  if (model.startsWith('claude-haiku-5')) return { thinking: { type: 'disabled' } }
  if (model.startsWith('claude-sonnet-5-5')) return { thinking: { type: 'between_tools' } }
  return {}
}

function retryAfterMs(res: Response): number | undefined {
  const h = res.headers.get('retry-after')
  if (!h) return undefined
  const secs = Number(h)
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000)
  const at = Date.parse(h)
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now())
}

async function httpError(res: Response): Promise<LlmError> {
  const body = await res.json().catch(() => undefined)
  const msg = body?.error?.message ?? `HTTP ${res.status}`
  if (res.status === 401 || res.status === 403) return new AuthError(msg, res.status)
  if (res.status === 429) return new RateLimitError(msg, retryAfterMs(res))
  return new ApiError(msg, res.status)
}

const retryable = (e: LlmError) => e instanceof RateLimitError || (e.status !== undefined && e.status >= 500)

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer)
      reject(signal!.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, ms)
    if (signal?.aborted) abort()
    else signal?.addEventListener('abort', abort, { once: true })
  })
}

/** TypeError is how fetch reports both CORS blocks and unreachable hosts; navigator.onLine separates the offline case. */
function classifyFetchError(e: unknown): unknown {
  if (!(e instanceof TypeError)) return e
  return globalThis.navigator?.onLine === false
    ? new NetworkError('Offline')
    : new CorsError('Request blocked by CORS or host unreachable')
}

export function createLlmClient({ provider, apiKey, model, fetchImpl }: LlmClientConfig): LlmClient {
  const p = PROVIDERS[provider]
  const modelId = model ?? defaultModel(provider)

  async function open(req: LlmRequest): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      let res: Response
      try {
        res = await (fetchImpl ?? fetch)(p.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...p.headers(apiKey) },
          body: JSON.stringify(p.body(req, modelId)),
          signal: req.signal,
        })
      } catch (e) {
        throw classifyFetchError(e)
      }
      if (res.ok && res.body) return res
      const err = res.ok ? new ApiError('Empty response body') : await httpError(res)
      const wait = err instanceof RateLimitError && err.retryAfterMs !== undefined ? err.retryAfterMs : BASE_BACKOFF_MS * 2 ** attempt
      if (!retryable(err) || attempt >= MAX_RETRIES || wait > MAX_RETRY_WAIT_MS) throw err
      await sleep(wait, req.signal)
    }
  }

  const client: LlmClient = {
    async *stream(req) {
      const res = await open(req)
      try {
        for await (const ev of sseEvents(res.body!)) {
          const text = p.delta(ev)
          if (text) yield text
        }
      } catch (e) {
        if (e instanceof LlmError || req.signal?.aborted) throw e
        throw new NetworkError(e instanceof Error ? e.message : 'Stream interrupted')
      }
    },
    async warm(system) {
      const signal = AbortSignal.timeout(WARM_TIMEOUT_MS)
      try {
        for await (const _ of client.stream({ system, messages: [{ role: 'user', content: 'ok' }], maxTokens: 1, cacheSystem: true, signal })) break
      } catch (e) {
        throw signal.aborted ? new TimeoutError('Warm-up timed out') : e
      }
    },
  }
  return client
}

export type TestResult = { ok: true; firstTokenMs: number } | { ok: false; error: LlmError }

export async function testConnection(client: LlmClient, timeoutMs = 10_000): Promise<TestResult> {
  const t0 = performance.now()
  try {
    for await (const _ of client.stream({
      system: 'Reply with the single word OK.',
      messages: [{ role: 'user', content: 'ping' }],
      maxTokens: 8,
      signal: AbortSignal.timeout(timeoutMs),
    })) return { ok: true, firstTokenMs: performance.now() - t0 }
    return { ok: false, error: new ApiError('Stream ended without any text') }
  } catch (e) {
    return { ok: false, error: e instanceof LlmError ? e : new NetworkError(e instanceof Error ? e.message : String(e)) }
  }
}
