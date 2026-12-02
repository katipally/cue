import { type DisplaySurface, NoTabAudioError, type SessionErrorCode } from "@cue/core"
import { Button } from "@cue/ui"
import { CloudOff, KeyRound, type LucideIcon, MicOff, MonitorX } from "lucide-react"
import Link from "next/link"
import type { ReactNode } from "react"
import { EmptyState } from "@/components/empty-state"
import { connectHref } from "@/lib/requirements"

const COPY: Record<SessionErrorCode, { icon: LucideIcon; title: string; description: string }> = {
  "mic-denied": {
    icon: MicOff,
    title: "The microphone is blocked",
    description: "Allow microphone access for this site from the icon in the address bar, then try again. Nothing is recorded or uploaded.",
  },
  "no-tab-audio": {
    icon: MonitorX,
    title: "No tab audio was shared",
    description: "When the browser asks what to share, choose the tab with your call and tick Share tab audio. Then try again.",
  },
  "stt-load-failed": {
    icon: CloudOff,
    title: "The speech model did not load",
    description: "Check your connection and try again. After the first download the model stays on this device, so later calls work offline.",
  },
  "llm-auth": {
    icon: KeyRound,
    title: "The model key was rejected",
    description: "Check the key in Settings. It is only sent to the provider you chose.",
  },
  "save-failed": {
    icon: CloudOff,
    title: "The call could not be saved",
    description: "Your device may be out of storage. Free some space and try again.",
  },
}

export function SessionError({ code, surface, onRetry, extra, from }: { code: SessionErrorCode; surface?: DisplaySurface; onRetry: () => void; extra?: ReactNode; from?: string }) {
  const { icon, title, description: fallback } = COPY[code]
  const description = code === "no-tab-audio" && surface ? new NoTabAudioError(surface).message : fallback
  return (
    <EmptyState
      icon={icon}
      title={title}
      description={description}
      action={
        <div className="flex flex-wrap gap-fluid-2">
          <Button onClick={onRetry}>Try again</Button>
          <Button variant="outline" render={<Link href="/" />}>Back to bots</Button>
          {code === "llm-auth" && <Button variant="outline" render={<Link href={connectHref(from)} />}>Open settings</Button>}
          {extra}
        </div>
      }
    />
  )
}
