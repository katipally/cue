import type { Speaker } from '@cue/shared'
import type { IngestSegment } from '../types'

const TURNS: [Speaker, string][] = [
  ['rep', "Hi Dana, thanks for making time. I know you run dispatch ops at Acme Logistics, so I'd love to start with how a normal day looks."],
  ['prospect', "Sure. We run about 220 trucks out of two depots with 14 dispatchers, and honestly most of their day is rebuilding routes in spreadsheets when something changes."],
  ['rep', 'That sounds painful. How often does something change on a typical day?'],
  ['prospect', 'Constantly. A late pickup, a breakdown, a customer moving a window. We lose about three hours per dispatcher every day and deliveries run late.'],
  ['rep', 'Got it. What have you looked at so far to fix that?'],
  ['prospect', 'A few options. Flexport demoed their platform last month and it looked polished.'],
  ['rep', 'Good to know. What stood out in the demo, and what felt missing?'],
  ['prospect', "Their tracking was nice, but I'm not sure it handles re-planning the way my team needs."],
  ['rep', 'That is the exact gap we focus on. Our auto-assignment re-plans routes in seconds when a truck breaks down.'],
  ['prospect', "Okay. Does it integrate with SAP? We're on ECC and that's a hard requirement."],
  ['rep', 'Yes, we have a certified SAP connector for ECC and S/4HANA that syncs orders and shipments both ways.'],
  ['prospect', 'Good. What does something like that cost? Pricing is usually where these projects stall for us.'],
  ['rep', 'Plans start at fourteen dollars per vehicle per month, and the SAP connector sits in the Scale plan at nineteen.'],
  ['prospect', "Nineteen per truck is too expensive. Flexport's quote was cheaper, and our budget is tight this year."],
  ['rep', 'Totally fair. Do you remember what their quote included for SAP and implementation?'],
  ['prospect', "I don't remember the details. I'd have to check."],
  ['rep', 'Worth checking. We could also run a sixty day pilot on thirty trucks so you see the savings before committing to anything.'],
  ['prospect', 'A pilot could work. We want to go live in Q2, so what would the timeline look like?'],
  ['rep', 'About six to eight weeks for the SAP connector, so a Q2 go-live is realistic if we start the pilot soon.'],
  ['prospect', 'Great. Send me a proposal and let us plan next steps.'],
  ['rep', 'Will do, I will send it this afternoon with the pilot scope and the SAP rollout plan.'],
  ['prospect', 'Sounds good, thanks. I appreciate you being so thorough.'],
  ['rep', 'Before we wrap, who else at Acme would weigh in on a purchase like this?'],
  ['prospect', "Good question. I'd need to find that out and get back to you."],
]

const WORDS_PER_SEC = 2.2
const GAP_MS = 700

let cursor = 1500
/** Timings derive from word counts so the call plays at a natural pace. tStart/tEnd are ms from call start. */
export const callSegments: IngestSegment[] = TURNS.map(([speaker, text], i) => {
  const tStart = cursor
  const tEnd = tStart + Math.round((text.split(/\s+/).length / WORDS_PER_SEC) * 1000)
  cursor = tEnd + GAP_MS
  return { id: `s${i + 1}`, seq: i + 1, speaker, text, isFinal: true, tStart, tEnd, vadMs: 20 + ((i * 13) % 30), sttMs: 160 + ((i * 37) % 140) }
})
