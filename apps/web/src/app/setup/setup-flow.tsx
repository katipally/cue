"use client"

import { Button } from "@cue/ui"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useEffect, useRef } from "react"
import { AiConnectionForm } from "@/components/ai-connection-form"
import { ModelsCard } from "@/components/models-card"
import { StepProgress } from "@/components/step-progress"
import { useCapabilities } from "@/lib/services"
import { AudioCheck } from "./audio-check"

const STEPS = [
  { title: "Set up speech", lede: "Runs on your device. One download, then it works offline." },
  { title: "Connect your AI", lede: "Your key calls the provider straight from this browser." },
  { title: "Check your audio", lede: "Cue hears your mic and the tab you share." },
] as const

const stepHref = (n: number) => `/setup?step=${n}`

function DeviceNote() {
  const capabilities = useCapabilities()
  return (
    <p className="flex items-start gap-fluid-2 text-sm text-muted-foreground text-pretty">
      <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${capabilities.webgpu ? "bg-success" : "bg-warning"}`} />
      {capabilities.webgpu ? "WebGPU available. Speech runs fast on this device." : "No WebGPU here. Speech runs on the CPU, so it will be slower."}
    </p>
  )
}

export function SetupFlow() {
  const raw = Number(useSearchParams().get("step"))
  const step = Number.isInteger(raw) ? Math.min(STEPS.length, Math.max(1, raw)) : 1
  const { title, lede } = STEPS[step - 1]!
  const last = step === STEPS.length

  const heading = useRef<HTMLHeadingElement>(null)
  const first = useRef(true)
  // biome-ignore lint/correctness/useExhaustiveDependencies: focus moves to the new heading whenever the step changes
  useEffect(() => {
    if (first.current) first.current = false
    else heading.current?.focus()
  }, [step])

  return (
    <div className="@container mx-auto flex w-full max-w-2xl flex-col gap-fluid-8 px-fluid-6 py-fluid-8">
      <div className="flex flex-col gap-fluid-3">
        <Link href="/live?mode=practice&bot=cue-coach" className="inline-flex min-h-11 items-center self-end rounded-md text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          Skip setup, start practicing
        </Link>
        <StepProgress step={step} total={STEPS.length} />
      </div>

      <section key={step} aria-labelledby="step-title" className="flex animate-[ds-reveal_var(--dur-slow)_var(--ease-out)_both] flex-col gap-fluid-8">
        <div className="flex flex-col gap-fluid-2">
          <h1 id="step-title" ref={heading} tabIndex={-1} className="font-display text-2xl font-semibold leading-snug tracking-tight text-balance outline-none">
            {title}
          </h1>
          <p className="text-muted-foreground text-pretty">{lede}</p>
        </div>
        {step === 1 && (
          <div className="flex flex-col gap-fluid-4">
            <ModelsCard />
            <DeviceNote />
          </div>
        )}
        {step === 2 && <AiConnectionForm />}
        {step === 3 && <AudioCheck />}
      </section>

      <div className="flex flex-col-reverse gap-fluid-3 border-t border-border pt-fluid-6 @md:flex-row @md:items-center">
        {step > 1 && (
          <Button variant="ghost" size="lg" render={<Link href={stepHref(step - 1)} />} className="@md:mr-auto">
            Back
          </Button>
        )}
        <div className="flex flex-col-reverse gap-fluid-2 @md:ml-auto @md:flex-row">
          {last ? (
            <>
              <Button variant="ghost" size="lg" render={<Link href="/live?mode=practice" />}>
                Try a practice call
              </Button>
              <Button size="lg" render={<Link href="/live?mode=live" />}>
                Start live call
              </Button>
            </>
          ) : (
            <Button size="lg" render={<Link href={stepHref(step + 1)} />}>
              Continue
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
