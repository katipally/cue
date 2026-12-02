"use client"

import { type CallRecord, type CrmFieldChange, MEDDPICC_ITEMS, type MeddpiccCoverage } from "@cue/shared"
import { Button, cn, Spinner, Switch } from "@cue/ui"
import { Sparkles } from "lucide-react"
import Link from "next/link"
import { EmptyState } from "@/components/empty-state"
import { connectHref } from "@/lib/requirements"
import { useCopy } from "./use-copy"
import type { DebriefErrorKind, DebriefState } from "./use-debrief"

/** Keys that stay unique when the same text appears twice. */
function keysOf(texts: string[]) {
  const seen = new Map<string, number>()
  return texts.map((text) => {
    const n = seen.get(text) ?? 0
    seen.set(text, n + 1)
    return `${text}#${n}`
  })
}

type Summary = NonNullable<CallRecord["summary"]>

const ERROR_COPY: Record<DebriefErrorKind, string> = {
  "no-key": "There is no model key saved yet. Add one in Settings, then try again.",
  "bad-key": "The model key was not accepted. Check it in Settings, then try again.",
  "rate-limit": "The model is rate limiting requests right now. Wait a moment, then try again.",
  network: "The model could not be reached. Check your connection, then try again.",
  failed: "Something went wrong while writing this up. Try again.",
}

const Bar = ({ className }: { className: string }) => <div className={cn("animate-pulse rounded-md bg-muted", className)} />

/** The report's sections as placeholders while it is written. */
function ReportSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-fluid-6">
      <Bar className="h-28 rounded-xl" />
      <div className="flex flex-col gap-fluid-3">
        <Bar className="h-5 w-24" />
        {[0, 1, 2].map((i) => (
          <Bar key={i} className="h-12" />
        ))}
      </div>
      <Bar className="h-24 rounded-xl" />
      <Bar className="h-32 rounded-xl" />
    </div>
  )
}

interface DebriefStatusProps {
  state: DebriefState
  run: () => void
  coach: boolean
  botName?: string
  /** A report is already on screen, so this is a regeneration. */
  hasContent: boolean
  /** Nothing was said, so there is nothing to write up. */
  silent: boolean
  /** Where Settings sends the user back to. */
  from: string
}

/** Progress, errors with a way forward, and the manual start, for the report or debrief. */
export function DebriefStatus({ state, run, coach, botName, hasContent, silent, from }: DebriefStatusProps) {
  const noun = coach ? "report" : "debrief"
  if (state.phase === "busy") {
    const text = coach ? `${botName ?? "Your coach"} is writing your report…` : "Writing your debrief…"
    return hasContent ? (
      <p role="status" className="flex items-center gap-fluid-2 text-sm text-muted-foreground">
        <Spinner aria-hidden className="size-4" />
        {text}
      </p>
    ) : (
      <div role="status" aria-label={text} className="flex flex-col gap-fluid-5">
        <p className="flex items-center gap-fluid-2 font-medium">
          <Spinner aria-hidden className="size-4 text-muted-foreground" />
          {text}
        </p>
        <ReportSkeleton />
      </div>
    )
  }
  if (state.phase === "error") {
    return (
      <div role="alert" className="flex flex-col items-start gap-fluid-4 rounded-xl border border-border bg-danger-soft p-fluid-5">
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-lg font-semibold tracking-tight">{`The ${noun} could not be written`}</h2>
          <p className="text-sm text-pretty">{ERROR_COPY[state.kind]}</p>
        </div>
        <div className="flex flex-wrap gap-fluid-2">
          <Button onClick={run}>Try again</Button>
          {(state.kind === "no-key" || state.kind === "bad-key") && (
            <Button variant="outline" render={<Link href={connectHref(from)} />}>
              Open settings
            </Button>
          )}
        </div>
      </div>
    )
  }
  if (hasContent) return null
  return (
    <EmptyState
      className="max-w-none"
      icon={Sparkles}
      title={silent ? "Nothing was said in this call" : coach ? "No learning report for this session yet" : "No debrief for this call yet"}
      description={
        silent
          ? "There is no transcript to write a report from."
          : coach
            ? "Generate scores, your best moment and what to work on next from the transcript. It uses the model you set up in Settings."
            : "Generate a summary, a follow-up email and CRM changes from the transcript. It uses the model you set up in Settings."
      }
      action={silent ? undefined : <Button onClick={run}>{coach ? "Generate report" : "Generate debrief"}</Button>}
    />
  )
}

export function MeddpiccPanel({ coverage }: { coverage: MeddpiccCoverage }) {
  return (
    <ul>
      {MEDDPICC_ITEMS.map(({ key, label }) => {
        const item = coverage[key]
        return (
          <li key={key} className="flex flex-wrap items-baseline justify-between gap-x-fluid-4 gap-y-1 border-b border-border py-fluid-3">
            <span className="min-w-0 flex-[1_1_14rem]">
              <span className="font-medium">{label}</span>
              <span className="block text-sm text-muted-foreground text-pretty [overflow-wrap:anywhere]">{item?.covered ? (item.evidence ?? "Covered") : "Not covered yet"}</span>
            </span>
            <span className={cn("shrink-0 rounded-full px-fluid-3 py-0.5 text-sm", item?.covered ? "bg-accent-soft" : "border border-border text-muted-foreground")}>{item?.covered ? "Covered" : "Gap"}</span>
          </li>
        )
      })}
    </ul>
  )
}

