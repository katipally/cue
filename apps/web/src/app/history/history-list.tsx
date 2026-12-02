"use client"

import { averageScore } from "../post/learning-report"
import type { Bot, CallRecord } from "@cue/shared"
import { Button, cn, Dialog, DialogFooter, DialogHeader, DialogPopup, DialogTitle, Input, Menu, MenuItem, MenuPopup, MenuTrigger, Select, SelectItem, SelectPopup, SelectTrigger, SelectValue, toastManager } from "@cue/ui"
import { ChevronRight, Ellipsis, History } from "lucide-react"
import Link from "next/link"
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { EmptyState } from "@/components/empty-state"
import { displayTitle, modeLabel } from "@/lib/call-title"
import { formatBytes, formatDate, formatDuration } from "@/lib/format"
import { filterCalls, type ModeFilter, type SortKey, sortCalls, usedCueCount } from "@/lib/history"
import { useServices } from "@/lib/services"
import { useStorageEstimate } from "@/lib/use-storage-estimate"

const FILTERS: readonly { value: ModeFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "live", label: "Live" },
  { value: "practice", label: "Practice" },
]
const SORTS: readonly { value: SortKey; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "longest", label: "Longest first" },
]
const UNDO_MS = 6000
const MAX_TITLE = 120

/** Rows below this many render in full. Above it only the rows near the viewport are in the DOM. */
const WINDOW_THRESHOLD = 50
const OVERSCAN = 8
const FIRST_PAINT = 24

/**
 * Window-scroll virtualization for rows of equal height (every cell truncates to one line).
 * The row pitch is measured from the first rendered row, so it follows container-query layout changes.
 */
function useWindowRange(count: number) {
  const ref = useRef<HTMLUListElement>(null)
  const enabled = count > WINDOW_THRESHOLD
  const [win, setWin] = useState({ start: 0, end: FIRST_PAINT, pitch: 0 })

  useEffect(() => {
    const list = ref.current
    if (!enabled || !list) return
    let frame = 0
    const measure = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const pitch = (list.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0
        if (pitch <= 0) return
        const viewTop = window.scrollY - (list.getBoundingClientRect().top + window.scrollY)
        const start = Math.min(count, Math.max(0, Math.floor(viewTop / pitch) - OVERSCAN))
        const end = Math.min(count, Math.ceil((viewTop + window.innerHeight) / pitch) + OVERSCAN)
        setWin((w) => (w.start === start && w.end === end && w.pitch === pitch ? w : { start, end, pitch }))
      })
    }
    measure()
    window.addEventListener("scroll", measure, { passive: true })
    const ro = new ResizeObserver(measure)
    ro.observe(list)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", measure)
      ro.disconnect()
    }
  }, [enabled, count])

  return { ref, enabled, ...win }
}

function exportCalls(calls: CallRecord[]) {
  const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), calls }, null, 2)], { type: "application/json" })
  const a = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(blob),
    download: `cue-calls-${new Date().toISOString().slice(0, 10)}.json`,
  })
  a.click()
  URL.revokeObjectURL(a.href)
}

const BODY =
  "group grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-fluid-4 gap-y-fluid-2 p-fluid-4 @3xl:grid-cols-[minmax(0,3fr)_7.5rem_5rem_6rem_9rem_1rem] @3xl:gap-fluid-5 @3xl:px-fluid-3"

function RowBody({ call, bot, chevron }: { call: CallRecord; bot?: Bot; chevron: boolean }) {
  const used = usedCueCount(call)
  const average = call.learning ? averageScore(call.learning.drills) : null
  return (
    <>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate font-medium">{call.title}</span>
        <span className="truncate text-sm text-muted-foreground">{bot?.name ?? call.account ?? (call.mode === "live" ? "No account" : "No bot")}</span>
      </span>
      <span className="col-span-full row-start-2 flex min-w-0 items-center gap-x-fluid-4 overflow-hidden whitespace-nowrap text-sm text-muted-foreground @3xl:contents">
        <span className="@3xl:text-foreground">{modeLabel(call)}</span>
        <span>{formatDate(call.startedAt)}</span>
        <span className="tabular-nums">{call.endedAt ? formatDuration(call.endedAt - call.startedAt) : "Open"}</span>
      </span>
      <span className="col-start-2 row-start-1 whitespace-nowrap text-sm text-muted-foreground @3xl:col-auto @3xl:row-auto">
        {call.botRole === "coach" ? (
          average === null ? (
            "No report yet"
          ) : (
            <>
              Avg <span className="font-mono tabular-nums">{average.toFixed(1)}</span> of 5
            </>
          )
        ) : call.cues.length ? (
          <>
            <span className="font-mono tabular-nums">
              {used}/{call.cues.length}
            </span>{" "}
            cues used
          </>
        ) : (
          "No cues"
        )}
      </span>
      {chevron && <ChevronRight aria-hidden className="hidden size-4 text-faint transition-transform duration-base group-hover:translate-x-1 group-hover:text-foreground @3xl:block" />}
    </>
  )
}

