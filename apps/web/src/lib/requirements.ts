"use client"

import { defaultModel, PROVIDER_CATALOG, type Store } from "@cue/core"
import type { ProviderId } from "@cue/shared"
import { Download, KeyRound } from "lucide-react"
import { useEffect, useState } from "react"
import { type ModelsSnapshot, mb, useModels } from "./models"
import { useServices } from "./services"
import { useSettings } from "./use-settings"

/** The two things a call cannot start without. Every screen names them, and shows their state, the same way. */
export const REQUIREMENT = {
  models: { label: "Install voice models", icon: Download },
  ai: { label: "Connect your AI", icon: KeyRound },
} as const

/** Settings opens on the AI connection and offers a way back to `from`. */
export const connectHref = (from = "/") => `/settings?tab=ai&from=${encodeURIComponent(from)}`

export type RequirementId = keyof typeof REQUIREMENT

export interface RequirementStatus {
  state: "checking" | "todo" | "busy" | "done"
  text: string
}

type ModelsProgress = Pick<ModelsSnapshot, "phase" | "totalBytes" | "loadedBytes">

export const installPercent = ({ phase, totalBytes, loadedBytes }: ModelsProgress) => (phase === "verifying" ? 100 : totalBytes ? Math.round((100 * loadedBytes) / totalBytes) : 0)

export function modelsStatus(m: ModelsProgress & Pick<ModelsSnapshot, "callReady" | "storedBytes">): RequirementStatus {
  if (m.phase === "checking") return { state: "checking", text: "Checking" }
  if (m.phase === "downloading" || m.phase === "verifying") return { state: "busy", text: `Installing ${installPercent(m)}%` }
  if (m.callReady) return { state: "done", text: `Installed (${mb(m.storedBytes)})` }
  return { state: "todo", text: "Not installed" }
}

export interface AiConnection {
  loaded: boolean
  connected: boolean
  provider: ProviderId
  model: string
}

export function aiStatus({ loaded, connected, provider, model }: AiConnection): RequirementStatus {
  if (!loaded) return { state: "checking", text: "Checking" }
  return connected ? { state: "done", text: `Connected (${PROVIDER_CATALOG[provider].name}, ${model})` } : { state: "todo", text: "Not connected" }
}

const keyListeners = new WeakMap<Store, Set<() => void>>()

/** The key form calls this after it saves, so every screen showing the connection updates. */
export function announceKeyChange(store: Store) {
  for (const l of keyListeners.get(store) ?? []) l()
}

/** Whether a key is saved for the chosen provider. A key is saved only after a test passes, so a saved key means connected. */
export function useAiConnection(): AiConnection {
  const { store } = useServices()
  const { settings } = useSettings()
  const [saved, setSaved] = useState<{ provider: ProviderId; connected: boolean } | null>(null)
  const [version, setVersion] = useState(0)
  const provider = settings?.provider ?? "anthropic"

  useEffect(() => {
    const listeners = keyListeners.get(store) ?? new Set()
    keyListeners.set(store, listeners)
    const bump = () => setVersion((v) => v + 1)
    listeners.add(bump)
    return () => void listeners.delete(bump)
  }, [store])

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` re-reads the key after the form saves one
  useEffect(() => {
    let live = true
    store.getApiKey(provider).then(
      (key) => live && setSaved({ provider, connected: !!key }),
      () => live && setSaved({ provider, connected: false }),
    )
    return () => {
      live = false
    }
  }, [store, provider, version])

  const loaded = !!settings && saved?.provider === provider
  return { loaded, connected: loaded && !!saved?.connected, provider, model: settings?.model || defaultModel(provider) }
}

export function useRequirements() {
  const models = useModels()
  const ai = useAiConnection()
  const status = { models: modelsStatus(models), ai: aiStatus(ai) }
  return { models, ai, status, ready: status.models.state === "done" && status.ai.state === "done" }
}
