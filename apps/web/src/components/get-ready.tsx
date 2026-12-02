"use client"

import { Button } from "@cue/ui"
import Link from "next/link"
import { useState } from "react"
import { connectHref, REQUIREMENT, type RequirementId, type RequirementStatus, useRequirements } from "@/lib/requirements"
import { ModelsCard } from "./models-card"
import { RequirementLabel, RequirementState } from "./requirement"

function Requirement({ id, status, action, children }: { id: RequirementId; status: RequirementStatus; action?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <li className="flex min-w-0 flex-col gap-fluid-3 rounded-xl border border-border bg-surface p-fluid-4">
      <div className="flex flex-wrap items-center justify-between gap-x-fluid-3 gap-y-1">
        <h3 className="font-medium">
          <RequirementLabel id={id} />
        </h3>
        <span className="flex items-center gap-fluid-2">
          <RequirementState status={status} />
          {action}
        </span>
      </div>
      {children}
    </li>
  )
}

/** The two things a call needs. Shown on home until both are done. */
export function GetReady() {
  const { status, ready } = useRequirements()
  const [changing, setChanging] = useState(false)
  const { models, ai } = status
  if (ready || models.state === "checking" || ai.state === "checking") return null

  return (
    <section aria-labelledby="ready-title" className="flex flex-col gap-fluid-3">
      <div className="flex flex-col gap-0.5">
        <h2 id="ready-title" className="font-display text-lg font-semibold leading-snug">
          Get ready
        </h2>
        <p className="text-sm text-muted-foreground text-pretty">Two things before your first call. Do them in any order.</p>
      </div>
      <ul className="grid list-none grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] items-start gap-fluid-3 p-0">
        <Requirement
          id="models"
          status={models}
          action={
            models.state === "done" && (
              <Button variant="ghost" size="sm" aria-expanded={changing} onClick={() => setChanging(!changing)}>
                Change
              </Button>
            )
          }
        >
          {(models.state !== "done" || changing) && (
            <>
              <p className="text-sm text-muted-foreground text-pretty">Runs on this device. One download, then it works offline. It keeps going if you leave this page.</p>
              <ModelsCard />
            </>
          )}
        </Requirement>
        <Requirement
          id="ai"
          status={ai}
          action={
            ai.state === "done" && (
              <Button variant="ghost" size="sm" render={<Link href={connectHref()} />}>
                Change
              </Button>
            )
          }
        >
          {ai.state !== "done" && (
            <>
              <p className="text-sm text-muted-foreground text-pretty">Your key stays encrypted on this device and calls the provider straight from this browser.</p>
              <Button variant="outline" className="self-start" render={<Link href={connectHref()} />}>
                <REQUIREMENT.ai.icon />
                Connect in Settings
              </Button>
            </>
          )}
        </Requirement>
      </ul>
    </section>
  )
}
