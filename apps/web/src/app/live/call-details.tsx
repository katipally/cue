"use client"

import type { CallSession, CallType, LatencySeries, SessionState } from "@cue/core"
import { useCallSession } from "@cue/core/react"
import { methodologyItems } from "@cue/core/session"
import { LATENCY_STAGES, METHODOLOGY_LABELS } from "@cue/shared"
import { cn, Meter, MeterIndicator, MeterTrack, Tabs, TabsList, TabsPanel, TabsTab } from "@cue/ui"
import { Check } from "lucide-react"
import { LatencyPill } from "@/components/latency-pill"
import { formatClock } from "./clock"

const STAGE_LABEL = { vad: "Speech end", stt: "Transcription", trigger: "Trigger", llmFirstToken: "First token", total: "Total" } as const
const OTHER_SIDE: Record<CallType, string> = { live: "Prospect", buyer: "Buyer", coach: "Coach" }
const SCORES = [1, 2, 3, 4, 5]
const MAX_SCORE = SCORES.length
const SPARK_SAMPLES = 30

const selType = (s: SessionState) => s.callType
const selMeddpicc = (s: SessionState) => s.meddpicc
const selMethodology = (s: SessionState) => s.methodology
const selLesson = (s: SessionState) => s.lesson
const selLatency = (s: SessionState) => s.latency
const selReply = (s: SessionState) => s.replyLatency
const selStt = (s: SessionState) => s.sttLatency
const selTalk = (s: SessionState) => s.talk
const selRatio = (s: SessionState) => s.talkRatio
const selRepSpeaking = (s: SessionState) => !!s.partials.rep || s.levels.rep > 0.12
const selOtherSpeaking = (s: SessionState) => !!s.partials.prospect || s.levels.prospect > 0.12

const rowClass = "flex min-h-11 items-center gap-fluid-3 border-t border-border text-sm"
const mono = "font-mono tabular-nums"

function scrollToLine(segmentId: string) {
  const line = Array.from(document.querySelectorAll<HTMLElement>("[data-segment-id]")).find((el) => el.dataset.segmentId === segmentId)
  line?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
}

