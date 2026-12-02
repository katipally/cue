// @vitest-environment jsdom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCallSession, type CallSession, type SessionState } from './session'
import { shallowEqual, useCallSession } from './react'
import { cue, FakeCueEngine, FakeSource, memoryStore } from './__tests__/fakes'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let container: HTMLElement
let engine: FakeCueEngine
let rep: FakeSource
let session: CallSession

beforeEach(async () => {
  vi.useFakeTimers()
  container = document.createElement('div')
  root = createRoot(container)
  engine = new FakeCueEngine()
  rep = new FakeSource('rep')
  session = createCallSession({ mode: 'live', store: memoryStore(), cueEngine: engine, sources: [rep] })
  await act(() => session.start())
})

afterEach(() => {
  act(() => root.unmount())
  session.dispose()
  vi.useRealTimers()
})

const render = (node: ReactNode) => act(() => root.render(node))
const tickFor = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

const selectLevel = (s: SessionState) => s.levels.rep
const selectCueSeq = (s: SessionState) => s.currentCue?.seq ?? 0

describe('useCallSession', () => {
  it('re-renders a component only when its slice changes', async () => {
    let levelRenders = 0
    let cueRenders = 0
    const levelView = () => (levelRenders++, createElement('i', null, useCallSession(session, selectLevel)))
    const cueView = () => (cueRenders++, createElement('b', null, useCallSession(session, selectCueSeq)))
    await render(createElement('div', null, createElement(levelView), createElement(cueView)))
    const [l0, c0] = [levelRenders, cueRenders]

    for (let i = 1; i <= 30; i++) {
      rep.lvl = i / 30
      await tickFor(33)
    }
    expect(levelRenders - l0).toBeGreaterThanOrEqual(25)
    expect(cueRenders).toBe(c0)
    expect(container.querySelector('i')!.textContent).toBe('1')

    await act(async () => engine.cueEm.emit(cue(5)))
    expect(cueRenders).toBe(c0 + 1)
    expect(container.querySelector('b')!.textContent).toBe('5')
  })

  it('supports an equality function for object slices', async () => {
    let renders = 0
    const objView = () => {
      const { seq } = useCallSession(session, (s) => ({ seq: s.currentCue?.seq ?? 0 }), shallowEqual)
      renders++
      return createElement('b', null, seq)
    }
    await render(createElement(objView))
    const before = renders
    rep.lvl = 0.9
    await tickFor(500)
    expect(renders).toBe(before)
  })

  it('without a selector returns the whole state', async () => {
    const wholeView = () => createElement('b', null, useCallSession(session).status)
    await render(createElement(wholeView))
    expect(container.textContent).toBe('live')
  })

  it('unsubscribes on unmount', async () => {
    const unsubscribed = vi.fn()
    const proxy: CallSession = {
      ...session,
      subscribe: (cb) => {
        const off = session.subscribe(cb)
        return () => (unsubscribed(), off())
      },
    }
    const probeView = () => createElement('b', null, useCallSession(proxy, selectLevel))
    await render(createElement(probeView))
    await render(null)
    expect(unsubscribed).toHaveBeenCalledTimes(1)
  })
})
