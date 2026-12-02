"use client"

import type { Bot } from "@cue/shared"
import { Button, Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPopup, DialogTitle, Menu, MenuItem, MenuPopup, MenuTrigger, Spinner, toastManager } from "@cue/ui"
import { Copy, MoreHorizontal, Pencil, Plus, Radio, Trash2 } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { BotSummary } from "@/components/bot-summary"
import { GetReady } from "@/components/get-ready"
import { HowCueWorks, useGuide } from "@/components/how-cue-works"
import { PageTitle } from "@/components/page-title"
import { duplicateBot, useBots } from "@/lib/use-bots"

const talkHref = (id: string) => `/live?mode=practice&bot=${id}`

const SURFACE = "relative flex min-w-0 rounded-xl border bg-surface transition-colors duration-fast hover:bg-surface-raised has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-ring"
const LINK = "min-w-0 flex-1 rounded-xl p-fluid-4 pr-fluid-10 outline-none"

/** The whole card starts the call. Its menu sits above the link so it stays clickable. */
function Card({ href, label, menu, children }: { href: string; label: string; menu?: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className={`${SURFACE} border-border`}>
      <Link href={href} aria-label={label} className={LINK}>
        {children}
      </Link>
      {menu && <div className="absolute top-fluid-2 right-fluid-2">{menu}</div>}
    </li>
  )
}

function BotMenu({ bot, onDuplicate, onDelete }: { bot: Bot; onDuplicate?: () => void; onDelete?: () => void }) {
  return (
    <Menu>
      <MenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More actions for ${bot.name}`} />}>
        <MoreHorizontal />
      </MenuTrigger>
      <MenuPopup align="end">
        {(!bot.builtIn || bot.role === "copilot") && (
          <MenuItem render={<Link href={`/bots/edit?id=${bot.id}`} />}>
            <Pencil />
            Edit
          </MenuItem>
        )}
        {onDuplicate && (
          <MenuItem onClick={onDuplicate}>
            <Copy />
            Duplicate
          </MenuItem>
        )}
        {onDelete && !bot.builtIn && (
          <MenuItem variant="destructive" onClick={onDelete}>
            <Trash2 />
            Delete
          </MenuItem>
        )}
      </MenuPopup>
    </Menu>
  )
}

const SECTIONS = [
  { id: "coaches", label: "Coaches", hint: "Talk back and teach one skill at a time. They drill and score you.", match: (b: Bot) => b.builtIn && b.role === "coach" },
  { id: "buyers", label: "Practice buyers", hint: "An AI buyer pushes back while you sell. Cue cards suggest what to say.", match: (b: Bot) => b.builtIn && b.role === "buyer" },
  { id: "yours", label: "Your bots", hint: "Bots you made. Each answers from its own files.", match: (b: Bot) => !b.builtIn },
] as const

const GRID = "grid list-none grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-fluid-3 p-0"

function Section({ id, label, hint, children }: { id: string; label: string; hint: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-fluid-3">
      <div className="flex flex-col gap-0.5">
        <h2 id={id} className="text-sm font-medium">
          {label}
        </h2>
        <p className="text-sm text-muted-foreground text-pretty">{hint}</p>
      </div>
      <ul className={GRID}>{children}</ul>
    </section>
  )
}

export function BotsList() {
  const router = useRouter()
  const { loaded, bots, save, remove } = useBots()
  const [doomed, setDoomed] = useState<Bot | null>(null)
  const copilot = bots.find((b) => b.role === "copilot")
  const [deleting, setDeleting] = useState(false)
  const guide = useGuide()

  async function duplicate(bot: Bot) {
    const copy = duplicateBot(bot)
    try {
      await save(copy)
      router.push(`/bots/edit?id=${copy.id}`)
    } catch (e) {
      toastManager.add({ title: "Could not duplicate", description: e instanceof Error ? e.message : undefined, type: "error" })
    }
  }

  async function confirmDelete() {
    if (!doomed) return
    setDeleting(true)
    try {
      await remove(doomed.id)
      setDoomed(null)
    } catch (e) {
      toastManager.add({ title: "Could not delete", description: e instanceof Error ? e.message : undefined, type: "error" })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <>
      <PageTitle title="Bots" description="Pick who to talk to. A coach leads the session; a buyer plays the person you are selling to. Each one answers from its own files." />
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-fluid-8 px-fluid-6 pb-fluid-10">
        {!loaded ? (
          <div role="status" className="flex justify-center py-fluid-8">
            <Spinner aria-label="Loading bots" className="size-6 text-muted-foreground" />
          </div>
        ) : (
          <>
            <GetReady />
            {guide.open ? (
              <HowCueWorks onHide={() => guide.setOpen(false)} />
            ) : (
              guide.loaded && (
                <Button variant="ghost" size="sm" className="self-end" onClick={() => guide.setOpen(true)}>
                  How it works
                </Button>
              )
            )}
            {SECTIONS.map(({ id, label, hint, match }) => {
              const group = bots.filter(match)
              if (!group.length && id !== "yours") return null
              return (
                <Section key={id} id={id} label={label} hint={hint}>
                  {group.map((b) => (
                    <Card key={b.id} href={talkHref(b.id)} label={`Talk to ${b.name}`} menu={<BotMenu bot={b} onDuplicate={() => duplicate(b)} onDelete={() => setDoomed(b)} />}>
                      <BotSummary bot={b} />
                    </Card>
                  ))}
                  {id === "yours" && (
                    <li className={`${SURFACE} border-dashed border-border-strong`}>
                      <Link href="/bots/edit" className={LINK}>
                        <span className="flex items-center gap-fluid-2 font-medium">
                          <Plus aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                          Create bot
                        </span>
                        <span className="mt-fluid-2 block text-sm text-muted-foreground text-pretty">Name it, pick a voice and upload the files it should know.</span>
                      </Link>
                    </li>
                  )}
                </Section>
              )
            })}
            {copilot && (
              <Section id="real-call" label="Real call" hint="A silent copilot for your actual call. It never speaks.">
                <Card href={`/live?mode=live&bot=${copilot.id}`} label="Start a real call with the silent coach" menu={<BotMenu bot={copilot} />}>
                  <span className="flex items-center gap-fluid-2 font-medium">
                    <Radio aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    Real call
                    <span className="shrink-0 rounded-full border border-border bg-surface-sunken px-fluid-2 py-0.5 text-xs font-medium text-muted-foreground">Silent coach</span>
                  </span>
                  <span className="mt-fluid-2 block text-sm text-muted-foreground text-pretty">For a real call. It listens to the prospect and shows cues. It does not talk.</span>
                  <span className="mt-fluid-2 block text-xs text-muted-foreground">{copilot.docs.length ? `Knows: ${copilot.docs.map((d) => d.name).join(", ")}` : "No docs yet. Edit to add some."}</span>
                </Card>
              </Section>
            )}
          </>
        )}
      </div>

      <Dialog open={doomed !== null} onOpenChange={(open) => !open && !deleting && setDoomed(null)}>
        <DialogPopup showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Delete {doomed?.name}?</DialogTitle>
            <DialogDescription className="[overflow-wrap:anywhere]">Its files and instructions are removed from this device. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" disabled={deleting} onClick={() => setDoomed(null)}>
              Cancel
            </Button>
            <Button variant="destructive" loading={deleting} onClick={confirmDelete}>
              Delete
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  )
}
