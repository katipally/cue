import type { CallSession } from "@cue/core"
import type { Cue, CueStatus } from "@cue/shared"
import { useEffect, useRef, useState } from "react"

const CONFIRM_MS = 450
const EXIT_MS = 150

/** Keeps a resolved cue on screen just long enough to leave: a short confirmation when speech delivered it, none when a click did. */
export function useLeavingCue(session: CallSession, cue: Cue | null) {
  const [leaving, setLeaving] = useState<{ cue: Cue; status: CueStatus; confirm: boolean } | null>(null)
  const shown = useRef(cue)
  const clicked = useRef(false)
  const seq = cue?.seq

  useEffect(() => {
    const gone = shown.current
    shown.current = cue
    if (!gone || gone.seq === seq) return
    const status = session.getState().cueStatus[gone.seq]
    if (!status || status === "open") return
    setLeaving({ cue: gone, status, confirm: status === "used" && !clicked.current })
    clicked.current = false
  }, [cue, seq, session])

  useEffect(() => {
    if (!leaving) return
    const timer = setTimeout(() => setLeaving(null), leaving.confirm ? CONFIRM_MS + EXIT_MS : EXIT_MS)
    return () => clearTimeout(timer)
  }, [leaving])

  return { leaving, markClicked: () => void (clicked.current = true) }
}
