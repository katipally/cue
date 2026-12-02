import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import { type Bot, DEFAULT_BOT_ID, LIVE_COPILOT_ID } from '@cue/shared'
import { BUILT_IN_BOTS } from '../practice/bots'
import { createStore, type CueStore } from './store'

let n = 0
let store: CueStore
let dbName: string

beforeEach(() => {
  dbName = `cue-bots-${n++}`
  store = createStore(dbName)
})

const custom = (id: string, createdAt: number, over: Partial<Bot> = {}): Bot => ({
  id, name: id, role: 'coach', description: '', instructions: 'Be brief.', voice: 'Harper', docs: [], methodology: 'meddpicc', competitors: [], builtIn: false, createdAt, ...over,
})

describe('built-in bots', () => {
  it('are there on a fresh device: the default coach first, then two more coaches, three buyers and the live copilot', async () => {
    const bots = await store.listBots()
    expect(bots.map((b) => b.id)).toEqual(BUILT_IN_BOTS.map((b) => b.id))
    expect(bots[0]).toMatchObject({ id: DEFAULT_BOT_ID, name: 'Theo', role: 'coach', builtIn: true })
    expect(bots.filter((b) => b.role === 'buyer')).toHaveLength(3)
    expect(bots.at(-1)).toMatchObject({ id: LIVE_COPILOT_ID, role: 'copilot', builtIn: true, docs: [], competitors: [], methodology: 'meddpicc' })
    for (const b of bots) expect(b.docs).toEqual([])
  })

  it('all know the sample product brief, loaded once, kept on the device, and retried after a failure', async () => {
    const doc = { id: 'sample', name: 'brief.pdf', kind: 'product' as const, size: 9, chunks: [{ id: 'sample:0', text: 'The brief.' }] }
    let calls = 0
    let fail = true
    const first = createStore(dbName, { loadSampleDoc: async () => (calls++, fail ? Promise.reject(new Error('offline')) : doc) })
    expect((await first.getBot(DEFAULT_BOT_ID))?.docs).toEqual([])
    fail = false
    expect((await first.listBots()).filter((b) => b.builtIn).map((b) => b.docs)).toEqual(BUILT_IN_BOTS.map(() => [doc]))
    expect((await first.getBot('buyer-curious-cfo'))?.docs).toEqual([doc])
    expect(calls).toBe(2)

    const offline = createStore(dbName)
    expect((await offline.getBot(DEFAULT_BOT_ID))?.docs).toEqual([doc])
    await offline.deleteAll()
    expect((await offline.getBot(DEFAULT_BOT_ID))?.docs).toEqual([])
  })

  it('cannot be saved over or deleted, and resolve by id', async () => {
    expect((await store.getBot(DEFAULT_BOT_ID))?.name).toBe('Theo')
    await expect(store.saveBot({ ...BUILT_IN_BOTS[0]!, name: 'Hacked' })).rejects.toThrow(/built-in/i)
    await expect(store.saveBot(custom(DEFAULT_BOT_ID, 1))).rejects.toThrow(/built-in/i)
    await expect(store.deleteBot(DEFAULT_BOT_ID)).rejects.toThrow(/built-in/i)
    expect((await store.getBot(DEFAULT_BOT_ID))?.name).toBe('Theo')
  })
})

describe('live copilot', () => {
  it('is editable: knowledge is saved over the built-in, name and role stay, and it is listed once', async () => {
    const doc = { id: 'd', name: 'pricing.md', kind: 'pricing' as const, size: 3, chunks: [{ id: 'd:0', text: 'abc' }] }
    const copilot = (await store.getBot(LIVE_COPILOT_ID))!
    await store.saveBot({ ...copilot, name: 'Renamed', docs: [doc], methodology: 'bant', competitors: ['Gong'] })
    const saved = (await store.getBot(LIVE_COPILOT_ID))!
    expect(saved).toMatchObject({ name: 'Live copilot', role: 'copilot', builtIn: true, docs: [doc], methodology: 'bant', competitors: ['Gong'] })
    expect((await store.listBots()).filter((b) => b.id === LIVE_COPILOT_ID)).toHaveLength(1)
    await expect(store.deleteBot(LIVE_COPILOT_ID)).rejects.toThrow(/built-in/i)
  })
})

