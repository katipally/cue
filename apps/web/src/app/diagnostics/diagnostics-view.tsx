"use client"

import { createSttEngine, detectCapabilities, MicSource, PhononEngine, whisperModel, type SttEngine, type SttFinal } from "@cue/core"
import { Button, Progress } from "@cue/ui"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { mb, useModels } from "@/lib/models"
import { useServices } from "@/lib/services"

const MIC_TEST_MS = 5000

type Step = { phase: "idle" } | { phase: "running"; fraction: number } | { phase: "ok"; detail: string } | { phase: "error"; message: string }

function useStep() {
  const [step, setStep] = useState<Step>({ phase: "idle" })
  const run = async (task: (onProgress: (fraction: number) => void) => Promise<string>) => {
    setStep({ phase: "running", fraction: 0 })
    try {
      setStep({ phase: "ok", detail: await task((fraction) => setStep({ phase: "running", fraction })) })
    } catch (e) {
      setStep({ phase: "error", message: e instanceof Error ? `${e.name}: ${e.message}` : String(e) })
    }
  }
  return [step, run] as const
}

function Section({ title, step, children }: { title: string; step: Step; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-fluid-2 rounded-lg border p-fluid-4" aria-label={title} data-phase={step.phase}>
      <h2 className="font-display text-lg font-medium">{title}</h2>
      <div className="flex flex-wrap items-center gap-fluid-3">{children}</div>
      {step.phase === "running" && <Progress value={Math.round(step.fraction * 100)} aria-label={`${title} progress`} />}
      {step.phase === "ok" && <p className="font-mono text-sm break-words whitespace-pre-wrap" data-testid="result">{step.detail}</p>}
      {step.phase === "error" && (
        <p role="alert" className="font-mono text-sm break-words whitespace-pre-wrap text-danger-foreground">
          {step.message}
        </p>
      )}
    </section>
  )
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`

export function DiagnosticsView() {
  const { store } = useServices()
  const { items } = useModels()
  const [caps, setCaps] = useState<string>("detecting")
  const stt = useRef<SttEngine | null>(null)
  const [sttStep, runStt] = useStep()
  const [ttsStep, runTts] = useStep()
  const [micStep, runMic] = useStep()

  useEffect(() => {
    detectCapabilities().then((c) => setCaps(JSON.stringify(c, null, 2)), (e) => setCaps(String(e)))
  }, [])

  const loadStt = () =>
    runStt(async (onProgress) => {
      const t0 = performance.now()
      stt.current?.dispose()
      const engine = createSttEngine()
      await engine.load(onProgress)
      stt.current = engine
      return `engine: whisper\nmodel: ${whisperModel(engine.device!).id}\ndevice: ${engine.device === "wasm" ? "wasm (cpu)" : engine.device}\nloaded in ${seconds(performance.now() - t0)}`
    })

  const loadTts = () =>
    runTts(async (onProgress) => {
      const t0 = performance.now()
      const tts = new PhononEngine()
      try {
        await tts.load(onProgress)
        const loadMs = performance.now() - t0
        const t1 = performance.now()
        let chunks = 0
        let samples = 0
        let firstChunkMs = 0
        for await (const chunk of tts.speak("Hello there")) {
          firstChunkMs ||= performance.now() - t1
          chunks++
          samples += chunk.length
        }
        if (!samples) throw new Error("Phonon produced no audio")
        const { model, device, reason } = tts.info!
        return `engine: phonon\nmodel: ${model} (q8)\ndevice: ${device === "cpu" ? "wasm (cpu)" : device} (${reason})\nloaded in ${seconds(loadMs)}\n${chunks} chunks, ${(samples / tts.sampleRate).toFixed(2)} s of audio, first chunk after ${Math.round(firstChunkMs)} ms`
      } finally {
        tts.dispose()
      }
    })

  const testMic = () =>
    runMic(async () => {
      const engine = stt.current
      if (!engine) throw new Error("Load speech recognition first")
      const lines: string[] = []
      const { micDeviceId, micLabel } = await store.getSettings()
      const mic = new MicSource({ deviceId: micDeviceId, label: micLabel })
      const stream = engine.createStream(mic.speaker)
      stream.onPartial((text) => lines.push(`partial: ${text}`))
      stream.onFinal((f: SttFinal) => lines.push(`final: ${f.text} (sttMs ${Math.round(f.sttMs)}, vadMs ${Math.round(f.vadMs)})`))
      mic.onFrame((frame, t) => stream.push(frame, t))
      await mic.start()
      const micName = mic.info().label
      await new Promise((r) => setTimeout(r, MIC_TEST_MS))
      mic.stop()
      stream.close()
      // close() asks the engine to complete any open line; give it a moment to arrive.
      await new Promise((r) => setTimeout(r, 1000))
      const body = lines.length ? lines.join("\n") : "no speech detected, no errors"
      return `mic: ${micName}\n${body}`
    })

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-fluid-4 px-fluid-6 pb-fluid-10">
      <section className="flex flex-col gap-fluid-2 rounded-lg border p-fluid-4" aria-label="Capabilities">
        <h2 className="font-display text-lg font-medium">Capabilities</h2>
        <pre className="font-mono text-sm break-words whitespace-pre-wrap" data-testid="capabilities">
          {caps}
        </pre>
      </section>
      <section className="flex flex-col gap-fluid-2 rounded-lg border p-fluid-4" aria-label="Models on this device">
        <h2 className="font-display text-lg font-medium">Models on this device</h2>
        <ul className="font-mono text-sm" data-testid="model-cache">
          {items.map((i) => (
            <li key={i.label} className="flex justify-between gap-fluid-3">
              <span>{i.label}</span>
              <span className="tabular-nums">
                {mb(i.loadedBytes)} of {mb(i.bytes)}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <Section title="Speech recognition" step={sttStep}>
        <Button onClick={loadStt} disabled={sttStep.phase === "running"}>
          Load speech recognition
        </Button>
      </Section>
      <Section title="Voice" step={ttsStep}>
        <Button onClick={loadTts} disabled={ttsStep.phase === "running"}>
          Load voice
        </Button>
      </Section>
      <Section title="Microphone test" step={micStep}>
        <Button variant="outline" onClick={testMic} disabled={micStep.phase === "running" || sttStep.phase !== "ok"}>
          Transcribe 5 s from mic
        </Button>
      </Section>
    </div>
  )
}
