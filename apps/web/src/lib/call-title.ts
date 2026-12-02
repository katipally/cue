import { type Bot, type BotRole, type CallMode, type CallRecord, DEFAULT_BOT_ID } from "@cue/shared"

const COACH_FOCUS: Record<string, string> = { [DEFAULT_BOT_ID]: "Discovery lesson", "coach-ray": "Objection drills", "coach-nora": "Closing practice" }

/** Calls saved before titles were meaningful read "Practice <date>" or "Call <date>". */
const LEGACY_TITLE = /^(Practice|Call) [\p{N}]/u

interface TitleInput {
  mode: CallMode
  account?: string
  botRole?: BotRole
  bot?: Pick<Bot, "id" | "name" | "role"> | null
}

export function callTitle({ mode, account, botRole, bot }: TitleInput): string {
  if (mode === "live") return account ? `Live call with ${account}` : "Live call"
  if ((bot?.role ?? botRole) === "coach") return bot ? `${COACH_FOCUS[bot.id] ?? "Coaching"} with ${bot.name}` : "Coaching session"
  return bot ? `Practice with ${bot.name}` : "Practice call"
}

export const displayTitle = (record: CallRecord, bot?: TitleInput["bot"]): string => (LEGACY_TITLE.test(record.title) ? callTitle({ ...record, bot }) : record.title)

export const modeLabel = (record: Pick<CallRecord, "mode" | "botRole">): string => (record.mode === "live" ? "Live call" : record.botRole === "coach" ? "Coach session" : "Practice")
