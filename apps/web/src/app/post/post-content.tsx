"use client"

import type { Bot, CallRecord, MeddpiccCoverage } from "@cue/shared"
import { Button, Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger, Tabs, TabsList, TabsPanel, TabsTab } from "@cue/ui"
import { ArrowLeft, ChevronDown, Ellipsis, SearchX } from "lucide-react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react"
import { MessageList } from "@/components/chat/message-list"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { EmptyState } from "@/components/empty-state"
import { displayTitle, modeLabel } from "@/lib/call-title"
import { formatDateTime, formatDuration } from "@/lib/format"
import { useServices } from "@/lib/services"
import { callNumbers } from "./call-numbers"
import { CrmPanel, DebriefStatus, EmailPanel, MeddpiccPanel, SummaryPanel } from "./debrief-panels"
import { downloadText, fileStem, toCsv, toMarkdown } from "./export"
import { LearningReportView } from "./learning-report"
import { Moments } from "./moments"
import { useCopy } from "./use-copy"
import { useDebrief } from "./use-debrief"

type Load = { status: "loading" } | { status: "missing" } | { status: "failed" } | { status: "ready"; record: CallRecord; bot: Bot | null; auto: boolean }

/** A call that just ended gets its report without a click. An older one waits for the user. */
const FRESH_MS = 10 * 60_000

const needsDebrief = (r: CallRecord) => (r.botRole === "coach" ? !r.learning : !r.summary)
const isFresh = (r: CallRecord) => needsDebrief(r) && r.segments.length > 0 && Date.now() - (r.endedAt ?? r.startedAt) < FRESH_MS

/** The debrief can add coverage but never turns an item the call already showed back into a gap. */
function mergeCoverage(live: MeddpiccCoverage, debrief: MeddpiccCoverage): MeddpiccCoverage {
  const merged = { ...debrief }
  for (const [key, item] of Object.entries(live)) if (item?.covered && !debrief[key]?.covered) merged[key] = item
  return merged
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title} className="flex min-w-0 flex-col gap-fluid-3">
    <h2 className="font-display text-lg font-semibold tracking-tight">{title}</h2>
    {children}
  </section>
)

const Page = ({ children }: { children: ReactNode }) => <div className="mx-auto w-full max-w-7xl px-fluid-6 py-fluid-8">{children}</div>

