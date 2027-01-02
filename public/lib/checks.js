/** Turn raw GitHub and HTTP responses into one small status per repo. */
const FAILED = new Set(['failure', 'timed_out', 'startup_failure'])
const PASSED = new Set(['success', 'neutral', 'skipped'])

/**
 * Latest finished run of each workflow decides CI health. Cancelled and
 * unfinished runs say nothing about the code, so older runs are used instead.
 */
export function summarizeRuns(runs) {
  const latest = new Map()
  const sorted = [...runs].sort((a, b) => b.created_at.localeCompare(a.created_at))
  for (const run of sorted) {
    if (!FAILED.has(run.conclusion) && !PASSED.has(run.conclusion)) continue
    if (!latest.has(run.workflow_id)) latest.set(run.workflow_id, run)
  }
  const all = [...latest.values()]
  if (!all.length) return { state: 'none', failing: [], lastRunAt: null }
  const failing = all
    .filter((r) => FAILED.has(r.conclusion))
    .map((r) => ({ workflow: r.name, url: r.html_url, at: r.created_at, runId: r.id, workflowId: r.workflow_id }))
  return {
    state: failing.length ? 'failing' : 'passing',
    failing,
    lastRunAt: all.map((r) => r.created_at).sort().at(-1),
  }
}

export function normalizeUrl(homepage) {
  const value = homepage?.trim()
  if (!value) return null
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

/**
 * up         the page answered
 * protected  it answered, but asks for a sign-in
 * down       it answered with an error
 * unknown    no answer at all; could be the site or the checker's own network
 */
export async function checkSite(url, { fetchImpl = fetch, retries = 1 } = {}) {
  for (let attempt = 0; ; attempt++) {
    let result
    try {
      const res = await fetchImpl(url, {
        redirect: 'follow',
        headers: { 'User-Agent': 'portfolio-ops' },
        signal: AbortSignal.timeout(15_000),
      })
      await res.body?.cancel?.()
      const { status } = res
      if (status === 401 || status === 403) return { state: 'protected', status }
      if (status < 400) return { state: 'up', status }
      result = { state: 'down', status }
    } catch {
      result = { state: 'unknown', status: null }
    }
    const worthRetrying = result.state === 'unknown' || result.status >= 500
    if (!worthRetrying || attempt >= retries) return result
  }
}
