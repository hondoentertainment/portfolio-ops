/** Thin GitHub REST client. `fetchImpl` is injectable so tests never touch the network. */
const API = 'https://api.github.com'

/** Browsers set their own user agent, and sending one would trigger a refused preflight. */
const inBrowser = typeof window !== 'undefined'

export function createGitHub({ owner, token, fetchImpl = (...args) => fetch(...args) }) {
  async function request(path) {
    const res = await fetchImpl(`${API}${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(inBrowser ? {} : { 'User-Agent': 'portfolio-ops' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) {
      const err = new Error(`GitHub ${res.status} for ${path}`)
      err.status = res.status
      if (res.headers.get('x-ratelimit-remaining') === '0') {
        err.rateLimited = true
        err.resetsAt = Number(res.headers.get('x-ratelimit-reset')) * 1000 || null
      }
      throw err
    }
    return res
  }
  const get = async (path) => (await request(path)).json()

  return {
    /** Public repos only: the output of this project is a public file. */
    async listRepos() {
      const repos = []
      for (let page = 1; page <= 10; page++) {
        const batch = await get(`/users/${owner}/repos?type=owner&per_page=100&page=${page}`)
        repos.push(...batch)
        if (batch.length < 100) break
      }
      return repos.filter((r) => r.private === false && !r.archived)
    },

    async listRuns(repo, branch) {
      const data = await get(
        `/repos/${owner}/${repo}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=50`,
      )
      return data.workflow_runs ?? []
    },

    async listJobs(repo, runId) {
      return (await get(`/repos/${owner}/${repo}/actions/runs/${runId}/jobs?per_page=100`)).jobs ?? []
    },

    /** Error messages that the run attached to a job. Readable without signing in. */
    async listAnnotations(repo, jobId) {
      return get(`/repos/${owner}/${repo}/check-runs/${jobId}/annotations?per_page=20`)
    },

    /** The last part of a job's log. GitHub asks for a token even on public repos. */
    async jobLog(repo, jobId) {
      const text = await (await request(`/repos/${owner}/${repo}/actions/jobs/${jobId}/logs`)).text()
      return text.slice(-60_000)
    },

    async listOpenPulls() {
      const q = encodeURIComponent(`user:${owner} is:pr is:open is:public archived:false`)
      const items = []
      for (let page = 1; page <= 10; page++) {
        const data = await get(`/search/issues?q=${q}&per_page=100&page=${page}`)
        items.push(...(data.items ?? []))
        if ((data.items ?? []).length < 100) break
      }
      return items.map((i) => ({
        repo: i.repository_url.split('/').pop(),
        number: i.number,
        title: i.title,
        url: i.html_url,
        createdAt: i.created_at,
      }))
    },
  }
}

/** Run `fn` over `items`, at most `limit` at a time, keeping order. */
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await fn(items[i], i)
      }
    }),
  )
  return out
}
