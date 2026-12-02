'use client'

import type React from 'react'
import { useEffect, useRef } from 'react'
import { cn } from '../lib/cn'
import { BloopState } from './bloop/types'
import { smoothLevel } from './morph'

const STATE_CLASS: Record<BloopState, string> = {
  [BloopState.idle]: 'ds-orb--idle',
  [BloopState.listen]: 'ds-orb--listening',
  [BloopState.think]: 'ds-orb--thinking',
  [BloopState.speak]: 'ds-orb--speaking',
}

export interface OrbFallbackProps {
  state?: BloopState
  /** Fixed CSS length (not a percentage): the orb's shape is derived from it. A number is pixels. */
  size?: number | string
  /** A 0..1 level you update yourself, as for OrbBloop. */
  levelRef?: React.RefObject<number>
  className?: string
  style?: React.CSSProperties
}

/** The `.ds-orb` CSS orb from tokens.css, used where WebGPU is unavailable. */
export function OrbFallback({ state = BloopState.idle, size, levelRef, className, style }: OrbFallbackProps): React.ReactElement {
  const ref = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!levelRef) return
    let level = 0
    let last = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      level = smoothLevel(level, levelRef.current, Math.min(now - last, 100) / 1000)
      last = now
      ref.current?.style.setProperty('--orb-level', level.toFixed(3))
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [levelRef])

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={cn('ds-orb', STATE_CLASS[state], className)}
      style={{ ...(size !== undefined && { '--orb-size': typeof size === 'number' ? `${size}px` : size }), ...style } as React.CSSProperties}
    />
  )
}
