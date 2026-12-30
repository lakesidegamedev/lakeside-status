# Lakeside Status

The public status page for Lakeside Games. It checks our games and services from outside our own
servers, so it keeps working when they do not.

Independent public status at https://status.lakesidegames.net/. Cloudflare Workers serves the page and runs ten external checks every minute. D1 retains detailed observations, daily uptime totals, and the latest successful turn snapshot. No page request or scheduled check requires the Accounts application to render the status page.

A failed request gets one confirmation attempt. Recovery on retry is shown as degraded but counts as available. Two failed attempts count as unavailable. Missing observations are excluded from uptime; the headline changes to Monitoring delayed after five minutes without updates. AHD checks application health, sign-in checks its health endpoint, Account email checks the mail sender's health endpoint (mail service running, signing running, SMTP greeting answered, queue not backed up), Downloads checks that the release list parses with products, and the other services check for a successful response. These observations began October 8, 2026; previous Railway measurements are preserved separately for audit.

The production turn feed is fetched from its public endpoint. Failed or stale refreshes show the last turn snapshot and suspend the schedule and countdown. The turn card follows the AHD availability row.

The turn card (anchor `#ahd-turns`) is one summary line (health badge, last turn with outcome and duration, next turn with a live countdown, 24 hour on-time share, clean share and median duration) and one live timeline from three hours ago to six hours ahead. The server embeds a compact public model in the canvas; `public/status/assets/turn-timeline.js` draws it with the now marker fixed at one third of the width while the track slides with the clock (requestAnimationFrame; once per second with reduced motion). Past turns are filled and colored by outcome, scheduled turns are hollow, heavy periodic work from the feed's catalog is a labelled marker under its turn, and clock-based work between turns (the feed's `subhour` section) is a small teal mark. Sub-hour marks are not outcomes: the tracker does not observe them. A collapsed Details block holds the 24 hour and 7 day table, the periodic work list, the between-turn work list and the slot outcomes. Without scripts the card shows a text summary instead of the canvas. Optional feed sections are rebuilt field by field; a malformed section is dropped without losing the slot history, and older feeds without the newer sections still render. `public/status/assets/local-time.js` rewrites server-rendered UTC times in the viewer's time zone; without it the page shows UTC. Both scripts are same-origin files allowed by `script-src 'self'`.

## Maintenance

Node 22 or later and Wrangler 4 are required. Run `node --test test/monitor.test.js`. With authorized Cloudflare credentials in the environment, apply schema changes with `wrangler d1 migrations apply lakeside-status --remote`, then run `wrangler deploy`.

The minute cron is configured in wrangler.jsonc. `COLLECT_TOKEN` is a Worker secret permitting an operator to POST `/internal/collect` with bearer authentication for an immediate check. It is never present in source. There is no public writable endpoint. The read-only `/api/status` contains sanitized service history and public turn data.

For rollback, use `wrangler rollback` to the prior Worker version. D1 migrations are additive. Archive or export historical measurements before destructive schema changes.


The dashboard exporter runs the publisher from `scripts/publish-turn-status.py` in the lakeside-accounts repository after writing a fresh report. Keep the deployed publisher in a stable path outside archived worktrees.

## License

Source available, all rights reserved. See [LICENSE.md](LICENSE.md).
