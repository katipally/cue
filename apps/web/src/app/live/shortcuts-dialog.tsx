import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle, Kbd } from "@cue/ui"

const SHORTCUTS = [
  ["U", "Mark the cue as used"],
  ["S", "Skip the cue"],
  ["N", "Show the next queued cue"],
  ["M", "Mute or unmute"],
  ["D", "Open or close details"],
  ["Space", "Pause or resume"],
  ["?", "Show this list"],
] as const

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <dl className="flex flex-col">
            {SHORTCUTS.map(([key, action]) => (
              <div key={key} className="flex min-h-11 items-center justify-between gap-fluid-4 border-t border-border text-sm first:border-t-0">
                <dt className="text-muted-foreground">{action}</dt>
                <dd>
                  <Kbd>{key}</Kbd>
                </dd>
              </div>
            ))}
          </dl>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  )
}
