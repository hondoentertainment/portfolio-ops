/** Pure helpers behind the dashboard, kept apart from the DOM so they can be tested. */
export const STALE_HOURS = 36
const DAY = 86_400_000

export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** Only web links reach an href. */
export const safeUrl = (value) => (/^https?:\/\//i.test(value ?? '') ? value : '#')

export function ageLabel(iso, now = Date.now()) {
  const days = Math.floor((now - new Date(iso)) / DAY)
  if (days < 1) return 'today'
  return days === 1 ? '1 day' : `${days} days`
}

export const isStale = (iso, now = Date.now()) => now - new Date(iso) > STALE_HOURS * 3_600_000

export function visibleEvents(events, { severity = 'all', query = '', snoozed = {}, showSnoozed = false }, now = Date.now()) {
  const q = query.trim().toLowerCase()
  return events.filter((e) => {
    const asleep = (snoozed[e.id] ?? 0) > now
    return (
      asleep === showSnoozed &&
      (severity === 'all' || e.severity === severity) &&
      (!q || `${e.title} ${e.detail}`.toLowerCase().includes(q))
    )
  })
}

export function visibleRepos(repos, query = '') {
  const q = query.trim().toLowerCase()
  return q ? repos.filter((r) => `${r.name} ${r.description} ${r.language ?? ''}`.toLowerCase().includes(q)) : repos
}

/** Points for an SVG polyline, or null when there is no line to draw yet. */
export function trendPoints(history, width, height) {
  if (history.length < 2) return null
  const max = Math.max(1, ...history.map((h) => h.open))
  return history
    .map((h, i) => `${((i / (history.length - 1)) * width).toFixed(1)},${(height - (h.open / max) * height).toFixed(1)}`)
    .join(' ')
}
