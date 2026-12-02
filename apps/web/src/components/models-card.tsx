"use client"

import { Button, Dialog, DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogPopup, DialogTitle, Progress, toastManager, Tooltip, TooltipPopup, TooltipTrigger } from "@cue/ui"
import { Check } from "lucide-react"
import { useState } from "react"
import { type ModelItem, mb, useModels } from "@/lib/models"
import { installPercent, REQUIREMENT } from "@/lib/requirements"
import { useStorageEstimate } from "@/lib/use-storage-estimate"
import { RowGroup } from "./key-value-row"

const eta = (seconds: number) => (seconds < 60 ? `${seconds} s left` : `${Math.ceil(seconds / 60)} min left`)

function ItemStatus({ item }: { item: ModelItem }) {
  if (item.phase === "ready")
    return (
      <span className="inline-flex items-center gap-1.5">
        <Check aria-hidden className="size-4 text-success" />
        Installed ({mb(item.storedBytes)})
      </span>
    )
  if (item.phase === "error") return <span className="text-danger-foreground">Failed</span>
  if (item.phase === "downloading") return <span>{mb(item.loadedBytes)} of {mb(item.bytes)}</span>
  return <span>Not installed</span>
}

/** What a removal frees: one row, or everything when `label` is absent. */
interface Removal {
  label?: string
  bytes: number
}

/** Stays focusable while a call holds the models, so the reason is reachable by keyboard and touch too. */
function RemoveButton({ blockedBy, onClick, ...props }: { blockedBy: string | null; onClick: () => void } & Omit<React.ComponentProps<typeof Button>, "onClick">) {
  const button = <Button {...props} aria-disabled={!!blockedBy || undefined} className="aria-disabled:cursor-not-allowed aria-disabled:opacity-64" onClick={() => !blockedBy && onClick()} />
  if (!blockedBy) return button
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipPopup>{blockedBy}</TooltipPopup>
    </Tooltip>
  )
}

/** Every model, one list and one button: all of it downloads at once, with a single progress bar. Each row can be removed again. */
export function ModelsCard() {
  const { phase, items, totalBytes, loadedBytes, storedBytes, inUse, etaSeconds, message, download, remove } = useModels()
  const [removal, setRemoval] = useState<Removal | null>(null)
  const [removing, setRemoving] = useState(false)
  useStorageEstimate(storedBytes)
  const working = phase === "downloading" || phase === "verifying"
  const blockedBy = inUse ? "End the call first" : null

  async function confirm() {
    if (!removal) return
    setRemoving(true)
    try {
      await remove(removal.label)
      toastManager.add({ title: removal.label ? `${removal.label} removed` : "Models removed", description: `${mb(removal.bytes)} freed.`, type: "success" })
      setRemoval(null)
    } catch (e) {
      toastManager.add({ title: "Could not remove", description: e instanceof Error ? e.message : "Close other Cue tabs and try again.", type: "error" })
    } finally {
      setRemoving(false)
    }
  }

  return (
    <div className="flex flex-col gap-fluid-3">
      <RowGroup>
        {items.map((item) => (
          <div key={item.label} className="flex flex-wrap items-center justify-between gap-x-fluid-3 gap-y-1 px-fluid-5 py-fluid-3">
            <span className="min-w-0 font-medium [overflow-wrap:anywhere]">
              {item.label}
              {item.optional && <span className="ml-fluid-2 text-sm font-normal text-muted-foreground">Optional</span>}
            </span>
            <span className="flex shrink-0 items-center gap-fluid-2">
              <span className="font-mono text-sm text-muted-foreground tabular-nums">
                <ItemStatus item={item} />
              </span>
              {item.storedBytes > 0 && (
                <RemoveButton variant="ghost" size="xs" aria-label={`Remove ${item.label}`} disabled={working} blockedBy={blockedBy} onClick={() => setRemoval({ label: item.label, bytes: item.storedBytes })}>
                  Remove
                </RemoveButton>
              )}
            </span>
          </div>
        ))}
      </RowGroup>
      {working && <Progress value={installPercent({ phase, totalBytes, loadedBytes })} aria-label="Voice model install" />}
      <div className="flex flex-wrap items-center justify-between gap-fluid-3">
        <p className="text-sm text-muted-foreground text-pretty" aria-live="polite" role={phase === "error" ? "alert" : undefined}>
          {phase === "ready" && <>All voice models installed, <span className="font-mono tabular-nums">{mb(storedBytes)}</span> on this device. They run offline.</>}
          {phase === "missing" && <><span className="font-mono tabular-nums">{mb(totalBytes - loadedBytes)}</span> to install, once. Voice and turn detection are optional.</>}
          {phase === "downloading" && (
            <span className="font-mono tabular-nums">
              {mb(loadedBytes)} of {mb(totalBytes)}
              {etaSeconds !== null && `, ${eta(etaSeconds)}`}
            </span>
          )}
          {phase === "verifying" && "Checking the install."}
          {phase === "error" && <span className="text-danger-foreground">{message}</span>}
        </p>
        <div className="flex flex-wrap items-center gap-fluid-2">
          {storedBytes > 0 && !working && (
            <RemoveButton variant="outline" blockedBy={blockedBy} onClick={() => setRemoval({ bytes: storedBytes })}>
              Remove all models
            </RemoveButton>
          )}
          {phase !== "ready" && phase !== "checking" && (
            <Button loading={working} onClick={download}>
              {phase === "error" ? "Retry" : REQUIREMENT.models.label}
            </Button>
          )}
        </div>
      </div>
      <Dialog open={!!removal} onOpenChange={(open) => !open && !removing && setRemoval(null)}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>{removal?.label ? `Remove ${removal.label}?` : "Remove all models?"}</DialogTitle>
            <DialogDescription>
              This frees {removal && mb(removal.bytes)} on this device. Calls need {removal?.label ? "it" : "them"} downloaded again, which you can do from here at any time.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter variant="bare">
            <DialogClose render={<Button variant="ghost" disabled={removing} />}>Cancel</DialogClose>
            <Button variant="destructive" loading={removing} onClick={confirm}>
              Remove
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </div>
  )
}
