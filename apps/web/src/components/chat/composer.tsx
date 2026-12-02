"use client"

import { Button, Input } from "@cue/ui"
import { SendHorizontal } from "lucide-react"
import { useState } from "react"
import { Waveform } from "../waveform"

export type MicStatus = "listening" | "speaking" | "muted" | "paused"

const STATUS_LABEL = { listening: "Listening…", speaking: "Speaking", muted: "Muted", paused: "Paused" } as const

interface ComposerProps {
  status: MicStatus
  /** Read every frame by the waveform; never needs to re-render this component. */
  getLevel: () => number
  onSend: (text: string) => void
}

/** Mic state and a text box that sends a typed turn when speaking is not an option. */
export function Composer({ status, getLevel, onSend }: ComposerProps) {
  const [text, setText] = useState("")
  const ready = text.trim() !== ""

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!ready) return
    onSend(text)
    setText("")
  }

  return (
    <div className="flex flex-wrap items-center gap-x-fluid-4 gap-y-fluid-2 border-t border-border px-fluid-3 pt-fluid-3">
      <div className="flex min-w-0 flex-[1_1_14rem] items-center gap-fluid-3">
        <Waveform getLevel={getLevel} active={status === "speaking"} label="Microphone level" className="h-8 min-w-0 flex-1" />
        <span role="status" className="w-[10ch] shrink-0 text-sm text-muted-foreground">
          {STATUS_LABEL[status]}
        </span>
      </div>
      <form onSubmit={submit} className="flex min-w-0 flex-[2_1_16rem] items-center gap-fluid-2">
        <Input value={text} onChange={(e) => setText(e.target.value)} aria-label="Type instead" placeholder="Type instead" autoComplete="off" enterKeyHint="send" />
        <Button type="submit" size="icon" disabled={!ready} aria-label="Send">
          <SendHorizontal />
        </Button>
      </form>
    </div>
  )
}
