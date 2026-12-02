import { type CallRecord, MEDDPICC_ITEMS } from "@cue/shared"

export function downloadText(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  Object.assign(document.createElement("a"), { href: url, download: filename }).click()
  // Some browsers start the download after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const fileStem = (record: CallRecord) => record.title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase() || "call"

// A leading = + - @ makes spreadsheets run the cell as a formula.
const cell = (value: string | number) => {
  const text = String(value).replace(/^[=+\-@]/, "'$&")
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(record: CallRecord): string {
  const rows = record.cues.map((c) => [c.seq, c.type, c.title, c.say, record.cueStatus[String(c.seq)] ?? "open", c.source?.doc ?? "", c.trigger.text, Math.round(c.latency.total)])
  return [["seq", "type", "title", "say", "status", "source", "heard", "latency_ms"], ...rows].map((r) => r.map(cell).join(",")).join("\n")
}

export function toMarkdown(record: CallRecord): string {
  const { summary, followUp, crm, learning } = record
  const out = [`# ${record.title}`]
  if (summary) {
    out.push("## Summary", summary.overview, ...summary.keyPoints.map((p) => `- ${p}`))
    if (summary.nextSteps.length) out.push("## Next steps", ...summary.nextSteps.map((n) => `- [${n.done ? "x" : " "}] ${n.text} (${n.owner})`))
  }
  if (learning) {
    out.push("## Learning report", ...learning.drills.map((d) => `- ${d.skill}: ${d.score}/5, ${d.reason}`))
    if (learning.bestMoment) out.push("## Best moment", learning.bestMoment.quote)
    if (learning.improvements.length) out.push("## To improve", ...learning.improvements.map((i) => `- ${i.point}. Try: ${i.example}`))
    out.push("## Next lesson", learning.nextLesson)
  }
  if (followUp) out.push("## Follow-up email", `Subject: ${followUp.subject}`, followUp.body)
  if (crm?.fields.length) out.push("## CRM update", ...crm.fields.map((f) => `- ${f.field}: ${f.before ?? "empty"} to ${f.after}`))
  if (record.cues.length) out.push("## Cues", ...record.cues.map((c) => `- ${c.title} (${record.cueStatus[String(c.seq)] ?? "open"}): ${c.say}`))
  const covered = MEDDPICC_ITEMS.filter((i) => record.meddpicc[i.key]?.covered)
  if (covered.length) out.push("## MEDDPICC", ...covered.map((i) => `- ${i.label}: ${record.meddpicc[i.key]?.evidence ?? "covered"}`))
  return out.join("\n\n").replace(/\n\n(- )/g, "\n$1")
}
