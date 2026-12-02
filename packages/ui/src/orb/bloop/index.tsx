'use client'

import { useEffect, useRef } from 'react'
import { cn } from '../../lib/cn'
import { attachGpuGate, deferUntilVisible, prefersReducedMotion } from '../gpu-runtime'
import { createMorph, enteredAt, enterState, MORPH_SECONDS, morphWeights, smoothLevel, splitBands } from '../morph'
import { BloopState, type OrbBloopProps } from './types'
import { BLOOP_WGSL } from './bloop.wgsl'

export function OrbBloop({
  demoMode = false,
  state = BloopState.idle,
  bloopColorMain = [0.1, 0.5, 1.0],
  bloopColorLow = [0.1, 0.2, 0.8],
  bloopColorMid = [0.2, 0.4, 0.9],
  bloopColorHigh = [0.5, 0.8, 1.0],
  size = '100%',
  levelRef,
  onUnsupported,
  watercolorStrength = 0.5,
  watercolorAnimated = false,
  className = '',
  style,
}: OrbBloopProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const startTime = useRef(performance.now())
  const morphRef = useRef(createMorph(state, 0))
  const audioAverageRef = useRef([0, 0, 0, 0])
  const cumulativeAudioRef = useRef([0, 0, 0, 0])
  const lastTimeRef = useRef(performance.now())
  const propsRef = useRef({
    state,
    demoMode,
    bloopColorMain,
    bloopColorLow,
    bloopColorMid,
    bloopColorHigh,
    watercolorStrength,
    watercolorAnimated,
    levelRef,
    onUnsupported,
  })
  propsRef.current = {
    state,
    demoMode,
    bloopColorMain,
    bloopColorLow,
    bloopColorMid,
    bloopColorHigh,
    watercolorStrength,
    watercolorAnimated,
    levelRef,
    onUnsupported,
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    let stop: (() => void) | undefined
    let disposeGpu: (() => void) | undefined
    let disposeGate: (() => void) | undefined
    let disposeDefer: (() => void) | undefined

    async function mount() {
      const currentCanvas = canvasRef.current
      if (cancelled || !currentCanvas) return
      const { init, effect, surface, frameLoop } = await import('vgpu')
      const gpu = await init()
      if (cancelled || !canvasRef.current) {
        gpu.dispose()
        return
      }

      morphRef.current = createMorph(propsRef.current.state, (performance.now() - startTime.current) / 1000)
      const gate = attachGpuGate(currentCanvas)
      disposeGate = gate.dispose
      if (gate.state.lowPower) {
        currentCanvas.width = 160
        currentCanvas.height = 160
      }
      const canvasSurface = surface(gpu, currentCanvas, {
        format: 'bgra8unorm',
        alphaMode: 'premultiplied',
        ...(gate.state.lowPower ? { dpr: 1 } : {}),
      })
      const fx = effect(gpu, BLOOP_WGSL, { blend: 'premultiplied' })
      let lastDraw = 0
      const loop = frameLoop(gpu, (frame) => {
        if (gate.state.paused) return
        const now = performance.now()
        if (gate.frameMs && now - lastDraw < gate.frameMs) return
        lastDraw = now
        const reduced = prefersReducedMotion()
        const time = (now - startTime.current) / 1000
        const p = propsRef.current
        const activeState = p.state
        morphRef.current = enterState(morphRef.current, activeState, time, reduced ? 0 : MORPH_SECONDS)
        const morph = morphRef.current

        let avg: number[]
        if (p.levelRef) {
          avg = splitBands(p.levelRef.current, time)
        } else if (p.demoMode) {
          const stateTime = time - enteredAt(morph)
          if (activeState === BloopState.speak) {
            // Speech prosody simulation: syllabic pulses, vowel formants, consonant bursts
            const wordRhythm = Math.sin(stateTime * 4.2) * 0.5 + 0.5
            const syllable = Math.sin(stateTime * 14.8) * 0.5 + 0.5
            const microJitter = Math.sin(stateTime * 28.0) * 0.5 + 0.5
            const burst = Math.pow(syllable * wordRhythm, 1.4)

            const low = Math.min(1.0, 0.28 + burst * 0.65 + Math.sin(stateTime * 7.0) * 0.12)
            const mid = Math.min(1.0, 0.22 + (Math.sin(stateTime * 11.5) * 0.5 + 0.5) * 0.62)
            const high = Math.min(1.0, 0.16 + microJitter * 0.42)
            avg = [Math.min(1.0, low * 0.5 + mid * 0.35 + high * 0.15), low, mid, high]
          } else {
            const level =
              activeState === BloopState.listen
                ? 0.2 + (Math.sin(stateTime * 3.0) * 0.5 + 0.5) * 0.35 + Math.sin(stateTime * 8.2) * 0.15 + 0.15
                : activeState === BloopState.think
                  ? 0.16 + (Math.sin(time * 3.6) * 0.5 + 0.5) * 0.26
                  : Math.sin(time * 1.8) * 0.06 + 0.06
            avg = splitBands(level, time)
          }
        } else {
          avg = splitBands(0, time)
        }
        const dt = Math.min(now - lastTimeRef.current, 100) / 1000
        lastTimeRef.current = now
        for (let i = 0; i < 4; i++) {
          const smoothed = smoothLevel(audioAverageRef.current[i]!, avg[i]!, dt)
          audioAverageRef.current[i] = smoothed
          cumulativeAudioRef.current[i]! += smoothed * (60 * dt) * 0.25
        }

        fx.set({
          ubo: {
            time: reduced ? 100 : time,
            micLevel: audioAverageRef.current[0],
            stateWeights: morphWeights(morph, time, reduced ? 0 : MORPH_SECONDS),
            stateEntered: reduced ? [0, 0, 0, 0] : morph.entered,
            avgMag: audioAverageRef.current,
            cumulativeAudio: cumulativeAudioRef.current,
            viewport: [canvasRef.current?.width || 512, canvasRef.current?.height || 512],
            watercolorStrength: gate.state.lowPower ? 0 : p.watercolorStrength,
            watercolorAnimated: 0,
            bloopColorMain: [...p.bloopColorMain, 1],
            bloopColorLow: [...p.bloopColorLow, 1],
            bloopColorMid: [...p.bloopColorMid, 1],
            bloopColorHigh: [...p.bloopColorHigh, 1],
          },
        })
        frame.pass({ target: canvasSurface, clear: [0, 0, 0, 0] }, fx)
      })
      stop = () => loop.stop()
      disposeGpu = () => gpu.dispose()
    }

    disposeDefer = deferUntilVisible(canvas, () => {
      mount().catch((error) => {
        console.error('OrbBloop WebGPU init failed:', error)
        propsRef.current.onUnsupported?.()
      })
    })
    return () => {
      cancelled = true
      disposeDefer?.()
      stop?.()
      disposeGate?.()
      disposeGpu?.()
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      width={512}
      height={512}
      className={cn('aspect-square', className)}
      style={{
        width: typeof size === 'number' ? `${size}px` : size,
        height: typeof size === 'number' ? `${size}px` : size,
        ...style,
      }}
    />
  )
}
