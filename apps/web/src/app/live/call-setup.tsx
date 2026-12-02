"use client"

import type { CallMode } from "@cue/shared"
import { Button, Progress } from "@cue/ui"
import { Check, Radio, TriangleAlert } from "lucide-react"
import Link from "next/link"
import { DevicePicker } from "@/components/device-picker"
import { KeyValueRow, RowGroup } from "@/components/key-value-row"
import { RequirementLabel, RequirementState } from "@/components/requirement"
import { Segmented } from "@/components/segmented"
import { SharePicker } from "@/components/share-picker"
import { mb, type useModels } from "@/lib/models"
import { PACE } from "@/lib/pace"
import { type AiConnection, aiStatus, connectHref, installPercent, modelsStatus, REQUIREMENT, useAiConnection } from "@/lib/requirements"
import { useSettings } from "@/lib/use-settings"
import type { Prep } from "./engine-deps"
import { SessionError } from "./session-error"

/** Who the call is with, and the way back to pick someone else. */
function Who({ mode, prep }: { mode: CallMode; prep: Prep }) {
  const bot = mode === "practice" ? prep.bot : undefined
  return (
    <header className="flex items-center gap-fluid-3">
      <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft font-display text-lg font-semibold text-primary">
        {mode === "live" ? <Radio className="size-5" /> : bot?.name.charAt(0).toUpperCase()}
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <h1 className="truncate font-display text-xl font-semibold leading-snug tracking-tight" title={bot?.name}>
          {mode === "live" ? "Live call" : (bot?.name ?? "Practice call")}
        </h1>
        <p className="text-sm text-muted-foreground capitalize">{mode === "live" ? "Silent coach" : bot?.role}</p>
      </div>
      <Button variant="ghost" render={<Link href="/" />}>
        Change
      </Button>
    </header>
  )
}

function Intro({ mode, bot }: { mode: CallMode; bot?: Prep["bot"] }) {
  const text =
    mode === "live"
      ? "Cue stays silent. It listens to both sides and shows cues."
      : bot?.role === "coach"
        ? `${bot.name} will greet you and start a short lesson. Talk naturally; interrupt any time.`
        : bot && `${bot.name} plays the buyer and picks up the call. Sell naturally; interrupt any time.`
  return text ? <p className="text-sm text-muted-foreground text-pretty">{text}</p> : null
}

function DocsNotice({ bot }: { bot: NonNullable<Prep["bot"]> }) {
  const editHref = `/bots/edit?id=${bot.id}`
  return (
    <div className="flex flex-wrap items-center gap-fluid-3 rounded-xl border border-border bg-surface-sunken p-fluid-3 text-sm">
      {bot.docs.length ? (
        <>
          <p className="min-w-0 flex-1 basis-60 break-words text-pretty">Using: {bot.docs.map((d) => d.name).join(", ")}</p>
          <Button size="sm" variant="outline" render={<Link href={editHref} />}>
            Edit
          </Button>
        </>
      ) : (
        <>
          <p className="min-w-0 flex-1 basis-60 text-pretty">Add your product docs so cues can cite them.</p>
          <Button size="sm" variant="outline" render={<Link href={editHref} />}>
            Edit docs
          </Button>
          <Button size="sm" variant="ghost" render={<Link href="/live?mode=practice&bot=cue-coach" />}>
            Try a practice call instead
          </Button>
        </>
      )}
    </div>
  )
}

function TabShare({ prep }: { prep: Prep }) {
  const { tab, shareTab, dropTab, stage } = prep
  return tab === "shared" ? (
    <>
      <p role="status" className="inline-flex items-center gap-1.5 text-sm font-medium">
        <Check aria-hidden className="size-4 text-success" />
        Hearing the prospect
      </p>
      <Button variant="outline" onClick={dropTab}>
        Stop sharing
      </Button>
    </>
  ) : (
    <SharePicker busy={tab === "asking"} disabled={stage !== "ready"} onShare={shareTab}>
      Share tab or screen
    </SharePicker>
  )
}

type Models = ReturnType<typeof useModels>

