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

/** GitHub's own rule for account names. Anything else is never sent. */
export const parseOwner = (value) => {
  const name = String(value ?? '').trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '').replace(/^@|\/.*$/g, '')
  return /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(name) ? name : null
}

/** When a failure began, as precisely as the runs we read allow. */
export function breakLabel(f, now = Date.now()) {
  if (!f.first) return ''
  const age = ageLabel(f.first.at, now).replace(/days?$/, '$& ago')
  const commit = f.first.title ? ` with "${f.first.title}"` : ''
  const runs = f.failedRuns > 1 ? `, ${f.failedRuns} runs in a row` : ''
  return `${f.complete ? 'Broke' : 'Failing since at least'} ${age}${commit}${runs}`
}

/** Points for an SVG polyline, or null when there is no line to draw yet. */
export function trendPoints(history, width, height) {
  if (history.length < 2) return null
  const max = Math.max(1, ...history.map((h) => h.open))
  return history
    .map((h, i) => `${((i / (history.length - 1)) * width).toFixed(1)},${(height - (h.open / max) * height).toFixed(1)}`)
    .join(' ')
}
