import { FRAME_MS } from '../types'
import { ECHO_GAIN, MIN_BURST_MS } from '../stt/gate'
import { VAD_OPTIONS } from '../stt/vad'
import { contentWords, isJunk } from '../turn/text'

export interface BargeIn {
  /** One 32 ms frame: Silero's speech probability, the prospect's output level 0..1 (the echo gate), and whether the prospect is audible. */
  frame(prob: number, outLevel: number, active: boolean): void
  /** The rep's latest STT partial or final text. */
  words(text: string): void
  /** The rep is mid-speech: a VAD-confirmed run is open. */
  speaking(): boolean
  reset(): void
}

export interface BargeInHandlers {
  duck(on: boolean): void
  cut(): void
}

// The frames are the denoised mic, and the bar is the transcriber's own: what it would not call speech cannot interrupt the prospect.
const BASE_THRESHOLD = VAD_OPTIONS.positiveSpeechThreshold
const MAX_THRESHOLD = 0.95
// A noisy room lifts the bar by half of its typical speech probability; the prospect's own voice lifts it further.
const FLOOR_GAIN = 0.5
const FLOOR_RISE = 0.02
const FLOOR_FALL = 0.2
// Brief dips inside a word do not end a run.
const GAP_MS = 160
const DUCK_AFTER_MS = 250
const UNDUCK_NO_WORDS_MS = 700
const CUT_AFTER_MS = 1200
const CUT_WORDS = 2
// STT trails the voice, so words that land just after a run still belong to it.
const WORDS_GRACE_MS = 500

/**
 * Decides when the rep's voice should soften or stop the prospect. Time is counted in frames, so it is
 * exact and testable. O(1) per frame.
 */
export function createBargeIn({ duck, cut }: BargeInHandlers): BargeIn {
  let clock = 0
  let floor = 0
  let runMs = 0
  let gapMs = 0
  let runEndedAt = -Infinity
  let ducked = false
  let duckedAt = 0
  let gaveUp = false
  let cutDone = false
  let heardWords = false
  let backchannel = false
  let active = false

  const setDuck = (on: boolean) => {
    if (on === ducked) return
    ducked = on
    duckedAt = clock
    duck(on)
  }

  const hardCut = () => {
    if (cutDone || !active) return
    cutDone = true
    setDuck(false)
    cut()
  }

  function endRun() {
    setDuck(false)
    runEndedAt = clock
    runMs = gapMs = 0
    gaveUp = cutDone = heardWords = backchannel = false
  }

  return {
    frame(prob, outLevel, isActive) {
      clock += FRAME_MS
      active = isActive
      const threshold = Math.min(MAX_THRESHOLD, BASE_THRESHOLD + FLOOR_GAIN * floor + ECHO_GAIN * outLevel)
      if (prob >= threshold) {
        if (runMs > 0) runMs += gapMs
        runMs += FRAME_MS
        gapMs = 0
      } else {
        if (runMs === 0) floor += (prob - floor) * (prob > floor ? FLOOR_RISE : FLOOR_FALL)
        else if ((gapMs += FRAME_MS) > GAP_MS) endRun()
      }
      if (!active) return setDuck(false)
      if (runMs === 0) return
      if (runMs >= CUT_AFTER_MS && !backchannel) return hardCut()
      if (runMs >= DUCK_AFTER_MS && !gaveUp) setDuck(true)
      if (ducked && !heardWords && clock - duckedAt >= UNDUCK_NO_WORDS_MS) {
        setDuck(false)
        gaveUp = true
      }
    },
    words(text) {
      const voiced = runMs >= MIN_BURST_MS || clock - runEndedAt < WORDS_GRACE_MS
      if (!voiced || isJunk(text)) return
      heardWords = true
      const content = contentWords(text)
      backchannel = content === 0
      if (content >= CUT_WORDS) hardCut()
    },
    speaking: () => runMs > 0,
    reset: endRun,
  }
}
