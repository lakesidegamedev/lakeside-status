# Lakeside status

Independent public status at https://status.lakesidegames.net/. Cloudflare Workers serves the page and runs six external checks every minute. D1 retains detailed observations, daily uptime totals, and the latest successful turn snapshot. No page request or scheduled check requires the Accounts application to render the status page.

A failed request gets one confirmation attempt. Recovery on retry is shown as degraded but counts as available. Two failed attempts count as unavailable. Missing observations are excluded from uptime; the headline changes to Monitoring delayed after five minutes without updates. AHD checks application health, and Accounts is checked externally. These observations began October 8, 2026; previous Railway measurements are preserved separately for audit.

The production-only turn feed is fetched from its public endpoint. Failed or malformed refreshes keep the last snapshot and label the tracker delayed. The turn card follows the AHD availability row.

The turn card (anchor `#ahd-turns`) shows turn health for the last 24 hours and 7 days, the next scheduled turn, the hourly slot strip, and a periodic work timeline: for each catalog row from the feed, the last three runs, a now marker, and the next three expected runs. Rows are rendered generically, so new periodic work only needs a feed entry. Optional feed sections are rebuilt field by field; a malformed section is dropped without losing the slot history. `public/status/assets/local-time.js` (the only script the page allows) rewrites server-rendered UTC times in the viewer's time zone; without it the page shows UTC.

## Maintenance

Node 22 or later and Wrangler 4 are required. Run `node --test test/monitor.test.js`. With authorized Cloudflare credentials in the environment, apply schema changes with `wrangler d1 migrations apply lakeside-status --remote`, then run `wrangler deploy`.

The minute cron is configured in wrangler.jsonc. `COLLECT_TOKEN` is a Worker secret permitting an operator to POST `/internal/collect` with bearer authentication for an immediate check. It is never present in source. There is no public writable endpoint. The read-only `/api/status` contains sanitized service history and public turn data.

For rollback, use `wrangler rollback` to the prior Worker version. D1 migrations are additive. Archive or export historical measurements before destructive schema changes.
