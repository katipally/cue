import { cn } from "@cue/ui"
import { useEffect, useRef } from "react"

const BAR_CSS_PX = 3
const GAP_CSS_PX = 3
const SAMPLE_MS = 50

interface WaveformProps {
  /** Called every frame. Returns 0 to 1. Read from a ref or an analyser; it never needs to re-render. */
  getLevel: () => number
  /** Draws in the accent color, for a live source. */
  active?: boolean
  label?: string
  className?: string
}

/** Scrolling level history on a canvas: one bar per sample, newest on the right. Redraws on size and DPR changes. */
export function Waveform({ getLevel, active = false, label = "Audio level", className }: WaveformProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const getLevelRef = useRef(getLevel)
  getLevelRef.current = getLevel

  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext("2d")
    if (!el || !ctx) return
    let levels: number[] = []
    let cols = 0
    let raf = 0
    let lastSample = 0

    const resize = () => {
      const dpr = window.devicePixelRatio || 1
      const { width, height } = el.getBoundingClientRect()
      el.width = Math.max(1, Math.round(width * dpr))
      el.height = Math.max(1, Math.round(height * dpr))
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      cols = Math.max(1, Math.floor((width + GAP_CSS_PX) / (BAR_CSS_PX + GAP_CSS_PX)))
      levels = [...Array(Math.max(0, cols - levels.length)).fill(0), ...levels].slice(-cols)
    }

    const draw = (now: number) => {
      if (now - lastSample >= SAMPLE_MS) {
        lastSample = now
        levels.push(Math.min(1, Math.max(0, getLevelRef.current())))
        if (levels.length > cols) levels.shift()
      }
      const { width, height } = el.getBoundingClientRect()
      ctx.clearRect(0, 0, width, height)
      // The element's resolved text color follows theme and the active class without parsing tokens here.
      ctx.fillStyle = getComputedStyle(el).color
      const offset = width - levels.length * (BAR_CSS_PX + GAP_CSS_PX) + GAP_CSS_PX
      levels.forEach((level, i) => {
        const h = Math.max(BAR_CSS_PX, level * height)
        ctx.beginPath()
        ctx.roundRect(offset + i * (BAR_CSS_PX + GAP_CSS_PX), (height - h) / 2, BAR_CSS_PX, h, BAR_CSS_PX / 2)
        ctx.fill()
      })
      raf = requestAnimationFrame(draw)
    }

    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    raf = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [])

  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={label}
      className={cn("block h-10 w-full", active ? "text-accent" : "text-muted-foreground", className)}
    />
  )
}
