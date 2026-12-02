"use client"

import type { LearningReport } from "@cue/shared"
import { Button } from "@cue/ui"
import Link from "next/link"

const SCORES = [1, 2, 3, 4, 5]

export const averageScore = (drills: LearningReport["drills"]) => (drills.length ? drills.reduce((sum, d) => sum + d.score, 0) / drills.length : null)

function ScoreDots({ score }: { score: number }) {
  return (
    <span role="img" aria-label={`${score} out of 5`} className="inline-flex shrink-0 gap-1">
      {SCORES.map((n) => (
        <span key={n} aria-hidden className={n <= score ? "size-2 rounded-full bg-accent" : "size-2 rounded-full border border-border-strong"} />
      ))}
    </span>
  )
}

const Heading = ({ children }: { children: string }) => <h2 className="font-display text-lg font-semibold tracking-tight">{children}</h2>

const verdict = (average: number) =>
  average >= 4.5 ? "Excellent session. Hold this standard." : average >= 3.5 ? "Solid work, with a few habits to sharpen." : average >= 2.5 ? "A decent start. The fixes below will move the needle." : "Early days. Run this lesson again while it is fresh."

/** The score line and the best and weakest drills, so the page opens on the answer. */
function Overall({ drills }: { drills: LearningReport["drills"] }) {
  const average = drills.reduce((sum, d) => sum + d.score, 0) / drills.length
  const best = drills.reduce((a, d) => (d.score > a.score ? d : a), drills[0]!)
  const worst = drills.reduce((a, d) => (d.score < a.score ? d : a), drills[0]!)
  return (
    <section aria-label="Overall" className="flex flex-wrap items-center gap-x-fluid-8 gap-y-fluid-4 rounded-xl border border-border bg-surface p-fluid-6">
      <div className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">Overall score</p>
        <p className="font-display text-5xl font-semibold leading-none tracking-tight tabular-nums">
          {average.toFixed(1)}
          <span className="ms-1 text-lg font-medium text-muted-foreground">/ 5</span>
        </p>
      </div>
      <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-1">
        <p className="font-medium text-pretty">{verdict(average)}</p>
        <p className="text-sm text-muted-foreground text-pretty [overflow-wrap:anywhere]">
          {drills.length} {drills.length === 1 ? "drill" : "drills"} run
          {best.score > worst.score && `. Strongest on ${best.skill}, most room in ${worst.skill}.`}
        </p>
      </div>
    </section>
  )
}

export function LearningReportView({ report, botId }: { report: LearningReport; botId?: string }) {
  const lessonHref = `/live?mode=practice${botId ? `&bot=${encodeURIComponent(botId)}` : ""}`
  return (
    <div className="flex min-w-0 flex-col gap-fluid-8">
      {report.drills.length > 0 && <Overall drills={report.drills} />}

      {report.skills.length > 0 && (
        <section aria-label="Skills practiced" className="flex flex-col gap-fluid-3">
          <Heading>Skills practiced</Heading>
          <ul className="flex flex-wrap gap-fluid-2">
            {report.skills.map((skill) => (
              <li key={skill} className="rounded-full border border-border bg-surface-sunken px-fluid-3 py-1 text-sm [overflow-wrap:anywhere]">
                {skill}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Drills" className="flex flex-col gap-fluid-3">
        <Heading>Drills</Heading>
        {report.drills.length === 0 ? (
          <p className="text-muted-foreground">The coach did not run any drills in this session.</p>
        ) : (
          <ul>
            {report.drills.map((d, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: drills repeat skills and are never reordered
              <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-fluid-4 gap-y-1 border-b border-border py-fluid-3">
                <span className="min-w-0 flex-[1_1_14rem]">
                  <span className="font-medium [overflow-wrap:anywhere]">{d.skill}</span>
                  <span className="block text-sm text-muted-foreground text-pretty [overflow-wrap:anywhere]">{d.reason}</span>
                </span>
                <ScoreDots score={d.score} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {report.bestMoment && (
        <section aria-label="Best moment" className="flex flex-col gap-fluid-3">
          <Heading>Best moment</Heading>
          <blockquote className="border-s-2 border-accent ps-fluid-4 leading-relaxed text-pretty [overflow-wrap:anywhere]">{report.bestMoment.quote}</blockquote>
        </section>
      )}

      {report.improvements.length > 0 && (
        <section aria-label="What to improve" className="flex flex-col gap-fluid-3">
          <Heading>What to improve</Heading>
          <ul className="flex flex-col gap-fluid-4">
            {report.improvements.map((item, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: at most two, never reordered
              <li key={i} className="flex flex-col gap-fluid-2 rounded-xl border border-border bg-surface p-fluid-4">
                <p className="font-medium text-pretty [overflow-wrap:anywhere]">{item.point}</p>
                <p className="text-sm text-muted-foreground">Try saying</p>
                <p className="leading-relaxed text-pretty [overflow-wrap:anywhere]">{item.example}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Next lesson" className="flex flex-col items-start gap-fluid-3 rounded-xl border border-border bg-accent-soft p-fluid-5">
        <Heading>Next lesson</Heading>
        <p className="leading-relaxed text-pretty [overflow-wrap:anywhere]">{report.nextLesson}</p>
        <Button render={<Link href={lessonHref} />}>Start next lesson</Button>
      </section>
    </div>
  )
}
