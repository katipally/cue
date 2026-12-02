import type { Store } from "@cue/core"
import type { Settings } from "@cue/shared"
import { useCallback, useSyncExternalStore } from "react"
import { useServices } from "./services"

interface Slot {
  value: Settings | null
  ready: Promise<void>
  listeners: Set<() => void>
}

// One slot per Store, so every component sees the same value and writes merge instead of clobbering.
const slots = new WeakMap<Store, Slot>()

function read(store: Store, slot: Slot) {
  return store.getSettings().then(
    (value) => {
      slot.value = value
      for (const l of slot.listeners) l()
    },
    (e) => {
      slots.delete(store)
      throw e
    },
  )
}

function slotFor(store: Store): Slot {
  let slot = slots.get(store)
  if (!slot) {
    slot = { value: null, ready: Promise.resolve(), listeners: new Set() }
    slot.ready = read(store, slot)
    slot.ready.catch(() => {})
    slots.set(store, slot)
  }
  return slot
}

/** Re-reads settings after something outside this hook rewrote the store, such as a full delete. */
export const reloadSettings = (store: Store) => read(store, slotFor(store))

async function merge(store: Store, patch: Partial<Settings>) {
  const slot = slotFor(store)
  if (!slot.value) await slot.ready
  slot.value = { ...slot.value, ...patch } as Settings
  for (const l of slot.listeners) l()
  return store.saveSettings(slot.value)
}

/** Shared settings. `settings` is null until the first read finishes. `update` merges a patch into the loaded value and persists it. */
export function useSettings() {
  const { store } = useServices()
  const subscribe = useCallback(
    (onChange: () => void) => {
      const slot = slotFor(store)
      slot.listeners.add(onChange)
      return () => void slot.listeners.delete(onChange)
    },
    [store],
  )
  const settings = useSyncExternalStore(
    subscribe,
    () => slots.get(store)?.value ?? null,
    () => null,
  )
  const update = useCallback((patch: Partial<Settings>) => merge(store, patch), [store])
  return { settings, update }
}
