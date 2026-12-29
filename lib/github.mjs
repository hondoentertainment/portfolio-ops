/** Thin GitHub REST client. `fetchImpl` is injectable so tests never touch the network. */
const API = 'https://api.github.com'

export function createGitHub({ owner, token, fetchImpl = fetch }) {
  async function get(path) {
    const res = await fetchImpl(`${API}${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'portfolio-ops',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) {
      const err = new Error(`GitHub ${res.status} for ${path}`)
      err.status = res.status
      throw err
    }
    return res.json()
  }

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
