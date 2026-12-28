# Portfolio Ops

A daily health check of every public repo and live site in one GitHub account, with a ranked list of what to fix.

**Live:** [portfolio-ops-seven.vercel.app](https://portfolio-ops-seven.vercel.app)

## What it checks

| Check | Becomes an item when | Severity |
|---|---|---|
| Live site | the repo's homepage answers with an error | Critical |
| Automated checks | the latest finished run of any workflow on the default branch failed | High |
| Live site | the homepage does not answer after two tries | Medium |
| Pull requests | one has been open for 14 days or more | Medium |
| Activity | nothing was pushed for 180 days | Low |

Each run is compared with the one before it, so the dashboard shows what is new, what got fixed, and how long each item has been open. A check that could not run keeps its old item, marked as not rechecked, and is never counted as a fix.

On the dashboard you can filter and search, open the source of an item, draft a GitHub issue for it, or snooze it for a week. Snoozes are saved in your browser only.

## Run it

```bash
npm install
npm run ingest       # writes public/data/portfolio-context.json
npm run dev          # http://localhost:5190
```

Set `GITHUB_TOKEN` to avoid GitHub's low limit for anonymous requests. `npm run ingest:dry` prints the result and saves nothing.

| Variable | Purpose |
|---|---|
| `PORTFOLIO_OWNER` | GitHub account to check (default `hondoentertainment`) |
| `LIFEOS_API_URL`, `LIFEOS_API_TOKEN` | Optional. Adds the number of open LifeOS items |
| `SLACK_WEBHOOK_URL` | Optional. Posts the morning brief to Slack |
| `DASHBOARD_URL` | Link used in the Slack message |

To turn on the optional ones for the daily run, add them as repository secrets.

## Automation

- **Ingest** runs daily at 12:00 UTC and commits the new data, which redeploys the site on Vercel.
- **CI** runs the unit and browser tests on every pull request, then tries the live sources without saving.

## Privacy

The data file is public. Private repos are left out, and LifeOS adds a count but never the text of an item.

See [SYSTEM-ARCHITECTURE.md](SYSTEM-ARCHITECTURE.md) for how the pieces fit.