interface RowProps {
  call: CallRecord
  bot?: Bot
  index: number
  total: number
  selecting: boolean
  selected: boolean
  onToggle: () => void
  onRename: () => void
  onDelete: () => void
}

function Row({ call, bot, index, total, selecting, selected, onToggle, onRename, onDelete }: RowProps) {
  return (
    <li aria-posinset={index + 1} aria-setsize={total} className="pb-fluid-3 @3xl:border-b @3xl:border-border @3xl:pb-0">
      <div className={cn("flex items-center rounded-xl border border-border bg-surface pe-fluid-2 transition-colors duration-fast hover:bg-muted @3xl:rounded-md @3xl:border-0 @3xl:bg-transparent", selected && "border-foreground")}>
        {selecting ? (
          <label className="flex min-w-0 flex-1 cursor-pointer items-center ps-fluid-4">
            <input type="checkbox" aria-label={`Select ${call.title}`} checked={selected} onChange={onToggle} className="size-4.5 shrink-0 cursor-pointer accent-accent" />
            <span className={BODY}>
              <RowBody call={call} bot={bot} chevron={false} />
            </span>
          </label>
        ) : (
          <>
            <Link href={`/post?id=${encodeURIComponent(call.id)}`} className={cn(BODY, "rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring")}>
              <RowBody call={call} bot={bot} chevron />
            </Link>
            <Menu>
              <MenuTrigger render={<Button variant="ghost" size="icon" aria-label={`Actions for ${call.title}`} />}>
                <Ellipsis />
              </MenuTrigger>
              <MenuPopup align="end">
                <MenuItem onClick={onRename}>Rename</MenuItem>
                <MenuItem onClick={onDelete}>Delete</MenuItem>
              </MenuPopup>
            </Menu>
          </>
        )}
      </div>
    </li>
  )
}

function RenameDialog({ call, onSave, onClose }: { call: CallRecord | null; onSave: (call: CallRecord, title: string) => Promise<void>; onClose: () => void }) {
  const [title, setTitle] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => setTitle(call?.title ?? ""), [call])
  const next = title.trim()
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!call) return
    setBusy(true)
    try {
      await onSave(call, next)
      onClose()
    } catch {
      toastManager.add({ title: "Could not rename", description: "Your device may be out of storage.", type: "error" })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={call !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogPopup showCloseButton={false}>
        <form onSubmit={submit} className="flex flex-col">
          <DialogHeader>
            <DialogTitle>Rename call</DialogTitle>
            <Input aria-label="Call title" value={title} maxLength={MAX_TITLE} autoFocus onChange={(e) => setTitle(e.target.value)} />
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={!next || next === call?.title}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  )
}

