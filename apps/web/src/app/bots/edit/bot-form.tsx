"use client"

import { type Bot, BotSchema, type BotRole, MAX_BOT_INSTRUCTIONS, METHODOLOGIES, METHODOLOGY_LABELS, type Methodology, type PlaybookDoc } from "@cue/shared"
import { Button, cn, Input, Spinner } from "@cue/ui"
import { FileText, X } from "lucide-react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useId, useState } from "react"
import { DropZone } from "@/components/drop-zone"
import { EmptyState } from "@/components/empty-state"
import { RowGroup } from "@/components/key-value-row"
import { Segmented } from "@/components/segmented"
import { formatBytes } from "@/lib/format"
import { useServices } from "@/lib/services"
import { duplicateBot } from "@/lib/use-bots"
import { VoicePicker } from "../voice-picker"

const MAX_DOC_BYTES = 20 * 1024 * 1024

/** The copilot is silent and has no role to pick: it is edited for its knowledge only. */
type TalkingRole = Exclude<BotRole, "copilot">

const METHODOLOGY_OPTIONS = METHODOLOGIES.map((m) => ({ value: m, label: METHODOLOGY_LABELS[m] }))

const ROLE_OPTIONS = [
  { value: "coach", label: "Coach" },
  { value: "buyer", label: "Buyer" },
] as const satisfies readonly { value: TalkingRole; label: string }[]

const ROLE_HINT = {
  coach: "Leads the session: asks about your deal, runs drills and gives feedback.",
  buyer: "Plays the person you are selling to, and pushes back like a real one.",
} as const satisfies Record<TalkingRole, string>

const DEFAULT_INSTRUCTIONS = {
  coach:
    "You are a friendly sales coach for reps selling our product. Lead every session: ask which deal or call the rep is preparing for, " +
    "offer to play the buyer, run objection drills on pricing and competitors, then say what worked and one thing to improve.",
  buyer:
    "You are a buyer on a sales call with a vendor rep. Describe your role, company, priorities and concerns here. " +
    "Be skeptical about price, ask for specifics, and only reveal who signs off if the rep asks directly.",
} as const satisfies Record<TalkingRole, string>

const DEFAULT_VOICE = { coach: "Harper", buyer: "Preston" } as const satisfies Record<TalkingRole, string>

const SAMPLE_LINE = (role: TalkingRole, name: string) =>
  role === "coach" ? `Hi, I'm ${name}. Which deal are we preparing for today?` : `Hi, this is ${name}. Walk me through how this fits our setup.`

const FIELD = "w-full min-w-0 rounded-lg border border-input bg-background px-fluid-3 py-fluid-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/60 focus-visible:border-foreground/20 focus-visible:ring-2 focus-visible:ring-foreground/10"

function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-fluid-2">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && <p className="text-sm text-muted-foreground text-pretty">{hint}</p>}
    </div>
  )
}

function RemoveButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${name}`} onClick={onClick}>
      <X />
    </Button>
  )
}

interface BotEditorProps {
  initial: Bot | null
  onSaved: (bot: Bot) => void
  onCancel: () => void
  className?: string
}

/** The bot fields and their save and cancel buttons. The caller owns the page around it and what happens after a save. */
export function BotEditor({ initial, onSaved, onCancel, className }: BotEditorProps) {
  const { parseDoc, store } = useServices()
  const ids = { name: useId(), description: useId(), instructions: useId(), competitor: useId() }
  const copilot = initial?.role === "copilot"
  const [role, setRole] = useState<TalkingRole>(initial?.role === "buyer" ? "buyer" : "coach")
  const [name, setName] = useState(initial?.name ?? "")
  const [description, setDescription] = useState(initial?.description ?? "")
  const [instructions, setInstructions] = useState(initial?.instructions ?? DEFAULT_INSTRUCTIONS.coach)
  const [voice, setVoice] = useState(initial?.voice ?? DEFAULT_VOICE.coach)
  const [docs, setDocs] = useState<PlaybookDoc[]>(initial?.docs ?? [])
  const [methodology, setMethodology] = useState<Methodology>(initial?.methodology ?? "meddpicc")
  const [competitors, setCompetitors] = useState<string[]>(initial?.competitors ?? [])
  const [competitor, setCompetitor] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  /** Instructions and voice follow the role until the user has changed them. */
  function changeRole(next: TalkingRole) {
    if (instructions === DEFAULT_INSTRUCTIONS[role]) setInstructions(DEFAULT_INSTRUCTIONS[next])
    if (voice === DEFAULT_VOICE[role]) setVoice(DEFAULT_VOICE[next])
    setRole(next)
  }

  function addCompetitor() {
    const next = competitor.trim()
    if (next) setCompetitors((prev) => (prev.some((c) => c.toLowerCase() === next.toLowerCase()) ? prev : [...prev, next]))
    setCompetitor("")
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!copilot && !name.trim()) return setError("Give the bot a name.")
    if (!copilot && !instructions.trim()) return setError("Add instructions so the bot knows how to behave.")
    const talking = copilot ? {} : { name, role, description, instructions, voice }
    const parsed = BotSchema.safeParse({ ...initial, id: initial?.id ?? crypto.randomUUID(), ...talking, docs, methodology, competitors, builtIn: copilot, createdAt: initial?.createdAt ?? Date.now() })
    if (!parsed.success) return setError("Check the fields and try again.")
    setError(null)
    setSaving(true)
    try {
      await store.saveBot(parsed.data)
      onSaved(parsed.data)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this bot.")
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className={cn("flex w-full flex-col gap-fluid-6", className)}>
      {!copilot && (
        <>
          <Field label="Name" htmlFor={ids.name}>
            <Input id={ids.name} value={name} maxLength={60} autoComplete="off" placeholder="Pricing drill partner" onChange={(e) => setName(e.target.value)} />
          </Field>

          <Field label="Role" hint={ROLE_HINT[role]}>
            <Segmented label="Role" value={role} options={ROLE_OPTIONS} onChange={changeRole} />
          </Field>

          <Field label="Description" htmlFor={ids.description} hint="Shown on the card. Optional.">
            <Input id={ids.description} value={description} maxLength={200} autoComplete="off" placeholder="Runs pricing objections for mid-market fleets" onChange={(e) => setDescription(e.target.value)} />
          </Field>

          <Field label="Instructions" htmlFor={ids.instructions} hint={`${instructions.length} of ${MAX_BOT_INSTRUCTIONS} characters. How it speaks is set by its role, so describe who it is and what it should do.`}>
            <textarea
              id={ids.instructions}
              value={instructions}
              maxLength={MAX_BOT_INSTRUCTIONS}
              rows={7}
              onChange={(e) => setInstructions(e.target.value)}
              className={`${FIELD} max-h-[60dvh] min-h-32 resize-y [field-sizing:content]`}
            />
          </Field>

          <Field label="Voice">
            <VoicePicker label="Voice" value={voice} onChange={setVoice} sample={SAMPLE_LINE(role, name.trim() || "your bot")} />
          </Field>
        </>
      )}

      <div className="flex flex-col gap-fluid-3">
        <p className="text-sm font-medium">Files</p>
        <DropZone
          accept=".md,.txt,.pdf"
          parse={parseDoc}
          onParsed={(doc) => setDocs((prev) => [...prev, doc])}
          maxBytes={MAX_DOC_BYTES}
          title="Add product docs, battlecards, pricing"
          hint={copilot ? "Add your product docs so cues can cite them." : "The bot answers from these. Without files it only knows its instructions."}
        />
        {docs.length > 0 && (
          <RowGroup className="max-h-[min(24rem,60dvh)] overflow-y-auto">
            {docs.map((d) => (
              <div key={d.id} className="flex items-center gap-fluid-3 py-fluid-1 pr-fluid-2 pl-fluid-5">
                <FileText aria-hidden className="size-4.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-sm" title={d.name}>
                  {d.name}
                </span>
                <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">{formatBytes(d.size)}</span>
                <RemoveButton name={d.name} onClick={() => setDocs((prev) => prev.filter((x) => x.id !== d.id))} />
              </div>
            ))}
          </RowGroup>
        )}
      </div>

      <Field label="Methodology" hint="The checklist cues and the call tracker follow.">
        <Segmented label="Methodology" value={methodology} options={METHODOLOGY_OPTIONS} onChange={setMethodology} />
      </Field>

      <Field label="Competitors" htmlFor={ids.competitor} hint="Cues flag these names when they come up.">
        <div className="flex gap-fluid-2">
          <Input
            id={ids.competitor}
            value={competitor}
            autoComplete="off"
            placeholder="Add a name, press Enter"
            onChange={(e) => setCompetitor(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return
              e.preventDefault()
              addCompetitor()
            }}
          />
          <Button type="button" variant="outline" onClick={addCompetitor}>
            Add
          </Button>
        </div>
        {competitors.length > 0 && (
          <ul className="flex flex-wrap gap-fluid-2">
            {competitors.map((c) => (
              <li key={c} className="flex min-w-0 max-w-full items-center rounded-md border border-input bg-surface pl-fluid-3 text-sm">
                <span className="truncate">{c}</span>
                <RemoveButton name={c} onClick={() => setCompetitors((prev) => prev.filter((x) => x !== c))} />
              </li>
            ))}
          </ul>
        )}
      </Field>

      {error && (
        <p role="alert" className="text-sm text-danger-foreground [overflow-wrap:anywhere]">
          {error}
        </p>
      )}

      <div className="flex flex-col-reverse gap-fluid-2 border-t border-border pt-fluid-6 @md:flex-row @md:justify-end">
        <Button type="button" variant="ghost" size="lg" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="lg" loading={saving}>
          {initial ? "Save changes" : "Create bot"}
        </Button>
      </div>
    </form>
  )
}

/** `/bots/edit` creates a bot; `?id=` edits a custom one, or the built-in live copilot. Other built-in bots are read-only, so they offer a copy instead. */
export function BotForm() {
  const id = useSearchParams().get("id")
  const router = useRouter()
  const { store } = useServices()
  const [state, setState] = useState<{ bot: Bot | null } | "loading" | "missing">(id ? "loading" : { bot: null })

  useEffect(() => {
    if (!id) return setState({ bot: null })
    let current = true
    setState("loading")
    store.getBot(id).then((bot) => current && setState(bot ? { bot } : "missing"))
    return () => {
      current = false
    }
  }, [id, store])

  if (state === "loading")
    return (
      <div role="status" className="flex justify-center py-fluid-12">
        <Spinner aria-label="Loading the bot" className="size-6 text-muted-foreground" />
      </div>
    )
  if (state === "missing")
    return (
      <div className="mx-auto w-full max-w-2xl px-fluid-6 py-fluid-10">
        <EmptyState title="That bot is gone" description="It may have been deleted." action={<Button render={<Link href="/" />}>Back to bots</Button>} />
      </div>
    )
  if (state.bot?.builtIn && state.bot.role !== "copilot") {
    const bot = state.bot
    return (
      <div className="mx-auto w-full max-w-2xl px-fluid-6 py-fluid-10">
        <EmptyState
          title={`${bot.name} is built in`}
          description="Built-in bots cannot be changed. Make a copy and edit that."
          action={
            <Button
              onClick={async () => {
                const copy = duplicateBot(bot)
                await store.saveBot(copy)
                router.replace(`/bots/edit?id=${copy.id}`)
              }}
            >
              Duplicate
            </Button>
          }
        />
      </div>
    )
  }
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-fluid-6 px-fluid-6 py-fluid-10">
      <div className="flex flex-col gap-fluid-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight">{state.bot?.role === "copilot" ? "Live copilot" : state.bot ? "Edit bot" : "Create a bot"}</h1>
        <p className="text-muted-foreground text-pretty">
          {state.bot?.role === "copilot" ? "What the silent coach knows on a real call." : "Give it a role, a voice and the files it should know. Then talk to it."}
        </p>
      </div>
      <BotEditor key={state.bot?.id ?? "new"} initial={state.bot} onSaved={() => router.push("/")} onCancel={() => router.push("/")} />
    </div>
  )
}
