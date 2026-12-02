import Dexie, { type EntityTable } from 'dexie'
import { z } from 'zod'
import { type Bot, BotSchema, CallRecordSchema, DEFAULT_SETTINGS, LIVE_COPILOT_ID, MethodologySchema, PlaybookDocSchema, type PlaybookDoc, type Settings, SettingsSchema, type CallRecord, type ProviderId } from '@cue/shared'
import { builtInBots, isBuiltInBot, LIVE_COPILOT } from '../practice/bots'
import type { Store } from '../types'

interface SecretRow { provider: ProviderId; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer }

type CueDb = Dexie & {
  settings: EntityTable<{ key: string; value: unknown }, 'key'>
  calls: EntityTable<{ id: string; startedAt: number }, 'id'>
  bots: EntityTable<{ id: string }, 'id'>
  secrets: EntityTable<SecretRow, 'provider'>
  keys: EntityTable<{ id: string; key: CryptoKey }, 'id'>
}

export type CueStore = Store & {
  requestPersist(): Promise<boolean>
}

/** The record failed schema validation; retrying the same data cannot succeed. */
export class StoreValidationError extends Error {
  constructor(readonly issues: string) {
    super(`Call record is not valid: ${issues}`)
    this.name = 'StoreValidationError'
  }
}

/** The browser refused the write for lack of storage space. */
export class StoreQuotaError extends Error {
  constructor(cause: unknown) {
    super('Not enough storage space to save this call', { cause })
    this.name = 'StoreQuotaError'
  }
}

const isQuotaError = (e: unknown) => [e, (e as { inner?: unknown })?.inner].some((x) => (x as Error | undefined)?.name === 'QuotaExceededError')

const OPTIONAL_NUMBERS = new Set(['vad', 'stt'])

/** One bad measurement must not cost the whole call: optional stage timings are dropped, every other non-finite number becomes 0. O(size). */
function finiteOnly(v: unknown): unknown {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  if (Array.isArray(v)) return v.map(finiteOnly)
  if (typeof v !== 'object' || v === null) return v
  return Object.fromEntries(
    Object.entries(v).flatMap(([k, x]) => (typeof x === 'number' && !Number.isFinite(x) && OPTIONAL_NUMBERS.has(k) ? [] : [[k, finiteOnly(x)]])),
  )
}

const SAMPLE_DOC_ROW = 'sample-doc'
const MASTER_KEY_ROW = 'master'

const SETTINGS_ROW = 'settings'
/** The old playbook kept competitor names as one battlecard doc with this id, one chunk per name. */
const LEGACY_COMPETITORS_ID = 'competitors'

function readSettings(raw: unknown): Settings {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS }
  for (const [k, schema] of Object.entries(SettingsSchema.shape)) {
    const r = schema.safeParse(obj[k])
    if (r.success && r.data !== undefined) out[k] = r.data
  }
  return out as Settings
}

// A drifted post-call block should not hide the whole call.
function readCall(raw: unknown): CallRecord | null {
  const full = CallRecordSchema.safeParse(raw)
  if (full.success) return full.data
  if (typeof raw !== 'object' || raw === null) return null
  const { summary: _s, followUp: _f, crm: _c, ...core } = raw as Record<string, unknown>
  const bare = CallRecordSchema.safeParse(core)
  return bare.success ? bare.data : null
}

const pick = ({ docs, methodology, competitors }: Bot) => ({ docs, methodology, competitors })

const compact = <T>(xs: (T | null)[]): T[] => xs.filter((x): x is T => x !== null)

export interface StoreOptions {
  /** Builds the product document every built-in bot knows. It runs once; the result is kept on this device. */
  loadSampleDoc?: () => Promise<PlaybookDoc>
}

