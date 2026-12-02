const UNITS = ["B", "KB", "MB", "GB", "TB"] as const

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B"
  const i = Math.min(UNITS.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** i
  return `${value >= 100 || i === 0 ? Math.round(value) : value.toFixed(1)} ${UNITS[i]}`
}

export function formatDuration(ms: number): string {
  const min = Math.round(ms / 60_000)
  return min < 1 ? "<1 min" : `${min} min`
}

export const formatDate = (epochMs: number): string =>
  new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(epochMs)

/** "Dec 1, 8:02 PM"; the year appears only for another year. */
export function formatDateTime(epochMs: number): string {
  const sameYear = new Date(epochMs).getFullYear() === new Date().getFullYear()
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), hour: "numeric", minute: "2-digit" }).format(epochMs)
}
