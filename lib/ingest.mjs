import { mapLimit } from './github.mjs'
import { checkSite, normalizeUrl, summarizeRuns } from './checks.mjs'
import { appendHistory, buildEvents, trackEvents } from './events.mjs'

/** Collect everything and return the next portfolio context. Throws if the repo list fails. */
export async function buildContext({ owner, github, life, previous, now, fetchImpl = fetch, warn = console.warn }) {
  const raw = await github.listRepos()
  if (!raw.length) throw new Error('GitHub returned no repositories')

  const failedChecks = new Set()
  const repos = await mapLimit(raw, 6, async (r) => {
    const url = normalizeUrl(r.homepage)
    const [ci, site] = await Promise.all([
      github.listRuns(r.name, r.default_branch).then(summarizeRuns, (err) => {
        warn(`${r.name}: ${err.message}`)
        failedChecks.add(`ci:${r.name}`)
        return { state: 'unknown', failing: [], lastRunAt: null }
      }),
      url ? checkSite(url, { fetchImpl }) : { state: 'none', status: null },
    ])
    return {
      name: r.name,
      url: r.html_url,
      description: r.description ?? '',
      language: r.language,
      fork: r.fork,
      defaultBranch: r.default_branch,
      pushedAt: r.pushed_at,
      ci,
      site: { url, ...site },
    }
  })
  repos.sort((a, b) => b.pushedAt.localeCompare(a.pushedAt))

  let pullsOk = true
  const pulls = await github.listOpenPulls().catch((err) => {
    warn(`Pull requests: ${err.message}`)
    pullsOk = false
    return []
  })

  const found = buildEvents({ owner, repos, pulls, now })
  const { events, added, resolved } = trackEvents(
    found, previous, now,
    (e) => failedChecks.has(e.id) || (!pullsOk && e.id.startsWith('pulls:')),
  )
  const count = (severity) => events.filter((e) => e.severity === severity).length
  const summary = {
    repoCount: repos.length,
    ciIssueCount: repos.filter((r) => r.ci.state === 'failing').length,
    ciPassing: repos.filter((r) => r.ci.state === 'passing').length,
    deployProjectCount: repos.filter((r) => r.site.url).length,
    sitesUp: repos.filter((r) => r.site.state === 'up').length,
    openPulls: pullsOk ? pulls.length : null,
    openEvents: events.length,
    critical: count('critical'),
    high: count('high'),
  }

  return {
    version: 2,
    owner,
    generatedAt: now,
    sources: {
      github: 'live',
      pulls: pullsOk ? 'live' : 'unavailable',
      ciUnavailable: failedChecks.size,
      lifeos: life.connected ? 'live' : 'not connected',
    },
    summary,
    morningBrief: {
      topActions: events.slice(0, 5).map(({ id, title, severity, domain, link }) => ({ id, title, severity, domain, link })),
      added,
      resolved,
      lifeOpenItems: life.openItems,
    },
    events,
    repos,
    history: appendHistory(previous?.version === 2 ? previous.history : [], summary, now),
  }
}
