'use client'

import { useSyncExternalStore } from 'react'

const DARK = '(prefers-color-scheme: dark)'

function subscribe(onChange: () => void): () => void {
  const mql = window.matchMedia(DARK)
  const observer = new MutationObserver(onChange)
  mql.addEventListener('change', onChange)
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'], attributes: true })
  return () => {
    mql.removeEventListener('change', onChange)
    observer.disconnect()
  }
}

function getSnapshot(): 'light' | 'dark' {
  const forced = document.documentElement.dataset.theme
  return forced === 'dark' || (forced !== 'light' && window.matchMedia(DARK).matches) ? 'dark' : 'light'
}

/** The scheme the tokens resolve to: a forced `data-theme` wins over the OS setting. */
export function useColorScheme(): 'light' | 'dark' {
  return useSyncExternalStore(subscribe, getSnapshot, () => 'light')
}
