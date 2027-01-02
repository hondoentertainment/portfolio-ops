/** Checks any account straight from the browser. Nothing is stored except for this tab. */
import { createGitHub } from './lib/github.js'
import { buildContext } from './lib/ingest.js'

/** GitHub allows 60 lookups an hour without signing in. This leaves room to explain failures. */
export const MAX_REPOS = 25
const KEEP_MS = 30 * 60_000
const key = (owner) => `portfolio-ops.live.${owner.toLowerCase()}`

/** Other sites do not let a page read their status, only whether they answered. */
async function reach(url) {
  if (location.protocol === 'https:' && url.startsWith('http:')) return { state: 'unread', status: null }
  try {
    await fetch(url, { mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12_000) })
    return { state: 'reachable', status: null }
  } catch {
    return { state: 'unknown', status: null }
  }
}

function recall(owner) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key(owner)))
    return saved && Date.now() - new Date(saved.generatedAt) < KEEP_MS ? saved : null
  } catch {
    return null
  }
}

function explain(err, owner) {
  if (err.status === 404) return `GitHub has no account called ${owner}.`
  if (err.rateLimited) {
    const at = err.resetsAt ? new Date(err.resetsAt).toLocaleTimeString([], { timeStyle: 'short' }) : 'in an hour'
    return `GitHub allows 60 lookups an hour without signing in, and they are used up. Try again ${err.resetsAt ? `after ${at}` : at}.`
  }
  if (/no repositories/.test(err.message)) return `${owner} has no public repos to check.`
  return 'GitHub could not be reached. Check your connection and try again.'
}

export async function checkAccount(owner, onProgress) {
  const saved = recall(owner)
  if (saved) return saved
  try {
    const context = await buildContext({
      owner,
      github: createGitHub({ owner }),
      now: new Date().toISOString(),
      check: reach,
      maxRepos: MAX_REPOS,
      onProgress,
      warn: () => {},
    })
    context.live = true
    try {
      if (!context.sources.ciUnavailable) sessionStorage.setItem(key(owner), JSON.stringify(context))
    } catch {
      // Without storage a reload simply checks again.
    }
    return context
  } catch (err) {
    throw new Error(explain(err, owner))
  }
}
