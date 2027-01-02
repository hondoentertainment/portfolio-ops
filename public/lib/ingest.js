import { mapLimit } from './github.js'
import { checkSite, normalizeUrl, summarizeRuns } from './checks.js'
import { diagnose } from './diagnose.js'
import { appendHistory, buildEvents, trackEvents } from './events.js'

const NO_LIFE = { connected: false, openItems: null }

/**
 * Collect everything and return the next portfolio context. Throws if the repo
 * list fails. Runs in Node for the daily check and in the browser for a one-off
 * look at any account, which passes its own `check` and a `maxRepos` limit.
 */
export async function buildContext({
  owner, github, life = NO_LIFE, previous = null, now, fetchImpl = fetch, warn = console.warn,
  check = (url) => checkSite(url, { fetchImpl }), readLogs = false, maxRepos = Infinity, onProgress = () => {},
}) {
  const listed = await github.listRepos()
  const raw = [...listed].sort((a, b) => b.pushed_at.localeCompare(a.pushed_at)).slice(0, maxRepos)
  if (!raw.length) throw new Error('GitHub returned no repositories')

  const failedChecks = new Set()
  let limit = null
  let done = 0
  const explained = knownFailures(previous)
  const repos = await mapLimit(raw, 6, async (r) => {
    const url = normalizeUrl(r.homepage)
    const [ci, site] = await Promise.all([
      github.listRuns(r.name, r.default_branch).then(async (runs) => {
        const summary = summarizeRuns(runs)
        for (const failure of summary.failing) {
          Object.assign(failure, explained.get(failure.url) ??
            (await diagnose({ github, repo: r.name, failure, runs, readLogs })))
        }
        return summary
      }).catch((err) => {
        if (err.rateLimited) limit = err
        warn(`${r.name}: ${err.message}`)
        failedChecks.add(`ci:${r.name}`)
        return { state: 'unknown', failing: [], lastRunAt: null }
      }),
      url ? check(url) : { state: 'none', status: null },
    ])
    onProgress(++done, raw.length)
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
    sitesUp: repos.filter((r) => ['up', 'reachable'].includes(r.site.state)).length,
    openPulls: pullsOk ? pulls.length : null,
    openEvents: events.length,
    critical: count('critical'),
    high: count('high'),
  }

  return {
    version: 2,
    owner,
    generatedAt: now,
    totalRepos: listed.length,
    sources: {
      github: 'live',
      pulls: pullsOk ? 'live' : 'unavailable',
      ciUnavailable: failedChecks.size,
      rateLimitedUntil: limit?.resetsAt ?? null,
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

/** A run never changes once it has finished, so yesterday's explanation is reused. */
function knownFailures(previous) {
  const known = new Map()
  for (const repo of previous?.repos ?? []) {
    for (const f of repo.ci?.failing ?? []) {
      if (f.cause && f.cause !== 'unknown') known.set(f.url, f)
    }
  }
  return known
}
