import { BloopState } from './bloop/types'

export type Vec4 = [number, number, number, number]

const ORDER: readonly BloopState[] = [BloopState.idle, BloopState.listen, BloopState.think, BloopState.speak]

export const MORPH_SECONDS = 0.6

const STIFFNESS = 6
const settle = (t: number) => 1 - (1 + STIFFNESS * t) * Math.exp(-STIFFNESS * t)
const SETTLED = settle(1)

/** Critically damped spring, 0 to 1 over `duration` seconds. It never overshoots, so blend weights stay in range. */
export function morphProgress(elapsed: number, duration = MORPH_SECONDS): number {
  if (!(duration > 0) || elapsed >= duration) return 1
  return elapsed <= 0 ? 0 : settle(elapsed / duration) / SETTLED
}

const oneHot = (state: BloopState): Vec4 => ORDER.map((s) => (s === state ? 1 : 0)) as Vec4

export interface Morph {
  state: BloopState
  prevState: BloopState
  changedAt: number
  /** Blend weights when the current transition began, so an interrupted morph continues from where it was. */
  from: Vec4
  /** When each state was last entered, in ORDER. Its own entry animation runs from here. */
  entered: Vec4
}

export const createMorph = (state: BloopState, now: number): Morph => ({
  state,
  prevState: state,
  changedAt: now,
  from: oneHot(state),
  entered: oneHot(state).map(() => now) as Vec4,
})

/** When the current state was entered. */
export const enteredAt = (m: Morph): number => m.entered[ORDER.indexOf(m.state)]!

/** Blend weight per state, summing to 1. */
export function morphWeights(m: Morph, now: number, duration = MORPH_SECONDS): Vec4 {
  const p = morphProgress(now - m.changedAt, duration)
  const to = oneHot(m.state)
  return m.from.map((f, i) => f + (to[i]! - f) * p) as Vec4
}

export function enterState(m: Morph, state: BloopState, now: number, duration = MORPH_SECONDS): Morph {
  if (m.state === state) return m
  const entered = [...m.entered] as Vec4
  entered[ORDER.indexOf(state)] = now
  return { state, prevState: m.state, changedAt: now, from: morphWeights(m, now, duration), entered }
}

const ATTACK_SECONDS = 0.04
const RELEASE_SECONDS = 0.16

/** Frame-rate independent smoothing: fast to rise, slower to fall. */
export function smoothLevel(prev: number, next: number, dt: number): number {
  const tau = next > prev ? ATTACK_SECONDS : RELEASE_SECONDS
  return prev + (next - prev) * (1 - Math.exp(-dt / tau))
}

const BANDS = [
  { rate: 3.1, phase: 0, depth: 0.15, ambient: 0.07 },
  { rate: 5.3, phase: 1, depth: 0.3, ambient: 0.09 },
  { rate: 8.7, phase: 2, depth: 0.45, ambient: 0.11 },
] as const

/**
 * One level in, the shader's [all, low, mid, high] out. Each band wobbles at its own rate so the speak bars
 * move apart, and a faint ambient floor keeps them alive when the level is flat or zero.
 */
export function splitBands(level: number, time: number): Vec4 {
  const l = Math.min(1, Math.max(0, level))
  const [low, mid, high] = BANDS.map(({ rate, phase, depth, ambient }) => {
    const wobble = Math.sin(time * rate + phase) * 0.5 + 0.5
    return Math.max(l * (1 - depth + depth * wobble), ambient * wobble)
  }) as [number, number, number]
  return [l, low, mid, high]
}
