import type React from 'react'

export const BloopState = {
  idle: 'idle',
  listen: 'listen',
  think: 'think',
  speak: 'speak',
} as const

export type BloopState = (typeof BloopState)[keyof typeof BloopState]

export interface OrbBloopProps {
  demoMode?: boolean
  state?: BloopState
  bloopColorMain?: [number, number, number]
  bloopColorLow?: [number, number, number]
  bloopColorMid?: [number, number, number]
  bloopColorHigh?: [number, number, number]
  /** A number is pixels; a string is any CSS length. Defaults to filling the parent. */
  size?: number | string
  /** Drives the orb from a 0..1 level you update yourself, such as a call's audio level. */
  levelRef?: React.RefObject<number>
  /** Called when WebGPU is missing or fails to start. */
  onUnsupported?: () => void
  watercolorStrength?: number
  watercolorAnimated?: boolean
  className?: string
  style?: React.CSSProperties
}
