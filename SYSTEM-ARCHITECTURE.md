# How Portfolio Ops works

```
GitHub API ─┐
live sites ─┼─> scripts/ingest.mjs ─> public/data/portfolio-context.json ─> dashboard
LifeOS (opt)┘            │                                               └> Central Command
                         └─> Slack brief (optional)
```

| File | Role |
|---|---|
| `lib/github.mjs` | Lists public repos, workflow runs and open pull requests |
| `lib/checks.mjs` | Reduces runs and site answers to one status each |
| `lib/events.mjs` | Builds the ranked items, dates them, and compares with the last run |
| `lib/ingest.mjs` | Joins the sources and handles partial failures |
| `lib/lifeos.mjs`, `lib/notify.mjs` | Optional LifeOS count and Slack brief |
| `public/view.js` | Dashboard logic that can be tested without a browser |
| `public/app.js` | Draws the dashboard |

## When something fails

- **The repo list cannot be read:** the run stops and the last good file stays in place. After 36 hours the dashboard says the data may be out of date.
- **One repo's checks or the pull request search cannot be read:** the rest is saved, and earlier items from that source are kept as not rechecked.
- **Slack cannot be reached:** the data is saved and the run logs a warning.

## Data format (version 2)

`summary` holds counts, `events` the ranked items, `repos` one status per repo, `morningBrief` the top five items and the changes since the last run, and `history` one point per day for 90 days. An event id is `<check>:<repo>`, which is how the same problem is recognised from day to day.

## Status of the original plan

| Phase | State |
|---|---|
| 1. CI and deploy status | Done, now read live. It used to read a snapshot in Central Command that was last updated on June 29, 2026 |
| 2. LifeOS | Built. Off until `LIFEOS_API_URL` is set |
| 3. Slack brief | Built. Off until `SLACK_WEBHOOK_URL` is set |
| 4. Task routing | "Draft issue" opens a filled-in GitHub issue. Nothing is sent to an agent automatically |
| 5. Closed-loop verification | Done. The next run confirms a fix |
