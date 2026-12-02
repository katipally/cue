"use client"

import { defaultModel, PROVIDER_CATALOG } from "@cue/core"
import { PROVIDER_IDS, type ProviderId } from "@cue/shared"
import { Button, Input, Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "@cue/ui"
import { Check, Lock } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { announceKeyChange } from "@/lib/requirements"
import { type ConnectionErrorReason, type ConnectionResult, useServices } from "@/lib/services"
import { useSettings } from "@/lib/use-settings"
import { KeyValueRow, RowGroup } from "./key-value-row"
import { Segmented } from "./segmented"

const KEY_HINT: Record<ProviderId, string> = { anthropic: "sk-ant-...", openai: "sk-...", groq: "gsk_..." }

const PROVIDER_OPTIONS = PROVIDER_IDS.map((id) => ({ value: id, label: PROVIDER_CATALOG[id].name }))

const FRIENDLY: Record<ConnectionErrorReason, string> = {
  invalid_key: "That key was rejected. Check it and try again.",
  model_not_found: "That model is not available for this key. Pick another one.",
  rate_limited: "The provider is rate limiting this key. Wait a moment and retry.",
  network: "Could not reach the provider. Check your connection.",
  other: "The test failed.",
}

type Phase = { name: "idle" } | { name: "empty" } | { name: "testing" } | { name: "done"; result: ConnectionResult } | { name: "save_failed" }

const mask = (key: string) => `${key.slice(0, 3)}...${key.slice(-4)}`

/** Provider, key and model, with a connection test. The key is stored only after a test succeeds. */
export function AiConnectionForm() {
  const { store, testConnection } = useServices()
  const { settings, update } = useSettings()
  const [draft, setDraft] = useState("")
  const [savedKey, setSaved] = useState<{ provider: ProviderId; key: string | null } | null>(null)
  const [phase, setPhase] = useState<Phase>({ name: "idle" })
  // Bumped whenever the form changes under a running test, so that test's result is dropped.
  const attempt = useRef(0)
  const keyId = useId()
  const modelLabelId = useId()

  const provider = settings?.provider ?? "anthropic"
  const model = settings?.model || defaultModel(provider)
  const saved = savedKey?.provider === provider ? savedKey.key : null

  useEffect(() => {
    let live = true
    store.getApiKey(provider).then(
      (key) => live && setSaved({ provider, key }),
      () => live && setSaved({ provider, key: null }),
    )
    return () => {
      live = false
    }
  }, [store, provider])

  if (!settings) return null

  const models = [...PROVIDER_CATALOG[provider].models]
  if (model && !models.includes(model)) models.push(model)
  const items = models.map((id, i) => ({ value: id, label: i === 0 ? `${id} (recommended)` : id }))

  const reset = () => {
    attempt.current++
    setPhase({ name: "idle" })
  }

  async function test() {
    const key = draft.trim() || saved
    if (!key) return setPhase({ name: "empty" })
    const mine = ++attempt.current
    setPhase({ name: "testing" })
    const result = await testConnection(provider, model, key)
    if (mine !== attempt.current) return
    if (result.ok) {
      try {
        await store.setApiKey(provider, key)
      } catch {
        if (mine === attempt.current) setPhase({ name: "save_failed" })
        return
      }
      if (mine !== attempt.current) return
      setSaved({ provider, key })
      announceKeyChange(store)
      setDraft("")
    }
    setPhase({ name: "done", result })
  }

  const status =
    phase.name === "testing"
      ? "Testing"
      : phase.name === "empty"
        ? "Paste a key to test it."
        : phase.name === "save_failed"
          ? "The key works but could not be saved in this browser. Check that storage is allowed and try again."
          : phase.name === "done" && !phase.result.ok
            ? `${FRIENDLY[phase.result.reason]}${phase.result.reason === "other" && phase.result.message ? ` ${phase.result.message}` : ""}`
            : null

  return (
    <RowGroup>
      <KeyValueRow label="Provider">
        <Segmented
          label="Provider"
          value={provider}
          options={PROVIDER_OPTIONS}
          onChange={(p) => {
            reset()
            setDraft("")
            update({ provider: p, model: defaultModel(p) })
          }}
        />
      </KeyValueRow>
      <KeyValueRow
        label="API key"
        htmlFor={keyId}
        description={
          <span className="inline-flex items-start gap-1.5">
            <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            Stored encrypted on this device. Never sent to us.
          </span>
        }
      >
        <Input
          id={keyId}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          placeholder={saved ? `Saved ${mask(saved)}. Paste a new key to replace it.` : KEY_HINT[provider]}
          onChange={(e) => {
            setDraft(e.target.value)
            reset()
          }}
          className="w-[min(100%,22rem)] font-mono"
        />
      </KeyValueRow>
      <KeyValueRow label={<span id={modelLabelId}>Model</span>}>
        <Select
          value={model}
          items={items}
          onValueChange={(v) => {
            if (typeof v !== "string") return
            reset()
            update({ model: v })
          }}
        >
          <SelectTrigger aria-labelledby={modelLabelId} className="w-[min(100%,22rem)]">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            {items.map((i) => (
              <SelectItem key={i.value} value={i.value}>
                {i.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </KeyValueRow>
      <KeyValueRow
        label="Connection"
        description={
          <span role="status" className="block">
            {phase.name === "done" && phase.result.ok ? (
              <span className="inline-flex items-center gap-1.5 text-foreground">
                <Check aria-hidden className="size-4 text-success" />
                Connected. First token in <span className="font-mono tabular-nums">{Math.round(phase.result.firstTokenMs)} ms</span>
              </span>
            ) : (
              (status ?? "Sends one tiny request to check the key and model.")
            )}
          </span>
        }
      >
        <Button variant="outline" loading={phase.name === "testing"} onClick={test}>
          Test connection
        </Button>
      </KeyValueRow>
    </RowGroup>
  )
}
