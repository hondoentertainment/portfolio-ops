import { ageLabel, escapeHtml as esc, isStale, safeUrl, trendPoints, visibleEvents, visibleRepos } from './view.js'

const SNOOZE_KEY = 'portfolio-ops.snoozed'
const SNOOZE_DAYS = 7
const $ = (id) => document.getElementById(id)

const CI_LABEL = { passing: 'Passing', failing: 'Failing', none: 'No checks', unknown: 'Not read' }
const SITE_LABEL = { up: 'Up', down: 'Down', protected: 'Sign-in needed', unknown: 'No answer', none: 'No site' }

let ctx
const state = { severity: 'all', query: '', repoQuery: '', showSnoozed: false, snoozed: readSnoozed() }

function readSnoozed() {
  try {
    const saved = JSON.parse(localStorage.getItem(SNOOZE_KEY)) ?? {}
    return Object.fromEntries(Object.entries(saved).filter(([, until]) => until > Date.now()))
  } catch {
    return {}
  }
}

function saveSnoozed() {
  try {
    localStorage.setItem(SNOOZE_KEY, JSON.stringify(state.snoozed))
  } catch {
    // Private browsing: the snooze lasts until the page closes.
  }
}

const link = (href, label, className = '') =>
  `<a class="${className}" href="${esc(safeUrl(href))}" target="_blank" rel="noreferrer">${esc(label)}</a>`

function renderSummary() {
  const s = ctx.summary
  const stat = (label, value, note) =>
    `<div class="stat"><dt>${label}</dt><dd>${value}</dd><p>${note}</p></div>`
  $('stats').innerHTML = [
    stat('Needs attention', s.critical + s.high, `${s.openEvents} open items in all`),
    stat('Live sites up', `${s.sitesUp}<small> of ${s.deployProjectCount}</small>`, 'sites that answered'),
    stat('Checks passing', `${s.ciPassing}<small> of ${s.ciPassing + s.ciIssueCount}</small>`, 'repos with automated checks'),
    stat('Open pull requests', s.openPulls ?? '–', `across ${s.repoCount} public repos`),
  ].join('')

  const { added, resolved, lifeOpenItems } = ctx.morningBrief
  const titles = new Map(ctx.events.map((e) => [e.id, e.title]))
  const list = (items) => (items.length ? `<ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p class="muted">Nothing</p>')
  $('changes').innerHTML = `
    <div><h3>New</h3>${list(added.map((id) => titles.get(id) ?? id))}</div>
    <div><h3>Fixed</h3>${list(resolved.map((r) => r.title))}</div>
    ${lifeOpenItems === null ? '' : `<div><h3>LifeOS</h3><p>${lifeOpenItems} open items</p></div>`}`

  const points = trendPoints(ctx.history, 300, 48)
  const first = ctx.history[0]
  $('trend').innerHTML = points
    ? `<svg viewBox="-3 -3 306 54" preserveAspectRatio="none" role="img" aria-label="Open items went from ${first.open} on ${first.date} to ${ctx.summary.openEvents} now"><polyline points="${points}" /></svg>
       <p class="muted">${first.open} on ${first.date}, ${ctx.summary.openEvents} now</p>`
    : '<p class="muted">The trend starts after the second daily run.</p>'
}

function renderEvents() {
  const shown = visibleEvents(ctx.events, state)
  const asleep = ctx.events.filter((e) => state.snoozed[e.id]).length
  $('snoozedToggle').textContent = state.showSnoozed ? 'Back to open items' : `Snoozed (${asleep})`
  $('snoozedToggle').setAttribute('aria-pressed', String(state.showSnoozed))
  $('eventCount').textContent = `${shown.length} shown`
  $('events').innerHTML = shown.length
    ? shown.map((e) => `
      <li class="event" data-id="${esc(e.id)}">
        <span class="sev sev-${esc(e.severity)}">${esc(e.severity)}</span>
        <div class="event__body">
          <h3>${esc(e.title)}</h3>
          <p>${esc(e.detail)}</p>
          <p class="muted">First seen: ${e.firstSeen ? ageLabel(e.firstSeen).replace(/days?$/, '$& ago') : 'unknown'}${e.unconfirmed ? '. Could not be rechecked today' : ''}</p>
        </div>
        <div class="event__actions">
          ${link(e.link, 'Open', 'button')}
          ${link(e.issueUrl, 'Draft issue', 'button quiet')}
          <button type="button" class="button quiet" data-snooze>${state.showSnoozed ? 'Wake' : 'Snooze a week'}</button>
        </div>
      </li>`).join('')
    : `<li class="empty">${state.showSnoozed ? 'Nothing is snoozed.' : ctx.events.length ? 'No items match.' : 'Nothing needs attention.'}</li>`
}

function renderRepos() {
  const repos = visibleRepos(ctx.repos, state.repoQuery)
  $('repos').innerHTML = repos.length
    ? repos.map((r) => `
      <tr>
        <th scope="row">${link(r.url, r.name)}<span class="muted">${esc(r.description)}</span></th>
        <td data-label="Checks"><span class="dot dot-${esc(r.ci.state)}"></span>${CI_LABEL[r.ci.state]}</td>
        <td data-label="Live site"><span class="dot dot-${esc(r.site.state)}"></span>${r.site.url ? link(r.site.url, SITE_LABEL[r.site.state]) : SITE_LABEL.none}</td>
        <td data-label="Last change">${ageLabel(r.pushedAt).replace(/days?$/, '$& ago')}</td>
      </tr>`).join('')
    : '<tr><td colspan="4" class="empty">No repos match.</td></tr>'
}

function bind() {
  $('severity').addEventListener('change', (e) => { state.severity = e.target.value; renderEvents() })
  $('query').addEventListener('input', (e) => { state.query = e.target.value; renderEvents() })
  $('repoQuery').addEventListener('input', (e) => { state.repoQuery = e.target.value; renderRepos() })
  $('snoozedToggle').addEventListener('click', () => { state.showSnoozed = !state.showSnoozed; renderEvents() })
  $('events').addEventListener('click', (e) => {
    if (!e.target.closest('[data-snooze]')) return
    const { id } = e.target.closest('.event').dataset
    if (state.snoozed[id]) delete state.snoozed[id]
    else state.snoozed[id] = Date.now() + SNOOZE_DAYS * 86_400_000
    saveSnoozed()
    renderEvents()
    $('eventsHeading').focus()
  })
}

async function load() {
  try {
    const res = await fetch('data/portfolio-context.json', { cache: 'no-cache' })
    if (!res.ok) throw new Error(`the data file answered ${res.status}`)
    ctx = await res.json()
    if (ctx.version !== 2) throw new Error('the data file is from an older version; run npm run ingest')
  } catch (err) {
    $('meta').textContent = `Could not load the brief: ${err.message}.`
    $('meta').className = 'warning'
    return
  }
  const when = new Date(ctx.generatedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
  const stale = isStale(ctx.generatedAt)
  $('meta').textContent = stale
    ? `Last checked ${when}. The daily check has missed a run, so this may be out of date.`
    : `Checked ${when}`
  $('meta').className = stale ? 'warning' : 'muted'
  bind()
  renderSummary()
  renderEvents()
  renderRepos()
  $('content').hidden = false
}

load()
