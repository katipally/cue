import type { ProviderId } from '@cue/shared'

/** Display name and picker models per provider. The first model is the default. */
export const PROVIDER_CATALOG: Record<ProviderId, { name: string; models: readonly string[] }> = {
  anthropic: { name: 'Anthropic', models: ['claude-haiku-5-5'] },
  openai: { name: 'OpenAI', models: ['gpt-6-luna', 'gpt-6.1-terra'] },
  groq: { name: 'Groq', models: ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.1-8b-instant'] },
}

export const defaultModel = (provider: ProviderId): string => PROVIDER_CATALOG[provider].models[0]!
