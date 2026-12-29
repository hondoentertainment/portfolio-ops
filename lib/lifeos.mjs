/**
 * Optional LifeOS signal. Only a count is kept: the output file is public, so
 * the text of personal items must never reach it.
 */
export async function loadLifeSignals({ url, token, fetchImpl = fetch }) {
  if (!url) return { connected: false, openItems: null }
  try {
    const res = await fetchImpl(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) throw new Error(String(res.status))
    const data = await res.json()
    const openItems = Number(data.openItemCount ?? data.openItems?.length ?? 0)
    return { connected: true, openItems: Number.isFinite(openItems) ? openItems : 0 }
  } catch (err) {
    console.warn(`LifeOS unavailable: ${err.message}`)
    return { connected: false, openItems: null }
  }
}
