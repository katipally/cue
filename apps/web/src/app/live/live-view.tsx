"use client"

import type { CallSession, SessionState } from "@cue/core"
import { useCallSession } from "@cue/core/react"
import { type CallMode, CallModeSchema } from "@cue/shared"
import { Button, Progress, Spinner } from "@cue/ui"
import { TriangleAlert } from "lucide-react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useEffect, useState } from "react"
import { callTitle } from "@/lib/call-title"
import { useModels } from "@/lib/models"
import { connectHref } from "@/lib/requirements"
import { useServices } from "@/lib/services"
import { CallSetup } from "./call-setup"
import { createSession } from "./create-session"
import { type Prep, useEngineDeps } from "./engine-deps"
import { SessionError } from "./session-error"
import { Workspace } from "./workspace"

const TITLES = { live: "Live call", practice: "Practice call" } as const

const selStatus = (s: SessionState) => s.status
const selError = (s: SessionState) => s.error
const selProgress = (s: SessionState) => s.loadProgress

const SLOW_PERMISSION_MS = 8_000

function Preparing({ session, onCancel }: { session: CallSession; onCancel: () => void }) {
  const progress = useCallSession(session, selProgress)
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_PERMISSION_MS)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div role="status" className="mx-auto flex w-full max-w-sm flex-col items-center gap-fluid-4 py-fluid-12 text-center">
      <Spinner aria-hidden className="size-6 text-muted-foreground" />
      <p className="font-medium">Getting the call ready</p>
      {progress > 0 && progress < 1 && (
        <Progress value={Math.round(progress * 100)} aria-label="Loading the speech model" />
      )}
      {slow && progress === 0 && <p className="text-sm text-muted-foreground text-pretty">Still waiting. Check the permission prompt in your address bar.</p>}
      <Button variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  )
}

function ActiveCall({ session, mode, title, botName, cues, from, onRetry }: { session: CallSession; mode: CallMode; title: string; botName?: string; cues: boolean; from: string; onRetry: () => void }) {
  const status = useCallSession(session, selStatus)
  const error = useCallSession(session, selError)
  if (status === "error" && error) return <SessionError code={error} from={from} onRetry={onRetry} />
  if (status === "idle" || status === "preparing") return <Preparing session={session} onCancel={onRetry} />
  return <Workspace session={session} mode={mode} title={title} botName={botName} cues={cues} onRestart={onRetry} />
}

function IssueBanner({ issue, from, onDismiss }: { issue: NonNullable<Prep["issue"]>; from: string; onDismiss: () => void }) {
  return (
    <div role="alert" className="mb-fluid-4 flex flex-wrap items-center gap-fluid-3 rounded-xl border border-border bg-warning-soft p-fluid-4 text-sm">
      <TriangleAlert aria-hidden className="size-4 shrink-0 text-warning-foreground" />
      <p className="min-w-0 flex-1 basis-60 text-pretty">{issue.message}</p>
      {issue.reason === "invalid_key" && (
        <Button size="sm" variant="outline" render={<Link href={connectHref(from)} />}>
          Open settings
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={onDismiss}>
        Dismiss
      </Button>
    </div>
  )
}

function LiveCall({ mode, botId }: { mode: CallMode; botId: string | null }) {
  const { store } = useServices()
  const models = useModels()
  const prep = useEngineDeps(mode, botId, models)
  const [session, setSession] = useState<CallSession | null>(null)

  useEffect(() => () => session?.dispose(), [session])

  const start = () => {
    const next = createSession({ mode, store, deps: prep.build(), title: callTitle({ mode, bot: mode === "practice" ? prep.bot : undefined }) })
    setSession(next)
    void next?.start()
  }

  if (!session) return <CallSetup mode={mode} prep={prep} models={models} onStart={start} />
  const botName = mode === "practice" ? prep.bot?.name : undefined
  const from = `/live?mode=${mode}${botId ? `&bot=${encodeURIComponent(botId)}` : ""}`
  return (
    <>
      {prep.issue && <IssueBanner issue={prep.issue} from={from} onDismiss={prep.dismissIssue} />}
      <ActiveCall session={session} mode={mode} title={botName ?? TITLES[mode]} botName={botName} cues={mode === "live" || prep.bot?.role === "buyer"} from={from} onRetry={() => setSession(null)} />
    </>
  )
}

/** The call, and the setup in front of it. The bot and mode come from the link; with neither it is the default coach. */
export function LiveView() {
  const params = useSearchParams()
  const parsed = CallModeSchema.safeParse(params.get("mode") ?? "practice")
  return (
    <div className="mx-auto w-full max-w-[100rem] px-fluid-4 py-fluid-4">
      <LiveCall mode={parsed.success ? parsed.data : "practice"} botId={params.get("bot")} />
    </div>
  )
}