export function PostContent() {
  const id = useSearchParams().get("id")
  const router = useRouter()
  const { store, generateDebrief } = useServices()
  const [load, setLoad] = useState<Load>({ status: "loading" })
  const [saveFailed, setSaveFailed] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [copied, copy] = useCopy()

  useEffect(() => {
    if (!id) return setLoad({ status: "missing" })
    let live = true
    setLoad({ status: "loading" })
    store
      .getCall(id)
      .then(async (record): Promise<Load> => {
        if (!record) return { status: "missing" }
        const bot = record.botId ? await store.getBot(record.botId).catch(() => null) : null
        return { status: "ready", record, bot, auto: isFresh(record) }
      })
      .then(
        (next) => live && setLoad(next),
        () => live && setLoad({ status: "failed" }),
      )
    return () => {
      live = false
    }
  }, [id, store])

  const record = load.status === "ready" ? load.record : null

  // Shows the change at once, saves it, and puts the old record back if saving fails.
  const update = useCallback(
    async (next: CallRecord) => {
      const previous = record
      const show = (r: CallRecord) => setLoad((l) => (l.status === "ready" ? { ...l, record: r } : l))
      show(next)
      setSaveFailed(false)
      try {
        await store.saveCall(next)
      } catch {
        setSaveFailed(true)
        if (previous) show(previous)
      }
    },
    [record, store],
  )

  const generate = useMemo(
    () =>
      record
        ? async (signal: AbortSignal) => {
            const debrief = await generateDebrief(record, signal)
            signal.throwIfAborted()
            await update({ ...record, ...debrief, meddpicc: mergeCoverage(record.meddpicc, debrief.meddpicc) })
          }
        : undefined,
    [record, generateDebrief, update],
  )
  const debrief = useDebrief(generate, load.status === "ready" && load.auto)

  if (load.status === "loading") return <Page><p role="status" className="text-muted-foreground">Loading the call</p></Page>
  if (!record) {
    const failed = load.status === "failed"
    return (
      <Page>
        <EmptyState
          icon={SearchX}
          title={failed ? "This call could not be opened" : id ? "That call is not on this device" : "Pick a call to review"}
          description={failed ? "Reading from local storage failed. Reload the page, or open another call from History." : "Calls are stored only on the device they were made on. Open one from History."}
          action={<Button render={<Link href="/history" />}>Go to History</Button>}
        />
      </Page>
    )
  }

  const bot = load.status === "ready" ? load.bot : null
  const title = displayTitle(record, bot)
  const named = { ...record, title }
  const coach = record.botRole === "coach"
  const { summary, followUp, crm } = record
  const hasContent = coach ? !!record.learning : !!summary
  const busy = debrief.state.phase === "busy"
  const status = <DebriefStatus {...debrief} coach={coach} botName={bot?.name} hasContent={hasContent} silent={record.segments.length === 0} from={`/post?id=${encodeURIComponent(record.id)}`} />
  const toggleStep = (index: number) =>
    summary && update({ ...record, summary: { ...summary, nextSteps: summary.nextSteps.map((n, i) => (i === index ? { ...n, done: !n.done } : n)) } })
  const toggleField = (index: number) =>
    crm && update({ ...record, crm: { fields: crm.fields.map((f, i) => (i === index ? { ...f, accepted: !(f.accepted ?? true) } : f)) } })
  const practiceHref = `/live?mode=practice${record.botId ? `&bot=${encodeURIComponent(record.botId)}` : ""}`

  return (
    <Page>
      <div className="@container flex flex-col gap-fluid-8">
        <header className="flex items-start justify-between gap-fluid-4">
          <div className="flex min-w-0 flex-col items-start gap-fluid-3">
            <Button variant="ghost" size="sm" className="-ms-fluid-3" render={<Link href="/history" />}>
              <ArrowLeft />
              All calls
            </Button>
            <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight text-balance [overflow-wrap:anywhere]">{title}</h1>
            <p className="text-sm text-muted-foreground">
              {formatDateTime(record.startedAt)}
              {record.endedAt && <> &middot; {formatDuration(record.endedAt - record.startedAt)}</>} &middot; {modeLabel(record)}
            </p>
          </div>
          <Menu>
            <MenuTrigger render={<Button variant="outline" size="icon" aria-label="More actions" />}>
              <Ellipsis />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem disabled={busy || record.segments.length === 0} onClick={() => debrief.run()}>
                {coach ? "Regenerate report" : "Regenerate debrief"}
              </MenuItem>
              <MenuSeparator />
              <MenuItem onClick={() => setDeleting(true)}>Delete call</MenuItem>
            </MenuPopup>
          </Menu>
        </header>

        {saveFailed && (
          <p role="alert" className="rounded-xl border border-border bg-danger-soft p-fluid-4 text-sm">
            That change could not be saved, so it was undone. Your device may be out of storage.
          </p>
        )}

        <div className="grid items-start gap-x-fluid-10 gap-y-fluid-8 @4xl:grid-cols-[minmax(0,1fr)_20rem]">
          {coach ? (
            <Tabs defaultValue="learning" className="min-w-0 gap-fluid-6">
              <TabsList variant="underline" className="max-w-full justify-start overflow-x-auto">
                <TabsTab value="learning">Learning report</TabsTab>
                <TabsTab value="transcript">Transcript</TabsTab>
              </TabsList>
              <TabsPanel value="learning" className="flex flex-col gap-fluid-6">
                {status}
                {record.learning && <LearningReportView report={record.learning} botId={record.botId} />}
              </TabsPanel>
              <TabsPanel value="transcript">
                {record.segments.length === 0 ? <p className="text-muted-foreground">Nothing was said in this session.</p> : <div className="max-w-3xl"><MessageList segments={record.segments} otherName={bot?.name ?? "Coach"} bot enter={false} /></div>}
              </TabsPanel>
            </Tabs>
          ) : (
            <Tabs defaultValue="debrief" className="min-w-0 gap-fluid-6">
              <TabsList variant="underline" className="max-w-full justify-start overflow-x-auto">
                <TabsTab value="debrief">Debrief</TabsTab>
                <TabsTab value="moments">Moments</TabsTab>
              </TabsList>
              <TabsPanel value="debrief" className="flex flex-col gap-fluid-8">
                {status}
                {summary && <SummaryPanel summary={summary} onToggleStep={toggleStep} />}
                {summary && (
                  <Section title="MEDDPICC coverage">
                    <MeddpiccPanel coverage={record.meddpicc} />
                  </Section>
                )}
                {followUp && (
                  <Section title="Follow-up email">
                    <EmailPanel email={followUp} />
                  </Section>
                )}
                {crm && (
                  <Section title="CRM changes">
                    <CrmPanel fields={crm.fields} onToggle={toggleField} />
                  </Section>
                )}
              </TabsPanel>
              <TabsPanel value="moments">
                <Moments record={record} />
              </TabsPanel>
            </Tabs>
          )}

          <aside aria-label="Call details" className="flex min-w-0 flex-col gap-fluid-6 @4xl:sticky @4xl:top-fluid-6">
            <section aria-label="Key numbers" className="flex flex-col gap-fluid-3 rounded-xl border border-border bg-surface p-fluid-5">
              <h2 className="font-display text-lg font-semibold tracking-tight">Key numbers</h2>
              <dl className="flex flex-col">
                {callNumbers(record).map((n) => (
                  <div key={n.label} className="flex items-baseline justify-between gap-fluid-4 border-b border-border py-fluid-2 last:border-b-0">
                    <dt className="text-sm text-muted-foreground">{n.label}</dt>
                    <dd className="font-mono text-sm tabular-nums">{n.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
            <section aria-label="Quick actions" className="flex flex-col gap-fluid-2">
              {record.mode === "practice" ? <Button render={<Link href={practiceHref} />}>Practice again</Button> : <Button render={<Link href="/live?mode=live" />}>Start follow-up call</Button>}
              <Button variant="outline" onClick={() => copy(toMarkdown(named))}>
                {copied ? "Copied" : "Copy all"}
              </Button>
              <Menu>
                <MenuTrigger render={<Button variant="outline" />}>
                  Export
                  <ChevronDown />
                </MenuTrigger>
                <MenuPopup align="end">
                  <MenuItem onClick={() => downloadText(`${fileStem(named)}.json`, JSON.stringify(named, null, 2), "application/json")}>JSON</MenuItem>
                  <MenuItem onClick={() => downloadText(`${fileStem(named)}.csv`, toCsv(named), "text/csv")}>CSV</MenuItem>
                  <MenuItem onClick={() => downloadText(`${fileStem(named)}.md`, toMarkdown(named), "text/markdown")}>Markdown</MenuItem>
                </MenuPopup>
              </Menu>
            </section>
          </aside>
        </div>
      </div>

      <ConfirmDialog
        open={deleting}
        title={`Delete "${title}"?`}
        description="The call and its transcript are removed from this device. This cannot be undone."
        confirmLabel="Delete"
        onConfirm={async () => {
          await store.deleteCall(record.id)
          router.push("/history")
        }}
        onClose={() => setDeleting(false)}
      />
    </Page>
  )
}