function Pick<T extends string>({ label, value, items, onChange }: { label: string; value: T; items: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <Select value={value} items={items as { value: T; label: string }[]} onValueChange={(v) => v && onChange(v as T)}>
      <SelectTrigger aria-label={label} className="w-auto min-w-36">
        <SelectValue />
      </SelectTrigger>
      <SelectPopup>
        {items.map((i) => (
          <SelectItem key={i.value} value={i.value}>
            {i.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  )
}

type Dialogs = { kind: "one"; call: CallRecord } | { kind: "rename"; call: CallRecord } | { kind: "selected" } | { kind: "all" } | null

export function HistoryList() {
  const { store } = useServices()
  const [calls, setCalls] = useState<CallRecord[] | null>(null)
  const [bots, setBots] = useState<Bot[]>([])
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState("")
  const [mode, setMode] = useState<ModeFilter>("all")
  const [botId, setBotId] = useState("all")
  const [sort, setSort] = useState<SortKey>("newest")
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [dialog, setDialog] = useState<Dialogs>(null)
  const usage = useStorageEstimate(calls?.length)

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` re-runs the read when the user taps Try again.
  useEffect(() => {
    let live = true
    setFailed(false)
    Promise.all([store.listCalls(), store.listBots().catch((): Bot[] => [])]).then(
      ([all, allBots]) => {
        if (!live) return
        const byId = new Map(allBots.map((b) => [b.id, b]))
        setBots(allBots)
        setCalls(all.map((c) => ({ ...c, title: displayTitle(c, c.botId ? byId.get(c.botId) : undefined) })))
      },
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [store, attempt])

  const botById = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots])
  const botItems = useMemo(() => {
    const used = new Set(calls?.flatMap((c) => (c.botId ? [c.botId] : [])))
    return [{ value: "all", label: "All bots" }, ...bots.filter((b) => used.has(b.id)).map((b) => ({ value: b.id, label: b.name }))]
  }, [calls, bots])

  const deferredQuery = useDeferredValue(query)
  const rows = useMemo(() => sortCalls(filterCalls(calls ?? [], deferredQuery, mode, botId), sort), [calls, deferredQuery, mode, botId, sort])
  const picked = useMemo(() => rows.filter((c) => selected.has(c.id)), [rows, selected])
  const win = useWindowRange(rows.length)
  const visible = win.enabled ? rows.slice(win.start, win.end) : rows

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const endSelecting = () => {
    setSelecting(false)
    setSelected(new Set())
  }

  async function restore(list: CallRecord[]) {
    try {
      await Promise.all(list.map((c) => store.saveCall(c)))
      setCalls((cs) => [...(cs ?? []), ...list])
    } catch {
      toastManager.add({ title: "Could not restore", description: "Your device may be out of storage.", type: "error" })
    }
  }

  async function remove(list: CallRecord[]) {
    await store.deleteCalls(list.map((c) => c.id))
    const gone = new Set(list.map((c) => c.id))
    setCalls((cs) => cs?.filter((c) => !gone.has(c.id)) ?? null)
    setSelected((s) => new Set([...s].filter((id) => !gone.has(id))))
    toastManager.add({
      title: list.length === 1 ? "Call deleted" : `${list.length} calls deleted`,
      description: list.length === 1 ? list[0]?.title : undefined,
      timeout: UNDO_MS,
      actionProps: { children: "Undo", onClick: () => void restore(list) },
    })
  }

  async function rename(call: CallRecord, title: string) {
    await store.saveCall({ ...call, title })
    setCalls((cs) => cs?.map((c) => (c.id === call.id ? { ...c, title } : c)) ?? null)
  }

  const target = dialog?.kind === "all" ? (calls ?? []) : dialog?.kind === "selected" ? picked : dialog?.kind === "one" ? [dialog.call] : []
  const noun = target.length === 1 ? "call" : "calls"
  const confirmTitle = dialog?.kind === "one" ? `Delete "${dialog.call.title}"?` : dialog?.kind === "all" ? "Clear all history?" : `Delete ${target.length} ${noun}?`
  const confirmLabel = dialog?.kind === "all" ? "Clear history" : "Delete"

  return (
    <div className="@container mx-auto flex w-full max-w-5xl flex-col gap-fluid-6 px-fluid-6 py-fluid-8">
      <header className="flex flex-wrap items-center justify-between gap-x-fluid-5 gap-y-fluid-3">
        <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight">History</h1>
        <div className="flex min-w-0 flex-[1_1_18rem] flex-wrap items-center justify-end gap-fluid-3">
          <Input
            type="search"
            aria-label="Search calls"
            placeholder="Search calls"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 max-w-sm flex-[1_1_14rem]"
          />
          <Button variant="outline" aria-pressed={selecting} disabled={!calls?.length} onClick={() => (selecting ? endSelecting() : setSelecting(true))}>
            {selecting ? "Done" : "Select"}
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-fluid-3">
        <fieldset className="m-0 flex min-w-0 flex-wrap gap-fluid-2 border-0 p-0">
          <legend className="sr-only">Filter by mode</legend>
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={mode === f.value}
              onClick={() => setMode(f.value)}
              className={cn(
                "min-h-9 cursor-pointer rounded-full border border-input px-fluid-4 text-sm font-medium outline-none transition-colors duration-fast focus-visible:ring-2 focus-visible:ring-ring",
                mode === f.value ? "border-foreground bg-foreground text-background" : "bg-surface hover:bg-muted",
              )}
            >
              {f.label}
            </button>
          ))}
        </fieldset>
        <div className="flex flex-wrap items-center gap-fluid-2">
          {botItems.length > 1 && <Pick label="Filter by bot" value={botId} items={botItems} onChange={setBotId} />}
          <Pick label="Sort" value={sort} items={SORTS} onChange={setSort} />
        </div>
      </div>

      {selecting && (
        <div role="toolbar" aria-label="Selection" className="flex flex-wrap items-center justify-between gap-fluid-3 rounded-xl border border-border bg-surface-sunken px-fluid-4 py-fluid-2">
          <label className="flex min-h-9 cursor-pointer items-center gap-fluid-3 text-sm">
            <input
              type="checkbox"
              checked={rows.length > 0 && picked.length === rows.length}
              disabled={!rows.length}
              onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((c) => c.id)) : new Set())}
              className="size-4.5 cursor-pointer accent-accent"
            />
            Select all
          </label>
          <p role="status" className="text-sm text-muted-foreground">
            <span className="font-mono tabular-nums">{picked.length}</span> selected
          </p>
          <Button variant="destructive" size="sm" disabled={!picked.length} onClick={() => setDialog({ kind: "selected" })}>
            Delete selected
          </Button>
        </div>
      )}

      {calls === null && failed ? (
        <EmptyState
          className="max-w-none"
          icon={History}
          title="Could not load your calls"
          description="Your browser would not open its local storage. Check that site data is allowed, then try again."
          action={<Button onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}
        />
      ) : calls === null ? (
        <div aria-busy className="flex flex-col gap-fluid-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      ) : calls.length === 0 ? (
        <EmptyState
          className="max-w-none"
          icon={History}
          title="No calls yet"
          description="A practice call takes about ten minutes and shows up here when it ends."
          action={<Button render={<Link href="/live?mode=practice" />}>Try a practice call</Button>}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          className="max-w-none"
          title="No calls match"
          description="Nothing here for that search or filter."
          action={
            <Button
              variant="outline"
              onClick={() => {
                setQuery("")
                setMode("all")
                setBotId("all")
              }}
            >
              Clear search and filter
            </Button>
          }
        />
      ) : (
        <ul
          ref={win.ref}
          aria-label="Calls"
          style={win.enabled ? { paddingTop: win.start * win.pitch, paddingBottom: Math.max(0, rows.length - win.end) * win.pitch } : undefined}
          className="m-0 flex list-none flex-col p-0 @3xl:border-t @3xl:border-border"
        >
          {visible.map((c, i) => (
            <Row
              key={c.id}
              call={c}
              bot={c.mode === "practice" && c.botId ? botById.get(c.botId) : undefined}
              index={(win.enabled ? win.start : 0) + i}
              total={rows.length}
              selecting={selecting}
              selected={selected.has(c.id)}
              onToggle={() => toggle(c.id)}
              onRename={() => setDialog({ kind: "rename", call: c })}
              onDelete={() => setDialog({ kind: "one", call: c })}
            />
          ))}
        </ul>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-fluid-4">
        <p className="text-sm text-muted-foreground">
          Stored only on this device.
          {calls && calls.length > 0 && (
            <>
              {" "}
              <span className="font-mono tabular-nums">{calls.length}</span> {calls.length === 1 ? "call" : "calls"}
              {usage ? (
                <>
                  , <span className="font-mono tabular-nums">{formatBytes(usage)}</span>
                </>
              ) : null}
            </>
          )}
        </p>
        <div className="flex flex-wrap gap-fluid-2">
          <Button variant="ghost" disabled={!calls?.length} onClick={() => setDialog({ kind: "all" })}>
            Clear history
          </Button>
          <Button variant="ghost" disabled={!calls?.length} onClick={() => calls && exportCalls(calls)}>
            Export all
          </Button>
        </div>
      </footer>

      <RenameDialog call={dialog?.kind === "rename" ? dialog.call : null} onSave={rename} onClose={() => setDialog(null)} />
      <ConfirmDialog
        open={dialog !== null && dialog.kind !== "rename"}
        title={confirmTitle}
        description={dialog?.kind === "all" ? "Every call and transcript is removed from this device. You can undo for a few seconds." : "The transcript and report are removed from this device. You can undo for a few seconds."}
        confirmLabel={confirmLabel}
        onConfirm={() => remove(target)}
        onClose={() => setDialog(null)}
      />
    </div>
  )
}
