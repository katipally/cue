import { useCallback, useRef, useSyncExternalStore } from 'react'
import type { CallSession, SessionState } from './session'

export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  const ka = Object.keys(a)
  return ka.length === Object.keys(b).length && ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

const identity = (s: SessionState) => s

/**
 * Subscribes to a slice of session state. The component re-renders only when
 * `isEqual(previousSlice, nextSlice)` is false, so a 30 fps level update does not
 * touch components that select something else.
 */
export function useCallSession<T = SessionState>(
  session: CallSession,
  selector: (s: SessionState) => T = identity as (s: SessionState) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const last = useRef<{ value: T } | null>(null)
  const getSnapshot = useCallback(() => {
    const next = selector(session.getState())
    if (last.current && isEqual(last.current.value, next)) return last.current.value
    last.current = { value: next }
    return next
  }, [session, selector, isEqual])
  return useSyncExternalStore(session.subscribe, getSnapshot, getSnapshot)
}