export function SummaryPanel({ summary, onToggleStep }: { summary: Summary; onToggleStep: (index: number) => void }) {
  const done = summary.nextSteps.filter((n) => n.done).length
  const pointKeys = keysOf(summary.keyPoints)
  const stepKeys = keysOf(summary.nextSteps.map((n) => `${n.owner}:${n.text}`))
  return (
    <div className="grid gap-x-fluid-8 gap-y-fluid-8 [grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr))]">
      <section className="flex min-w-0 flex-col gap-fluid-4">
        <h2 className="font-display text-lg font-semibold tracking-tight">What happened</h2>
        <p className="leading-relaxed text-pretty [overflow-wrap:anywhere]">{summary.overview}</p>
        <ul className="flex flex-col gap-fluid-3">
          {summary.keyPoints.map((point, i) => (
            <li key={pointKeys[i]} className="relative ps-fluid-5 leading-relaxed text-pretty [overflow-wrap:anywhere] before:absolute before:start-0 before:top-[0.7em] before:size-1.5 before:rounded-full before:bg-faint">
              {point}
            </li>
          ))}
        </ul>
      </section>
      <section className="flex min-w-0 flex-col gap-fluid-4">
        <div className="flex items-baseline justify-between gap-fluid-3">
          <h2 className="font-display text-lg font-semibold tracking-tight">Next steps</h2>
          {summary.nextSteps.length > 0 && (
            <p className="text-sm text-muted-foreground">
              <span className="font-mono tabular-nums">{done}</span> of <span className="font-mono tabular-nums">{summary.nextSteps.length}</span> done
            </p>
          )}
        </div>
        {summary.nextSteps.length === 0 ? (
          <p className="text-muted-foreground">No next steps were agreed on this call.</p>
        ) : (
          <ul>
            {summary.nextSteps.map((step, i) => (
              <li key={stepKeys[i]} className="border-b border-border">
                <label className={cn("flex min-h-11 cursor-pointer items-center gap-fluid-3 py-1", step.done && "text-muted-foreground")}>
                  <input type="checkbox" checked={!!step.done} onChange={() => onToggleStep(i)} className="size-4.5 shrink-0 cursor-pointer accent-accent" />
                  <span className={cn("min-w-0 flex-1 text-pretty [overflow-wrap:anywhere]", step.done && "line-through decoration-border-strong")}>{step.text}</span>
                  <span className="shrink-0 text-sm text-muted-foreground">{step.owner === "rep" ? "You" : "Prospect"}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

export function EmailPanel({ email }: { email: NonNullable<CallRecord["followUp"]> }) {
  const [copied, copy] = useCopy()
  return (
    <div className="flex max-w-3xl flex-col gap-fluid-5">
      <article className="flex flex-col gap-fluid-4 rounded-xl border border-border bg-surface p-fluid-5">
        <h2 className="font-display text-lg font-semibold leading-snug tracking-tight text-pretty [overflow-wrap:anywhere]">{email.subject}</h2>
        <p className="border-t border-border pt-fluid-4 leading-relaxed whitespace-pre-line text-pretty [overflow-wrap:anywhere]">{email.body}</p>
      </article>
      <div>
        <Button variant="outline" onClick={() => copy(`Subject: ${email.subject}\n\n${email.body}`)}>
          {copied ? "Copied" : "Copy email"}
        </Button>
      </div>
    </div>
  )
}

const isAccepted = (f: CrmFieldChange) => f.accepted ?? true

export function CrmPanel({ fields, onToggle }: { fields: CrmFieldChange[]; onToggle: (index: number) => void }) {
  const [copied, copy] = useCopy()
  const selected = fields.filter(isAccepted)
  const fieldKeys = keysOf(fields.map((f) => f.field))
  if (!fields.length) return <p className="text-muted-foreground">No CRM changes were suggested for this call.</p>
  return (
    <div className="flex flex-col gap-fluid-5">
      <ul className="flex flex-col gap-fluid-3">
        {fields.map((f, i) => (
          <li key={fieldKeys[i]} className="@container">
            <div className="grid items-center gap-x-fluid-5 gap-y-fluid-2 rounded-xl border border-border bg-surface px-fluid-5 py-fluid-3 [grid-template-columns:minmax(0,1fr)_auto] @2xl:[grid-template-columns:minmax(7rem,0.8fr)_minmax(8rem,1.2fr)_minmax(9rem,1.6fr)_auto]">
              <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{f.field}</span>
              <span className="col-span-2 flex min-w-0 flex-col gap-0.5 text-muted-foreground [overflow-wrap:anywhere] @2xl:order-2 @2xl:col-span-1">
                <span className="text-xs @2xl:hidden">Current</span>
                {f.before || "Empty"}
              </span>
              <span className={cn("col-span-2 flex min-w-0 flex-col gap-0.5 transition-opacity duration-base [overflow-wrap:anywhere] @2xl:order-3 @2xl:col-span-1", !isAccepted(f) && "line-through opacity-50")}>
                <span className="text-xs text-muted-foreground @2xl:hidden">Proposed</span>
                {f.after}
              </span>
              <Switch checked={isAccepted(f)} onCheckedChange={() => onToggle(i)} aria-label={`Accept ${f.field}`} className="col-start-2 row-start-1 @2xl:order-4 @2xl:col-start-auto @2xl:row-start-auto" />
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-fluid-4">
        <p className="text-sm text-muted-foreground">
          <span className="font-mono tabular-nums">{selected.length}</span> of <span className="font-mono tabular-nums">{fields.length}</span> changes selected. CRM sync comes later.
        </p>
        <Button variant="outline" disabled={!selected.length} onClick={() => copy(selected.map((f) => `${f.field}: ${f.after}`).join("\n"))}>
          {copied ? "Copied" : "Copy selected changes"}
        </Button>
      </div>
    </div>
  )
}