function Playbook({ session }: { session: CallSession }) {
  const coverage = useCallSession(session, selMeddpicc)
  const methodology = useCallSession(session, selMethodology)
  const items = methodologyItems(methodology)
  const done = items.filter((i) => coverage[i.key]?.covered).length
  return (
    <div className="flex flex-col gap-fluid-3">
      <p className="flex items-baseline justify-between gap-fluid-3 text-sm text-muted-foreground">
        {METHODOLOGY_LABELS[methodology]}
        <span>
          <span className={mono}>{done}</span> of <span className={mono}>{items.length}</span> covered
        </span>
      </p>
      {!done && <p className="text-sm text-muted-foreground text-pretty">Nothing covered yet. Each item checks off when it comes up in the conversation.</p>}
      <ul>
        {items.map(({ key, label }) => {
          const item = coverage[key]
          if (!item?.covered)
            return (
              <li key={key} className={cn(rowClass, "text-muted-foreground")}>
                <span aria-hidden className="mx-1.5 size-1 shrink-0 rounded-full bg-border" />
                {label}
              </li>
            )
          const body = (
            <>
              <span className="flex items-center gap-fluid-3">
                <Check role="img" aria-label="Covered" className="size-4 shrink-0 text-success" />
                <span className="flex-1 font-medium">{label}</span>
                {item.t !== undefined && <span className={cn(mono, "text-xs text-muted-foreground")}>{formatClock(item.t)}</span>}
              </span>
              {item.evidence && <span className="line-clamp-2 ps-7 text-muted-foreground text-pretty">{item.evidence}</span>}
            </>
          )
          return (
            <li key={key} className="border-t border-border text-sm">
              {item.segmentId ? (
                <button
                  type="button"
                  onClick={() => scrollToLine(item.segmentId!)}
                  className="flex w-full flex-col gap-1 rounded-md py-fluid-2 text-start outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {body}
                </button>
              ) : (
                <div className="flex flex-col gap-1 py-fluid-2">{body}</div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function ScoreDots({ score }: { score: number }) {
  return (
    <span role="img" aria-label={`Score ${score} of ${MAX_SCORE}`} className="flex gap-1">
      {SCORES.map((n) => (
        <span key={n} className={cn("size-2 rounded-full", n <= score ? "bg-foreground" : "bg-border")} />
      ))}
    </span>
  )
}

function Lesson({ session, botName }: { session: CallSession; botName?: string }) {
  const lesson = useCallSession(session, selLesson)
  const drills = (lesson?.scores ?? []).map((score, i) => ({ n: i + 1, score }))
  const average = drills.length ? drills.reduce((sum, d) => sum + d.score, 0) / drills.length : 0
  return (
    <div className="flex flex-col gap-fluid-3">
      {lesson?.concept && (
        <p className="flex flex-col gap-1 text-sm text-muted-foreground">
          Current concept
          <span className="text-base font-medium text-foreground text-pretty">{lesson.concept}</span>
        </p>
      )}
      {drills.length ? (
        <>
          <p className="flex items-baseline justify-between gap-fluid-3 text-sm text-muted-foreground">
            <span>
              <span className={mono}>{lesson?.drills ?? drills.length}</span> drills done
            </span>
            <span>
              Average <span className={mono}>{average.toFixed(1)}</span> of <span className={mono}>{MAX_SCORE}</span>
            </span>
          </p>
          <ol>
            {drills.map(({ n, score }) => (
              <li key={n} className={cn(rowClass, "flex-wrap py-fluid-2")}>
                <span className="font-medium">Drill {n}</span>
                <span className="flex flex-1 items-center justify-end gap-fluid-2">
                  <ScoreDots score={score} />
                  <span className={cn(mono, "w-3 text-end text-muted-foreground")}>{score}</span>
                </span>
                {n === drills.length && lesson?.feedback && <span className="basis-full text-muted-foreground text-pretty">{lesson.feedback}</span>}
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="text-muted-foreground text-pretty">No drills yet. {botName ?? "Your coach"} will start one shortly.</p>
      )}
      {!!lesson?.skills.length && (
        <div className="flex flex-col gap-fluid-2 text-sm text-muted-foreground">
          Skills touched
          <ul className="flex flex-wrap gap-fluid-2">
            {lesson.skills.map((skill) => (
              <li key={skill} className="rounded-full border border-border px-2 py-0.5 text-xs text-foreground">
                {skill}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function Sparkline({ samples, label }: { samples: number[]; label: string }) {
  if (samples.length < 2) return null
  const max = Math.max(...samples) || 1
  const points = samples.map((v, i) => `${(i / (samples.length - 1)) * 100},${23 - (v / max) * 22}`).join(" ")
  return (
    <svg role="img" aria-label={label} viewBox="0 0 100 24" preserveAspectRatio="none" className="h-8 w-full text-muted-foreground">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function SeriesBlock({ title, series }: { title: string; series: LatencySeries }) {
  const recent = series.samples.slice(-SPARK_SAMPLES)
  return (
    <section className="flex flex-col gap-fluid-2">
      <p className="flex items-center justify-between gap-fluid-3 text-sm text-muted-foreground">
        {title}
        <LatencyPill ms={series.p50} />
      </p>
      <Sparkline samples={recent} label={`Last ${recent.length} ${title.toLowerCase()} samples, newest ${Math.round(recent.at(-1)!)} milliseconds`} />
      <p className={cn(mono, "text-xs text-muted-foreground")}>
        p50 {Math.round(series.p50)} ms, p95 {Math.round(series.p95)} ms, {series.samples.length} {series.samples.length === 1 ? "sample" : "samples"}
      </p>
    </section>
  )
}

function CueStages({ session }: { session: CallSession }) {
  const latency = useCallSession(session, selLatency)
  return (
    <section className="flex flex-col gap-fluid-2">
      <p className="flex items-center justify-between gap-fluid-3 text-sm text-muted-foreground">
        Speech end to cue
        <LatencyPill ms={latency.total.p50} />
      </p>
      <ul>
        {LATENCY_STAGES.filter((stage) => latency[stage].samples.length).map((stage) => (
          <li key={stage} className={cn(rowClass, "justify-between")}>
            <span className="font-medium">{STAGE_LABEL[stage]}</span>
            <span className={cn(mono, "text-xs text-muted-foreground")}>
              p50 {Math.round(latency[stage].p50)} ms, p95 {Math.round(latency[stage].p95)} ms
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Latency({ session, type }: { session: CallSession; type: CallType }) {
  const cues = useCallSession(session, selLatency).total.samples.length > 0 && type !== "coach"
  const reply = useCallSession(session, selReply)
  const stt = useCallSession(session, selStt)
  const showReply = type !== "live" && reply.samples.length > 0
  const showStt = type === "coach" && stt.samples.length > 0
  if (!cues && !showReply && !showStt) {
    return <p className="text-muted-foreground text-pretty">{type === "live" ? "Latency shows up after the first cue." : "Latency shows up after the first reply."}</p>
  }
  return (
    <div className="flex flex-col gap-fluid-4">
      {showReply && <SeriesBlock title="Reply time" series={reply} />}
      {showStt && <SeriesBlock title="Transcript ready" series={stt} />}
      {cues && <CueStages session={session} />}
    </div>
  )
}

function Talk({ session, type }: { session: CallSession; type: CallType }) {
  const talk = useCallSession(session, selTalk)
  const ratio = useCallSession(session, selRatio)
  const rep = useCallSession(session, selRepSpeaking)
  const other = useCallSession(session, selOtherSpeaking)
  const you = Math.round(ratio * 100)
  const spoke = talk.repMs + talk.prospectMs > 0
  const side = OTHER_SIDE[type]
  return (
    <div className="flex flex-col gap-fluid-3">
      {spoke ? (
        <Meter value={you} aria-label="Your share of talk time">
          <p className="flex items-baseline justify-between gap-fluid-3 text-sm text-muted-foreground">
            Talk ratio
            <span>
              You <span className={mono}>{you}%</span>, {side.toLowerCase()} <span className={mono}>{100 - you}%</span>
            </span>
          </p>
          <MeterTrack className="h-1.5 rounded-full">
            <MeterIndicator className="bg-foreground" />
          </MeterTrack>
        </Meter>
      ) : (
        <p className="text-sm text-muted-foreground text-pretty">Talk time shows up once someone has spoken.</p>
      )}
      <ul>
        {[
          { name: "You", speaking: rep, ms: talk.repMs },
          { name: side, speaking: other, ms: talk.prospectMs },
        ].map(({ name, speaking, ms }) => (
          <li key={name} className={rowClass}>
            <span aria-hidden className={cn("ds-dot size-2", speaking && "ds-dot--live")} />
            <span className="font-medium">{name}</span>
            <span className="flex-1 text-muted-foreground">{speaking ? "Speaking" : "Listening"}</span>
            <span className={cn(mono, "text-muted-foreground")}>{formatClock(ms)}</span>
          </li>
        ))}
      </ul>
      {spoke && (
        <dl>
          {[
            { label: "Longest turn", value: formatClock(talk.longestRepTurnMs) },
            { label: "Pace", value: talk.wordsPerMinute ? `${Math.round(talk.wordsPerMinute)} wpm` : null },
            { label: "Questions asked", value: String(talk.questions) },
          ].map(({ label, value }) => (
            <div key={label} className={cn(rowClass, "justify-between")}>
              <dt className="font-medium">{label}</dt>
              <dd className={cn(value ? mono : "text-muted-foreground")}>{value ?? "Needs a few more seconds of speech"}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

export function CallDetails({ session, botName }: { session: CallSession; botName?: string }) {
  const type = useCallSession(session, selType)
  const coach = type === "coach"
  return (
    <Tabs defaultValue={coach ? "lesson" : "playbook"}>
      <TabsList variant="underline" className="w-full justify-start">
        <TabsTab value={coach ? "lesson" : "playbook"}>{coach ? "Lesson" : "Playbook"}</TabsTab>
        <TabsTab value="latency">Latency</TabsTab>
        <TabsTab value="talk">Talk</TabsTab>
      </TabsList>
      <TabsPanel value={coach ? "lesson" : "playbook"} className="pt-fluid-3">
        {coach ? <Lesson session={session} botName={botName} /> : <Playbook session={session} />}
      </TabsPanel>
      <TabsPanel value="latency" className="pt-fluid-3">
        <Latency session={session} type={type} />
      </TabsPanel>
      <TabsPanel value="talk" className="pt-fluid-3">
        <Talk session={session} type={type} />
      </TabsPanel>
    </Tabs>
  )
}
