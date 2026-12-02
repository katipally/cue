import type { Bot } from "@cue/shared"
import { FileText, Volume2 } from "lucide-react"

const ROLE_LABEL = { coach: "Coach", buyer: "Buyer", copilot: "Copilot" } as const satisfies Record<Bot["role"], string>

/** Name, role, description and the facts that shape a conversation: which documents it knows and which voice it speaks in. */
export function BotSummary({ bot }: { bot: Bot }) {
  const files = bot.docs.map((d) => d.name).join(", ")
  return (
    <div className="flex min-w-0 flex-col gap-fluid-2">
      <div className="flex min-w-0 items-center gap-fluid-2">
        <span className="min-w-0 truncate font-medium" title={bot.name}>
          {bot.name}
        </span>
        <span className="shrink-0 rounded-full border border-border bg-surface-sunken px-fluid-2 py-0.5 text-xs font-medium text-muted-foreground">{ROLE_LABEL[bot.role]}</span>
      </div>
      {bot.description && <p className="line-clamp-3 text-sm text-muted-foreground text-pretty [overflow-wrap:anywhere]">{bot.description}</p>}
      <p className="flex flex-wrap items-center gap-x-fluid-3 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex min-w-0 items-center gap-1">
          <FileText aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate" title={files}>
            {files ? `Has: ${files}` : "No docs"}
          </span>
        </span>
        <span className="inline-flex items-center gap-1">
          <Volume2 aria-hidden className="size-3.5" />
          {bot.voice}
        </span>
      </p>
    </div>
  )
}