function Readiness({ mode, prep, models, ai }: { mode: CallMode; prep: Prep; models: Models; ai: AiConnection }) {
  const working = models.phase === "downloading" || models.phase === "verifying"
  const status = modelsStatus(models)
  const loadingEngine = models.callReady && prep.stage === "loading"
  const from = `/live?mode=${mode}${prep.bot ? `&bot=${encodeURIComponent(prep.bot.id)}` : ""}`
  return (
    <>
      <KeyValueRow
        label={<RequirementLabel id="models" />}
        description={models.phase === "error" ? models.message : models.phase === "missing" ? `${mb(models.totalBytes - models.loadedBytes)} to install, once. They then run on this device.` : loadingEngine ? "Loading on this device." : undefined}
        footer={(working || loadingEngine) && <Progress value={working ? installPercent(models) : Math.round(prep.progress * 100)} aria-label="Voice models" />}
      >
        <RequirementState status={status} />
        {status.state === "todo" && (
          <Button onClick={models.download}>
            {models.phase === "error" ? "Retry" : "Download"}
          </Button>
        )}
      </KeyValueRow>
      <KeyValueRow label={<RequirementLabel id="ai" />} description={ai.loaded && !ai.connected ? "Cue needs a key to write cues. It stays encrypted on this device." : undefined}>
        <RequirementState status={aiStatus(ai)} />
        {ai.loaded && !ai.connected && (
          <Button variant="outline" render={<Link href={connectHref(from)} />}>
            Connect in Settings
          </Button>
        )}
      </KeyValueRow>
    </>
  )
}

/** The screen before a call: how you will be heard, and whether everything is ready. The bot was chosen on the home screen. */
export function CallSetup({ mode, prep, models, onStart }: { mode: CallMode; prep: Prep; models: Models; onStart: () => void }) {
  const { settings, update } = useSettings()
  const { stage, notice, tab } = prep
  const pace = settings?.turnPace ?? "balanced"
  const ai = useAiConnection()
  const missing = [!models.callReady && REQUIREMENT.models.label, ai.loaded && !ai.connected && REQUIREMENT.ai.label].filter(Boolean)
  const ready = models.callReady && ai.connected && stage === "ready" && tab !== "asking" && (mode === "live" || !!prep.bot)

  if (stage === "failed") return <SessionError code="stt-load-failed" onRetry={prep.retry} />
  if (tab === "no-audio")
    return (
      <SessionError
        code="no-tab-audio"
        surface={prep.noAudioSurface}
        onRetry={() => prep.shareTab(prep.noAudioSurface)}
        extra={
          <Button variant="outline" onClick={prep.dropTab}>
            Continue with mic only
          </Button>
        }
      />
    )

  return (
    <section aria-label="Call setup" className="mx-auto flex w-full max-w-2xl flex-col gap-fluid-5 pt-fluid-4">
      <Who mode={mode} prep={prep} />
      <Intro mode={mode} bot={prep.bot} />

      <RowGroup>
        <KeyValueRow label="Microphone" description="Say something to see the level move.">
          <DevicePicker value={settings?.micDeviceId} label={settings?.micLabel} onChange={update} meter />
        </KeyValueRow>
        {mode === "live" ? (
          <KeyValueRow
            label="Share your call tab"
            description={tab === "cancelled" ? "Sharing was cancelled. Share your call tab (tick Share tab audio) to hear them." : "Pick the tab with your Zoom or Meet and tick Share tab audio. Without it only your mic is heard."}
          >
            <TabShare prep={prep} />
          </KeyValueRow>
        ) : (
          <KeyValueRow label="Turn pace" description={PACE.find((p) => p.value === pace)?.note}>
            <Segmented label="Turn pace" value={pace} options={PACE} onChange={(turnPace) => update({ turnPace })} />
          </KeyValueRow>
        )}
        <Readiness mode={mode} prep={prep} models={models} ai={ai} />
      </RowGroup>

      {notice && (
        <div role="status" className="flex flex-wrap items-center gap-fluid-3 rounded-xl border border-border bg-warning-soft p-fluid-3 text-sm">
          <TriangleAlert aria-hidden className="size-4 shrink-0 text-warning-foreground" />
          <p className="min-w-0 flex-1 basis-60 break-words text-pretty">{notice}</p>
          <Button size="sm" variant="outline" onClick={prep.retry}>
            Retry
          </Button>
        </div>
      )}

      {mode === "live" && prep.bot && <DocsNotice bot={prep.bot} />}

      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-x-fluid-4 gap-y-fluid-2 border-t border-border bg-background/90 py-fluid-3 backdrop-blur">
        {missing.length > 0 && <p className="min-w-0 flex-1 basis-60 text-sm text-muted-foreground text-pretty">Still needed: {missing.join(" and ")}.</p>}
        <Button size="lg" disabled={!ready} onClick={onStart}>
          Start call
        </Button>
      </div>
    </section>
  )
}
