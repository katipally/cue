import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type CallRecord } from '@cue/shared'
import { createStore, StoreQuotaError, StoreValidationError, type CueStore } from './store'

let n = 0
let store: CueStore
let dbName: string

beforeEach(() => {
  dbName = `cue-test-${n++}`
  store = createStore(dbName)
})

const call = (id: string, startedAt: number): CallRecord => ({
  id, title: id, mode: 'live', startedAt, segments: [], cues: [], cueStatus: { 1: 'used' }, meddpicc: {},
})

describe('settings', () => {
  it('returns defaults when empty and roundtrips', async () => {
    expect(await store.getSettings()).toEqual(DEFAULT_SETTINGS)
    await store.saveSettings({ ...DEFAULT_SETTINGS, theme: 'dark', reducedMotion: 'on' })
    expect(await store.getSettings()).toMatchObject({ theme: 'dark', reducedMotion: 'on' })
  })

  it('falls back per field when stored data drifted', async () => {
    await store.getSettings()
    const raw = new Dexie(dbName)
    await raw.open()
    await raw.table('settings').put({ key: 'settings', value: { theme: 'neon', model: 'm1', obsolete: true } })
    raw.close()
    expect(await store.getSettings()).toEqual({ ...DEFAULT_SETTINGS, model: 'm1' })
  })
})

describe('api keys', () => {
  it('roundtrips and never stores plaintext', async () => {
    await store.setApiKey('anthropic', 'sk-ant-secret')
    expect(await store.getApiKey('anthropic')).toBe('sk-ant-secret')
    expect(await store.getApiKey('openai')).toBeNull()

    const raw = new Dexie(dbName)
    await raw.open()
    const row = await raw.table('secrets').get('anthropic')
    raw.close()
    expect(new TextDecoder().decode(row.data)).not.toContain('sk-ant')
    expect(row.iv).toHaveLength(12)
  })

  it('uses a fresh IV per write and a non-extractable key', async () => {
    await store.setApiKey('groq', 'k')
    const raw = new Dexie(dbName)
    await raw.open()
    const first = await raw.table('secrets').get('groq')
    await store.setApiKey('groq', 'k')
    const second = await raw.table('secrets').get('groq')
    const { key } = await raw.table('keys').get('master')
    raw.close()
    expect(first.iv).not.toEqual(second.iv)
    expect(key.extractable).toBe(false)
  })

  it('survives a reopen and clears on empty key', async () => {
    await store.setApiKey('openai', 'abc')
    expect(await createStore(dbName).getApiKey('openai')).toBe('abc')
    await store.setApiKey('openai', '')
    expect(await store.getApiKey('openai')).toBeNull()
  })

  it('returns null if the master key was replaced', async () => {
    await store.setApiKey('openai', 'abc')
    const raw = new Dexie(dbName)
    await raw.open()
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    await raw.table('keys').put({ id: 'master', key })
    raw.close()
    expect(await createStore(dbName).getApiKey('openai')).toBeNull()
  })

  it('concurrent first writes share one key', async () => {
    await Promise.all([store.setApiKey('openai', 'a'), store.setApiKey('groq', 'b'), store.setApiKey('anthropic', 'c')])
    expect(await Promise.all([store.getApiKey('openai'), store.getApiKey('groq'), store.getApiKey('anthropic')])).toEqual(['a', 'b', 'c'])
  })
})

describe('calls', () => {
  it('lists newest first, gets, and overwrites by id', async () => {
    await store.saveCall(call('a', 1))
    await store.saveCall(call('b', 3))
    await store.saveCall(call('c', 2))
    expect((await store.listCalls()).map((c) => c.id)).toEqual(['b', 'c', 'a'])
    expect((await store.getCall('a'))?.cueStatus).toEqual({ 1: 'used' })
    await store.saveCall({ ...call('a', 1), title: 'renamed' })
    expect((await store.getCall('a'))?.title).toBe('renamed')
    expect(await store.getCall('missing')).toBeNull()
  })

  it('deletes one call or many by id', async () => {
    for (const [id, t] of [['a', 1], ['b', 2], ['c', 3]] as const) await store.saveCall(call(id, t))
    await store.deleteCall('a')
    await store.deleteCalls(['b', 'nope'])
    expect((await store.listCalls()).map((c) => c.id)).toEqual(['c'])
  })

  it('keeps a call whose summary drifted and skips unreadable ones', async () => {
    await store.saveCall(call('ok', 1))
    const raw = new Dexie(dbName)
    await raw.open()
    await raw.table('calls').put({ ...call('drift', 2), summary: { overview: 1 } })
    await raw.table('calls').put({ id: 'junk', startedAt: 3 })
    raw.close()
    const ids = (await store.listCalls()).map((c) => c.id)
    expect(ids).toEqual(['drift', 'ok'])
  })
})

describe('saveCall hardening', () => {
  const cue = { seq: 1, type: 'objection', title: 't', say: 's', why: 'w', trigger: { segmentId: 'a', text: 't' }, priority: 1, createdAt: 1, latency: { vad: NaN, stt: Infinity, trigger: NaN, llmFirstToken: 5, total: -Infinity } } as const
  const seg = { id: 'a', speaker: 'rep', text: 'hi', isFinal: true, tStart: NaN, tEnd: Infinity, seq: 0 } as const

  it('sanitizes non-finite numbers instead of rejecting the call', async () => {
    await store.saveCall({ ...call('nan', 1), segments: [seg], cues: [cue] })
    const saved = (await store.getCall('nan'))!
    expect(saved.segments[0]).toMatchObject({ tStart: 0, tEnd: 0 })
    expect(saved.cues[0]!.latency).toEqual({ trigger: 0, llmFirstToken: 5, total: 0 })
  })

  it('throws StoreValidationError for a structurally bad record', async () => {
    const bad = { ...call('bad', 1), mode: 'nope' } as unknown as CallRecord
    const err = await store.saveCall(bad).catch((e) => e)
    expect(err).toBeInstanceOf(StoreValidationError)
    expect(err.issues).toContain('mode')
  })

  it('throws StoreQuotaError when the browser is out of space', async () => {
    await store.listCalls()
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    const err = await store.saveCall(call('big', 1)).catch((e) => e)
    put.mockRestore()
    expect(err).toBeInstanceOf(StoreQuotaError)
    expect(err).not.toBeInstanceOf(StoreValidationError)
  })
})

describe('maintenance', () => {
  it('deleteAll wipes data and secrets, and keys still work after', async () => {
    await store.saveSettings({ ...DEFAULT_SETTINGS, theme: 'dark' })
    await store.saveCall(call('a', 1))
    await store.setApiKey('openai', 'abc')
    await store.deleteAll()
    expect(await store.getSettings()).toEqual(DEFAULT_SETTINGS)
    expect(await store.listCalls()).toEqual([])
    expect(await store.getApiKey('openai')).toBeNull()
    await store.setApiKey('openai', 'xyz')
    expect(await store.getApiKey('openai')).toBe('xyz')
  })

  it('degrades without the storage API', async () => {
    expect(await store.requestPersist()).toBe(false)
  })
})