describe('live copilot default knowledge', () => {
  const doc = { id: 'sample', name: 'brief.pdf', kind: 'product' as const, size: 9, chunks: [{ id: 'sample:0', text: 'The brief.' }] }

  it('starts with the sample brief and MEDDPICC, and a saved copy replaces it even when emptied', async () => {
    const s = createStore(dbName, { loadSampleDoc: async () => doc })
    expect(await s.getBot(LIVE_COPILOT_ID)).toMatchObject({ docs: [doc], methodology: 'meddpicc', competitors: [] })
    await s.saveBot({ ...(await s.getBot(LIVE_COPILOT_ID))!, docs: [] })
    expect((await s.getBot(LIVE_COPILOT_ID))?.docs).toEqual([])
    expect((await s.getBot(DEFAULT_BOT_ID))?.docs).toEqual([doc])
  })
})

describe('custom bots', () => {
  it('roundtrip, list oldest first after the built-ins, update and delete', async () => {
    await store.saveBot(custom('b', 20))
    await store.saveBot(custom('a', 10, { name: 'First', docs: [{ id: 'd', name: 'x.md', kind: 'other', size: 3, chunks: [{ id: 'd:0', text: 'abc' }] }] }))
    expect((await store.listBots()).slice(BUILT_IN_BOTS.length).map((b) => b.id)).toEqual(['a', 'b'])
    expect((await store.getBot('a'))?.docs).toHaveLength(1)

    await store.saveBot(custom('a', 10, { name: 'Renamed' }))
    expect((await store.getBot('a'))?.name).toBe('Renamed')
    await store.deleteBot('a')
    expect(await store.getBot('a')).toBeNull()
  })

  it('rejects invalid bots and skips rows that drifted', async () => {
    await expect(store.saveBot(custom('x', 1, { name: '  ' }))).rejects.toThrow()
    await store.saveBot(custom('ok', 1))
    const raw = new Dexie(dbName)
    await raw.open()
    await raw.table('bots').put({ id: 'bad', name: 5 })
    raw.close()
    expect((await store.listBots()).map((b) => b.id)).not.toContain('bad')
    expect(await store.getBot('bad')).toBeNull()
  })

  it('are cleared by deleteAll, built-ins stay', async () => {
    await store.saveBot(custom('a', 1))
    await store.deleteAll()
    expect((await store.listBots()).map((b) => b.id)).toEqual(BUILT_IN_BOTS.map((b) => b.id))
  })
})

describe('migration', () => {
  const doc = { id: 'p', name: 'p.md', kind: 'product', size: 1, chunks: [{ id: 'p:0', text: 'hello' }] }
  const competitors = { id: 'competitors', name: 'Competitors', kind: 'battlecard', size: 0, chunks: [{ id: 'competitors:0', text: 'Gong' }, { id: 'competitors:1', text: 'Clari' }] }

  async function oldDevice(version: 1 | 2) {
    const old = new Dexie(dbName)
    old.version(1).stores({ settings: 'key', calls: 'id, startedAt', playbook: 'id', secrets: 'provider', keys: 'id' })
    if (version === 2) old.version(2).stores({ bots: 'id, createdAt' })
    await old.open()
    await old.table('playbook').bulkPut([doc, competitors])
    await old.table('settings').put({ key: 'settings', value: { model: 'm1', methodology: 'spiced' } })
    old.close()
  }

  it.each([1, 2] as const)('from version %i moves the playbook, competitors and methodology into the live copilot and keeps the rest', async (version) => {
    await oldDevice(version)
    const upgraded = createStore(dbName)
    expect(await upgraded.getBot(LIVE_COPILOT_ID)).toMatchObject({ docs: [doc], competitors: ['Gong', 'Clari'], methodology: 'spiced' })
    expect((await upgraded.getSettings()).model).toBe('m1')
    await upgraded.saveBot(custom('a', 1))
    expect((await upgraded.listBots()).map((b) => b.id)).toContain('a')
  })

  it('runs once: later edits to the copilot survive a reopen, and the old table is gone', async () => {
    await oldDevice(2)
    const first = createStore(dbName)
    const copilot = (await first.getBot(LIVE_COPILOT_ID))!
    await first.saveBot({ ...copilot, docs: [], competitors: [] })
    const second = createStore(dbName)
    expect(await second.getBot(LIVE_COPILOT_ID)).toMatchObject({ docs: [], competitors: [] })
    const raw = new Dexie(dbName)
    await raw.open()
    expect(raw.tables.map((t) => t.name)).not.toContain('playbook')
    raw.close()
  })

  it('leaves the copilot untouched when there was nothing to move', async () => {
    const old = new Dexie(dbName)
    old.version(1).stores({ settings: 'key', calls: 'id, startedAt', playbook: 'id', secrets: 'provider', keys: 'id' })
    await old.open()
    old.close()
    expect(await createStore(dbName).getBot(LIVE_COPILOT_ID)).toMatchObject({ docs: [], competitors: [], methodology: 'meddpicc' })
  })
})
