"use client"

import { PHONON_VOICES, type TtsEngine } from "@cue/core"
import { Button, Select, SelectItem, SelectPopup, SelectTrigger, SelectValue, toastManager } from "@cue/ui"
import { Play, Square } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useModels } from "@/lib/models"
import { useServices } from "@/lib/services"

const ITEMS = PHONON_VOICES.map((v) => ({ value: v.name, label: `${v.name}, ${v.accent} ${v.gender}` }))

/** Plays chunks as they arrive, back to back on one clock, and resolves once the last one has been heard. */
async function play(tts: TtsEngine, text: string, voice: string, signal: AbortSignal) {
  const ctx = new AudioContext({ sampleRate: tts.sampleRate })
  signal.addEventListener("abort", () => void ctx.close(), { once: true })
  try {
    let end = ctx.currentTime + 0.05
    for await (const chunk of tts.speak(text, { voice, signal })) {
      if (signal.aborted) return
      const buffer = ctx.createBuffer(1, chunk.length, tts.sampleRate)
      buffer.copyToChannel(Float32Array.from(chunk), 0)
      const node = ctx.createBufferSource()
      node.buffer = buffer
      node.connect(ctx.destination)
      node.start(end)
      end += buffer.duration
    }
    await new Promise((r) => setTimeout(r, Math.max(0, (end - ctx.currentTime) * 1000)))
  } finally {
    if (ctx.state !== "closed") void ctx.close()
  }
}

/** A voice from the catalog, with a preview that speaks `sample` in it. */
export function VoicePicker({ value, onChange, sample, label }: { value: string; onChange: (voice: string) => void; sample: string; label: string }) {
  const services = useServices()
  const { installed } = useModels()
  const [phase, setPhase] = useState<"idle" | "loading" | "playing">("idle")
  const run = useRef<AbortController | undefined>(undefined)
  const note = PHONON_VOICES.find((v) => v.name === value)?.note

  useEffect(() => () => run.current?.abort(), [])

  async function preview() {
    const ctl = new AbortController()
    run.current = ctl
    setPhase("loading")
    try {
      await services.loadTts(() => {})
      const tts = await services.tts()
      if (ctl.signal.aborted) return
      setPhase("playing")
      await play(tts, sample, value, ctl.signal)
    } catch (e) {
      if (!ctl.signal.aborted) toastManager.add({ title: "Could not play the preview", description: e instanceof Error ? e.message : undefined, type: "error" })
    } finally {
      if (run.current === ctl) setPhase("idle")
    }
  }

  return (
    <div className="flex flex-col gap-fluid-2">
      <div className="flex flex-wrap items-center gap-fluid-2">
        <Select value={value} items={ITEMS} onValueChange={(v) => typeof v === "string" && onChange(v)}>
          <SelectTrigger aria-label={label} className="w-[min(100%,16rem)]">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            {ITEMS.map((i) => (
              <SelectItem key={i.value} value={i.value}>
                {i.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <Button type="button" variant="outline" disabled={!installed.tts} loading={phase === "loading"} onClick={phase === "idle" ? preview : () => run.current?.abort()}>
          {phase === "playing" ? <Square aria-hidden /> : <Play aria-hidden />}
          {phase === "playing" ? "Stop" : "Preview"}
        </Button>
      </div>
      {!installed.tts && <p className="text-sm text-muted-foreground">Install voice models in Settings to preview voices.</p>}
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
    </div>
  )
}
