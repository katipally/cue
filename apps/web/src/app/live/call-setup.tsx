"use client"

import type { CallMode } from "@cue/shared"
import { Button, Progress } from "@cue/ui"
import { Check, KeyRound, Radio, TriangleAlert } from "lucide-react"
import Link from "next/link"
import { DevicePicker } from "@/components/device-picker"
import { KeyValueRow, RowGroup } from "@/components/key-value-row"
import { Segmented } from "@/components/segmented"
import { SharePicker } from "@/components/share-picker"
import { mb, type useModels } from "@/lib/models"
import { PACE } from "@/lib/pace"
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

function Status({ ok, children }: { ok?: boolean; children: React.ReactNode }) {
  return (
    <span role="status" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      {ok && <Check aria-hidden className="size-4 text-success" />}
      {children}
    </span>
  )
}

function Readiness({ prep, models }: { prep: Prep; models: Models }) {
  const working = models.phase === "downloading" || models.phase === "verifying"
  const modelsReady = models.callReady
  const percent = Math.round(prep.progress * 100)
  return (
    <>
      <KeyValueRow
        label="Speech models"
        description={models.phase === "error" ? models.message : models.phase === "missing" ? `${mb(models.totalBytes - models.loadedBytes)} to download, once. They then run on this device.` : undefined}
        footer={(working || (modelsReady && prep.stage === "loading")) && <Progress value={working ? Math.round((100 * models.loadedBytes) / models.totalBytes) : percent} aria-label="Speech models" />}
      >
        {modelsReady ? (
          prep.stage === "loading" ? <Status>Loading</Status> : <Status ok>Ready</Status>
        ) : models.phase === "checking" ? (
          <Status>Checking</Status>
        ) : (
          <Button loading={working} onClick={models.download}>
            {models.phase === "error" ? "Retry" : "Download models"}
          </Button>
        )}
      </KeyValueRow>
      <KeyValueRow label="AI key" description={prep.stage === "needs-key" ? "Cue needs a key to write cues. It stays on this device." : undefined}>
        {prep.stage === "needs-key" ? (
          <Button variant="outline" render={<Link href="/setup?step=2" />}>
            <KeyRound />
            Add key
          </Button>
        ) : modelsReady && prep.stage === "ready" ? (
          <Status ok>Ready</Status>
        ) : (
          <Status>Checked once models load</Status>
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
  const ready = models.callReady && stage === "ready" && tab !== "asking" && (mode === "live" || !!prep.bot)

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

      <RowGroup>
        <KeyValueRow label="Microphone" description="Say something to see the level move.">
          <DevicePicker value={settings?.micDeviceId} label={settings?.micLabel} onChange={update} meter />
        </KeyValueRow>
        {mode === "live" ? (
          <KeyValueRow
            label="Prospect audio"
            description={tab === "cancelled" ? "Sharing was cancelled. Share your call tab or screen to hear them." : "Share the tab with your call, or your screen, to hear them. Without it only your mic is transcribed."}
          >
            <TabShare prep={prep} />
          </KeyValueRow>
        ) : (
          <KeyValueRow label="Turn pace" description={PACE.find((p) => p.value === pace)?.note}>
            <Segmented label="Turn pace" value={pace} options={PACE} onChange={(turnPace) => update({ turnPace })} />
          </KeyValueRow>
        )}
        <Readiness prep={prep} models={models} />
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

      <div className="sticky bottom-0 z-10 flex justify-end border-t border-border bg-background/90 py-fluid-3 backdrop-blur">
        <Button size="lg" disabled={!ready} onClick={onStart}>
          Start call
        </Button>
      </div>
    </section>
  )
}
