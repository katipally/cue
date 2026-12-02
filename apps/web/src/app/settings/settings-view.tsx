"use client"

import type { Settings } from "@cue/shared"
import {
  Button,
  Dialog,
  DialogClose,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
  toastManager,
} from "@cue/ui"
import { Check } from "lucide-react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useTheme } from "next-themes"
import { useEffect, useState } from "react"
import { AiConnectionForm } from "@/components/ai-connection-form"
import { applyMotion } from "@/components/appearance-sync"
import { DevicePicker } from "@/components/device-picker"
import { KeyValueRow, RowGroup } from "@/components/key-value-row"
import { ModelsCard } from "@/components/models-card"
import { RequirementState } from "@/components/requirement"
import { Segmented } from "@/components/segmented"
import { useShareOptions } from "@/components/share-picker"
import { formatBytes } from "@/lib/format"
import { useModels } from "@/lib/models"
import { PACE } from "@/lib/pace"
import { useRequirements } from "@/lib/requirements"
import { useServices } from "@/lib/services"
import { useSettings } from "@/lib/use-settings"
import { useStorageEstimate } from "@/lib/use-storage-estimate"
import { wipeLocalData } from "@/lib/wipe-local-data"

const TABS = [
  { id: "speech", label: "Voice models", note: "Speech recognition and voice run on this device." },
  { id: "audio", label: "Audio", note: "Your microphone, and how Cue hears the other side of the call." },
  { id: "ai", label: "AI connection", note: "Your key is stored encrypted here and called directly from this browser." },
  { id: "privacy", label: "Privacy", note: "What stays here and what leaves." },
  { id: "appearance", label: "Appearance", note: "Theme, motion and how often cues appear." },
] as const

type TabId = (typeof TABS)[number]["id"]

const THEMES = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const

const MOTION = [
  { value: "system", label: "System" },
  { value: "on", label: "Reduce" },
  { value: "off", label: "Full" },
] as const

const DENSITY = [
  { value: "low", label: "Fewer" },
  { value: "normal", label: "Balanced" },
  { value: "high", label: "More" },
] as const

const FACTS = ["Audio never leaves this device.", "Only transcript text goes to your AI provider.", "Calls are stored locally."]

export function SettingsView() {
  const router = useRouter()
  const requested = useSearchParams().get("tab")
  const tab: TabId = TABS.some((t) => t.id === requested) ? (requested as TabId) : "speech"
  const { status } = useRequirements()

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-fluid-6 px-fluid-6 py-fluid-8">
      <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight">Settings</h1>
      <Tabs value={tab} onValueChange={(v) => router.replace(`/settings?tab=${v}`, { scroll: false })} className="gap-fluid-6">
        <div className="-mx-fluid-6 overflow-x-auto px-fluid-6 [scrollbar-width:none]">
          <TabsList variant="underline" aria-label="Settings sections" className="w-max min-w-full justify-start border-b border-border">
            {TABS.map((t) => (
              <TabsTab key={t.id} value={t.id} className="grow-0 px-fluid-3">
                {t.label}
              </TabsTab>
            ))}
          </TabsList>
        </div>
        {TABS.map((t) => (
          <TabsPanel key={t.id} value={t.id} className="flex flex-col gap-fluid-5">
            <div className="flex flex-col gap-1">
              <h2 className="font-display text-xl font-semibold tracking-tight">{t.label}</h2>
              <p className="text-sm text-muted-foreground">{t.note}</p>
              {t.id === "speech" && <RequirementState status={status.models} />}
              {t.id === "ai" && <RequirementState status={status.ai} />}
            </div>
            {t.id === "speech" && <SpeechPanel />}
            {t.id === "audio" && <AudioPanel />}
            {t.id === "ai" && (
              <>
                <AiConnectionForm />
                {status.ai.state === "done" && <BackLink />}
              </>
            )}
            {t.id === "privacy" && <PrivacyPanel />}
            {t.id === "appearance" && <AppearancePanel />}
          </TabsPanel>
        ))}
      </Tabs>
    </div>
  )
}

/** Where the person came from, when it is a path in this app. */
function BackLink() {
  const from = useSearchParams().get("from")
  if (!from) return null
  return (
    <Button className="self-start" render={<Link href={from.startsWith("/") && !from.startsWith("//") ? from : "/"} />}>
      Back
    </Button>
  )
}

function SpeechPanel() {
  const { settings, update } = useSettings()
  const { storedBytes } = useModels()
  const usage = useStorageEstimate(storedBytes)
  const pace = settings?.turnPace ?? "balanced"
  return (
    <div className="flex flex-col gap-fluid-4">
      <ModelsCard />
      <RowGroup>
        {usage ? (
          <KeyValueRow label="Storage" description={`Models ${formatBytes(storedBytes)}, calls and other data ${formatBytes(Math.max(0, usage - storedBytes))}.`}>
            <span className="font-mono text-sm tabular-nums">{formatBytes(usage)}</span>
          </KeyValueRow>
        ) : null}
        <KeyValueRow label="Turn pace" description={PACE.find((p) => p.value === pace)?.note}>
          <Segmented label="Turn pace" value={pace} options={PACE} onChange={(turnPace) => update({ turnPace })} />
        </KeyValueRow>
        <KeyValueRow label="Diagnostics" description="Check that speech recognition loads and runs in this browser.">
          <Button variant="outline" render={<Link href="/diagnostics" />}>
            Open
          </Button>
        </KeyValueRow>
      </RowGroup>
    </div>
  )
}

