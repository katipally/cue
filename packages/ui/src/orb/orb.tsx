'use client'

import type React from 'react'
import { useEffect, useState } from 'react'
import { useColorScheme } from '../hooks/use-color-scheme'
import { OrbBloop } from './bloop'
import { BLOOP_PALETTES, BloopPaletteName } from './bloop/palettes'
import type { OrbBloopProps } from './bloop/types'
import { OrbFallback } from './orb-fallback'

export type OrbProps = Pick<OrbBloopProps, 'state' | 'levelRef' | 'className' | 'style'> & {
  /** Fixed CSS length, default 9rem. A number is pixels. */
  size?: number | string
  palette?: BloopPaletteName
}

const hasWebGpu = async (): Promise<boolean> => {
  try {
    return !!(await navigator.gpu?.requestAdapter())
  } catch {
    return false
  }
}

/** The WebGPU bloop orb in the stone and terracotta palette, or the CSS orb when WebGPU is missing or fails. */
export function Orb({ size = '9rem', palette, ...props }: OrbProps): React.ReactElement {
  const scheme = useColorScheme()
  const [gpu, setGpu] = useState(false)
  useEffect(() => {
    let live = true
    hasWebGpu().then((ok) => live && setGpu(ok))
    return () => {
      live = false
    }
  }, [])

  if (!gpu) return <OrbFallback size={size} {...props} />
  const colors = BLOOP_PALETTES[palette ?? (scheme === 'dark' ? BloopPaletteName.stoneDark : BloopPaletteName.stone)]
  return (
    <OrbBloop
      {...props}
      size={size}
      bloopColorMain={colors.main}
      bloopColorLow={colors.low}
      bloopColorMid={colors.mid}
      bloopColorHigh={colors.high}
      onUnsupported={() => setGpu(false)}
    />
  )
}
