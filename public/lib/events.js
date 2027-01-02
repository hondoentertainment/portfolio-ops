/** Build, order and age the action queue. Pure functions: no network, no clock. */
export const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 }
const DAY = 86_400_000
export const QUIET_DAYS = 180
export const OLD_PULL_DAYS = 14
export const HISTORY_DAYS = 90

export const daysBetween = (from, to) =>
  Math.max(0, Math.floor((new Date(to) - new Date(from)) / DAY))

const issueUrl = (owner, repo, title, body) =>
  `https://github.com/${owner}/${repo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`

export function buildEvents({ owner, repos, pulls, now }) {
  const events = []
  const add = (kind, repo, severity, domain, title, detail, link, extra) =>
    events.push({
      id: `${kind}:${repo}`,
      domain,
      severity,
      title,
      detail,
      repo,
      link,
      issueUrl: issueUrl(owner, repo, title, `${detail}\n\n${link}`),
      ...extra,
    })

  for (const r of repos) {
    if (r.site.state === 'down') {
      add('site', r.name, 'critical', 'deploy-release', `${r.name}: live site is down`,
        `The site answered with error ${r.site.status}.`, r.site.url)
    } else if (r.site.state === 'unknown') {
      add('site', r.name, 'medium', 'deploy-release', `${r.name}: live site did not answer`,
        'No reply after two tries. Open it to see whether it is really down.', r.site.url)
    }
    if (r.ci.state === 'failing') {
      const names = r.ci.failing.map((f) => f.workflow).join(', ')
      add('ci', r.name, 'high', 'ci-health', `${r.name}: checks are failing`,
        `Failing on ${r.defaultBranch}: ${names}.`, r.ci.failing[0].url, { failures: r.ci.failing })
    }
    const quiet = daysBetween(r.pushedAt, now)
    if (quiet >= QUIET_DAYS) {
      add('quiet', r.name, 'low', 'upkeep', `${r.name}: no changes in ${quiet} days`,
        'Decide whether to pick it up again or archive it.', r.url)
    }
  }

  const known = new Set(repos.map((r) => r.name))
  const byRepo = Map.groupBy
    ? Map.groupBy(pulls, (p) => p.repo)
    : pulls.reduce((m, p) => m.set(p.repo, [...(m.get(p.repo) ?? []), p]), new Map())
  for (const [repo, list] of byRepo) {
    if (!known.has(repo)) continue
    const old = list.filter((p) => daysBetween(p.createdAt, now) >= OLD_PULL_DAYS)
    if (!old.length) continue
    const oldest = old.reduce((a, b) => (a.createdAt < b.createdAt ? a : b))
    add('pulls', repo, 'medium', 'review',
      `${repo}: ${old.length} pull request${old.length > 1 ? 's' : ''} waiting over ${OLD_PULL_DAYS} days`,
      `Oldest: #${oldest.number} ${oldest.title}`,
      old.length > 1 ? `https://github.com/${owner}/${repo}/pulls` : oldest.url)
  }
  return sortEvents(events)
}

export const sortEvents = (events) =>
  [...events].sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.title.localeCompare(b.title),
  )

/**
 * Compare with the last run: keep the date each problem was first seen and
 * report the ones that have gone. `unchecked` holds ids whose check could not
 * run this time, so a failed lookup never reads as a fix.
 */
export function trackEvents(events, previous, now, unchecked = () => false) {
  const before = new Map((previous?.events ?? []).filter((e) => e.firstSeen).map((e) => [e.id, e]))
  const tracked = events.map((e) => ({ ...e, firstSeen: before.get(e.id)?.firstSeen ?? now }))
  const ids = new Set(events.map((e) => e.id))
  const gone = [...before.values()].filter((e) => !ids.has(e.id))
  const carried = gone.filter((e) => unchecked(e)).map((e) => ({ ...e, unconfirmed: true }))
  return {
    events: sortEvents([...tracked, ...carried]),
    added: before.size ? tracked.filter((e) => !before.has(e.id)).map((e) => e.id) : [],
    resolved: gone.filter((e) => !unchecked(e)).map(({ id, title, firstSeen }) => ({ id, title, firstSeen })),
  }
}

export function appendHistory(history = [], summary, now) {
  const date = now.slice(0, 10)
  const point = { date, open: summary.openEvents, critical: summary.critical, high: summary.high }
  return [...history.filter((h) => h.date !== date), point].slice(-HISTORY_DAYS)
}
