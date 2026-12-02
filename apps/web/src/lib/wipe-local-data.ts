import type { Services } from "./services"

export const FIRST_RUN_ROUTE = "/setup"

/** The browser APIs a wipe touches, so a test can stand in for them. */
export interface WipeEnv {
  indexedDB?: Pick<IDBFactory, "deleteDatabase"> & { databases?: IDBFactory["databases"] }
  caches?: Pick<CacheStorage, "keys" | "delete">
  localStorage?: Pick<Storage, "clear" | "length">
  sessionStorage?: Pick<Storage, "clear" | "length">
  navigate(path: string): void
}

const APP_DB = "cue"

const browserEnv = (): WipeEnv => ({
  indexedDB: typeof indexedDB === "undefined" ? undefined : indexedDB,
  caches: typeof caches === "undefined" ? undefined : caches,
  localStorage: tryStorage(() => localStorage),
  sessionStorage: tryStorage(() => sessionStorage),
  navigate: (path) => window.location.assign(path),
})

function tryStorage(get: () => Storage): Storage | undefined {
  try {
    return get()
  } catch {
    return undefined
  }
}

const idbNames = async (idb: NonNullable<WipeEnv["indexedDB"]>): Promise<string[]> =>
  idb.databases ? (await idb.databases()).flatMap((d) => d.name ?? []) : [APP_DB]

function deleteDatabase(idb: NonNullable<WipeEnv["indexedDB"]>, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = idb.deleteDatabase(name)
    req.onsuccess = () => resolve()
    req.onerror = () => reject(req.error ?? new Error(`Could not delete the ${name} database`))
    req.onblocked = () => reject(new Error(`The ${name} database is open in another Cue tab`))
  })
}

/** Removes everything Cue keeps in this browser, then verifies it is gone. Throws naming whatever survived. O(databases + caches). */
export async function wipeLocalData(services: Pick<Services, "reset" | "modelsInUse" | "store">, env: WipeEnv = browserEnv()): Promise<void> {
  if (services.modelsInUse) throw new Error("End the call first.")
  await services.reset()
  await services.store.deleteAll()

  const leftovers: string[] = []
  if (env.indexedDB) {
    const idb = env.indexedDB
    for (const name of await idbNames(idb)) await deleteDatabase(idb, name)
    if (idb.databases) leftovers.push(...(await idbNames(idb)).map((n) => `database ${n}`))
  }
  if (env.caches) {
    const store = env.caches
    await Promise.all((await store.keys()).map((k) => store.delete(k)))
    leftovers.push(...(await store.keys()).map((k) => `cache ${k}`))
  }
  for (const [name, storage] of [["localStorage", env.localStorage], ["sessionStorage", env.sessionStorage]] as const) {
    storage?.clear()
    if (storage?.length) leftovers.push(name)
  }
  if (leftovers.length) throw new Error(`Could not remove: ${leftovers.join(", ")}`)
  env.navigate(FIRST_RUN_ROUTE)
}