function AudioPanel() {
  const { settings, update } = useSettings()
  const shares = useShareOptions()
  return (
    <div className="flex flex-col gap-fluid-4">
      <RowGroup>
        <KeyValueRow
          label="Microphone"
          description="Used for your side of every call. You can also switch during a call."
          footer={settings && <DevicePicker value={settings.micDeviceId} label={settings.micLabel} onChange={update} meter />}
        />
      </RowGroup>
      <div className="flex flex-col gap-1">
        <h3 className="font-medium">Hearing the prospect</h3>
        <p className="text-sm text-muted-foreground text-pretty">Start or change a share any time, during the call too. What can carry audio depends on what you share.</p>
      </div>
      <RowGroup>
        {shares.map((o) => (
          <KeyValueRow key={o.surface} label={o.label} description={o.note} />
        ))}
      </RowGroup>
    </div>
  )
}

function PrivacyPanel() {
  const services = useServices()
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const usage = useStorageEstimate()

  async function deleteAll() {
    setDeleting(true)
    try {
      await wipeLocalData(services)
    } catch (e) {
      setDeleting(false)
      toastManager.add({ title: "Could not delete everything", description: e instanceof Error ? e.message : "Close other Cue tabs and try again.", type: "error" })
    }
  }

  return (
    <div className="flex flex-col gap-fluid-5">
      <ul className="flex flex-col gap-fluid-3">
        {FACTS.map((f) => (
          <li key={f} className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-fluid-3 text-pretty">
            <Check aria-hidden className="mt-0.5 size-5 text-muted-foreground" />
            {f}
          </li>
        ))}
      </ul>
      <RowGroup>
        {usage ? (
          <KeyValueRow label="Storage used" description="Calls, bots and models on this device.">
            <span className="font-mono text-sm tabular-nums">{formatBytes(usage)}</span>
          </KeyValueRow>
        ) : null}
        <KeyValueRow label="Delete all local data" description="Resets Cue on this browser to a fresh start.">
          <Dialog open={open} onOpenChange={(next) => !deleting && setOpen(next)}>
            <DialogTrigger render={<Button variant="destructive-outline" />}>Delete all local data</DialogTrigger>
            <DialogPopup>
              <DialogHeader>
                <DialogTitle>Delete all local data?</DialogTitle>
                <DialogDescription>
                  Cue goes back to a fresh start on this browser. This cannot be undone.
                </DialogDescription>
              </DialogHeader>
              <DialogPanel>
              <ul className="flex list-disc flex-col gap-fluid-1 pl-fluid-5 text-sm text-muted-foreground">
                <li>Saved calls and history</li>
                <li>Your bots and their documents</li>
                <li>Your API key</li>
                <li>Downloaded speech and voice models</li>
                <li>Preferences, theme and tips</li>
              </ul>
              </DialogPanel>
              <DialogFooter variant="bare">
                <DialogClose render={<Button variant="ghost" disabled={deleting} />}>Cancel</DialogClose>
                <Button variant="destructive" loading={deleting} onClick={deleteAll}>
                  {deleting ? "Deleting, please wait" : "Delete everything"}
                </Button>
              </DialogFooter>
            </DialogPopup>
          </Dialog>
        </KeyValueRow>
      </RowGroup>
    </div>
  )
}

function AppearancePanel() {
  const { settings, update } = useSettings()
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const pickTheme = (value: Settings["theme"]) => {
    setTheme(value)
    update({ theme: value })
  }
  const pickMotion = (value: Settings["reducedMotion"]) => {
    applyMotion(value)
    update({ reducedMotion: value })
  }

  return (
    <RowGroup>
      <KeyValueRow label="Theme">
        <Segmented label="Theme" value={(mounted && theme ? theme : "system") as Settings["theme"]} options={THEMES} onChange={pickTheme} />
      </KeyValueRow>
      <KeyValueRow label="Reduce motion" description="Turns off animations and transitions.">
        <Segmented label="Reduce motion" value={settings?.reducedMotion ?? "system"} options={MOTION} onChange={pickMotion} />
      </KeyValueRow>
      <KeyValueRow label="Cue density" description="How readily Cue shows a cue.">
        <Segmented label="Cue density" value={settings?.cueDensity ?? "normal"} options={DENSITY} onChange={(cueDensity) => update({ cueDensity })} />
      </KeyValueRow>
    </RowGroup>
  )
}