export function createStore(name = 'cue', { loadSampleDoc }: StoreOptions = {}): CueStore {
  const db = new Dexie(name) as CueDb
  db.version(1).stores({
    settings: 'key',
    calls: 'id, startedAt',
    playbook: 'id',
    secrets: 'provider',
    keys: 'id',
  })
  db.version(2).stores({ bots: 'id, createdAt' })
  // The global playbook became the live copilot's knowledge. The upgrade runs once, so nothing is moved twice.
  db.version(3)
    .stores({ playbook: null })
    .upgrade(async (tx) => {
      const rows = (await tx.table('playbook').toArray()).map((r) => PlaybookDocSchema.safeParse(r)).flatMap((r) => (r.success ? [r.data] : []))
      const methodology = MethodologySchema.safeParse((await tx.table('settings').get(SETTINGS_ROW))?.value?.methodology)
      const docs = rows.filter((d) => d.id !== LEGACY_COMPETITORS_ID)
      const competitors = rows.find((d) => d.id === LEGACY_COMPETITORS_ID)?.chunks.map((c) => c.text) ?? []
      if (docs.length || competitors.length || methodology.data)
        await tx.table('bots').put({ ...LIVE_COPILOT, docs, competitors, methodology: methodology.data ?? LIVE_COPILOT.methodology })
    })

  let sampleDocs: Promise<PlaybookDoc[]> | undefined
  const getSampleDocs = () =>
    (sampleDocs ??= (async () => {
      const cached = PlaybookDocSchema.safeParse((await db.settings.get(SAMPLE_DOC_ROW))?.value)
      if (cached.success) return [cached.data]
      if (!loadSampleDoc) return []
      const doc = await loadSampleDoc()
      await db.settings.put({ key: SAMPLE_DOC_ROW, value: doc }).catch(() => {})
      return [doc]
    })().catch(() => {
      sampleDocs = undefined
      return []
    }))
  const builtIns = async () => {
    const stored = BotSchema.safeParse(await db.bots.get(LIVE_COPILOT_ID))
    return builtInBots(await getSampleDocs(), stored.success ? { ...LIVE_COPILOT, ...pick(stored.data) } : undefined)
  }

  // Non-extractable: the raw bytes never leave WebCrypto, only the handle is persisted.
  // WebCrypto must not be awaited inside a Dexie transaction: IndexedDB would auto-commit it.
  let masterKey: Promise<CryptoKey> | undefined
  const getMasterKey = () =>
    (masterKey ??= (async () => {
      const existing = await db.keys.get(MASTER_KEY_ROW)
      if (existing) return existing.key
      const fresh = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
      return db.transaction('rw', db.keys, async () => {
        const raced = await db.keys.get(MASTER_KEY_ROW)
        if (raced) return raced.key
        await db.keys.put({ id: MASTER_KEY_ROW, key: fresh })
        return fresh
      })
    })().catch((err) => {
      masterKey = undefined
      throw err
    }))

  return {
    async getSettings() {
      return readSettings((await db.settings.get(SETTINGS_ROW))?.value)
    },
    async saveSettings(s) {
      await db.settings.put({ key: SETTINGS_ROW, value: SettingsSchema.parse(s) })
    },

    async setApiKey(provider, key) {
      if (!key) return void (await db.secrets.delete(provider))
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await getMasterKey(), new TextEncoder().encode(key))
      await db.secrets.put({ provider, iv, data })
    },
    async getApiKey(provider) {
      const row = await db.secrets.get(provider)
      if (!row) return null
      try {
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv }, await getMasterKey(), row.data)
        return new TextDecoder().decode(plain)
      } catch {
        return null
      }
    },

    async listCalls() {
      const rows = await db.calls.orderBy('startedAt').reverse().toArray()
      return compact(rows.map(readCall))
    },
    async getCall(id) {
      return readCall(await db.calls.get(id))
    },
    async saveCall(c) {
      const parsed = CallRecordSchema.safeParse(finiteOnly(c))
      if (!parsed.success) throw new StoreValidationError(z.prettifyError(parsed.error))
      try {
        await db.calls.put(parsed.data)
      } catch (e) {
        throw isQuotaError(e) ? new StoreQuotaError(e) : e
      }
    },
    async deleteCall(id) {
      await db.calls.delete(id)
    },
    async deleteCalls(ids) {
      await db.calls.bulkDelete([...ids])
    },

    // Built-in bots live in code, so they ship with each release and cannot be lost or deleted here. Only the live copilot can be edited: its saved copy replaces the one in code.
    async listBots() {
      const rows = await db.bots.orderBy('createdAt').toArray()
      return [...(await builtIns()), ...compact(rows.filter((r) => !isBuiltInBot(r.id)).map((r) => BotSchema.safeParse(r)).map((r) => (r.success ? r.data : null)))]
    },
    async getBot(id) {
      if (isBuiltInBot(id)) return (await builtIns()).find((b) => b.id === id) ?? null
      const parsed = BotSchema.safeParse(await db.bots.get(id))
      return parsed.success ? parsed.data : null
    },
    async saveBot(b) {
      if ((b.builtIn || isBuiltInBot(b.id)) && b.id !== LIVE_COPILOT_ID) throw new Error('Built-in bots cannot be changed. Duplicate it to make your own.')
      await db.bots.put(BotSchema.parse(b))
    },
    async deleteBot(id) {
      if (isBuiltInBot(id)) throw new Error('Built-in bots cannot be deleted.')
      await db.bots.delete(id)
    },

    async deleteAll() {
      masterKey = undefined
      sampleDocs = undefined
      await Promise.all(db.tables.map((t) => t.clear()))
    },

    async requestPersist() {
      return (await navigator.storage?.persist?.()) ?? false
    },
  }
}
