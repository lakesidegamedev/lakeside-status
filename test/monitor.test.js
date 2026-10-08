import { test } from 'node:test';
import assert from 'node:assert/strict';
import { probe, turnSnapshot, view, SERVICES } from '../src/monitor.js';
import { render } from '../src/render.js';
import { renderTurnStatus } from '../src/turns.js';
import worker from '../src/worker.js';

test('retry recovers a transient failure without recording downtime', async () => {
  let calls = 0;
  const result = await probe(SERVICES[1], async (_url, options) => {
    assert.equal(options.redirect, 'follow');
    if (++calls === 1) throw new Error('Network');
    return new Response('ok');
  });
  assert.equal(result.state, 'degraded');
  assert.equal(result.up, 1);
  assert.equal(result.reason, 'Recovered on retry');
  assert.equal(result.attempts.length, 2);
});
test('two failed responses confirm downtime and retain the HTTP evidence', async () => {
  const result = await probe(SERVICES[0], async () => new Response('Unavailable', { status: 503 }));
  assert.equal(result.state, 'down');
  assert.equal(result.up, 0);
  assert.deepEqual(result.attempts.map(a => a.status), [503, 503]);
});
test('AHD requires successful application health rather than a successful HTML page', async () => {
  const result = await probe(SERVICES[0], async () => Response.json({ status: 'degraded', checks: { app: 'failed' } }));
  assert.equal(result.state, 'down');
});
test('an unresponsive request times out, retries, and confirms the result', async () => {
  const result = await probe(SERVICES[1], async (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('Aborted')))), 5);
  assert.equal(result.state, 'down');
  assert.deepEqual(result.attempts.map(a => a.reason), ['Timeout', 'Timeout']);
});
test('stale monitoring cannot display an operational headline', () => {
  const now = Date.parse('2026-10-08T04:00:00Z');
  const snapshot = { checkedAt: '2026-10-08T03:54:00Z', checks: SERVICES.map(s => ({ key: s.key, state: 'up' })) };
  const data = view(snapshot, [], now);
  assert.equal(data.overall, 'unknown');
  assert.ok(data.groups.every(g => g.services.every(s => s.state === 'unknown')));
  assert.match(render(data), /Monitoring delayed/);
});
test('missing daily observations stay gray and are excluded from uptime', () => {
  const now = Date.parse('2026-10-08T04:00:00Z');
  const data = view({ checkedAt: new Date(now).toISOString(), checks: SERVICES.map(s => ({ key: s.key, state: 'up' })) }, [{ service: 'ahd', date: '2026-10-08', up: 3, total: 4 }], now);
  assert.equal(data.groups[0].services[0].uptime, 75);
  assert.equal(data.groups[0].services[0].history.filter(d => d.total === 0).length, 89);
  assert.equal(data.groups[0].services[1].uptime, null);
});
test('unavailable or malformed turn feed preserves the last successful snapshot', async () => {
  const previous = { data: { generatedAt: '2026-10-08T04:00:00Z' } };
  for (const fetcher of [async () => { throw new Error('Network'); }, async () => Response.json({ version: 1 })]) {
    const result = await turnSnapshot(previous, fetcher);
    assert.equal(result.failed, true);
    assert.deepEqual(result.data, previous.data);
  }
});
test('turn feed persists only the public fields', async () => {
  const feed = { version: 1, generatedAt: '2026-10-08T04:00:00Z', intervalMinutes: 60, secret: 'private', slots: [{ at: '2026-10-08T04:00:00Z', state: 'clean', secret: 'private', attempts: [{ turn: 1, startedAt: '2026-10-08T04:00:00Z', durationMs: 1000, outcome: 'clean', secret: 'private' }] }] };
  const result = await turnSnapshot(null, async () => Response.json(feed));
  assert.equal(result.failed, false);
  assert.ok(!JSON.stringify(result).includes('private'));
});
test('turn timeline renders directly after the AHD service', () => {
  const now = Date.now();
  const data = view({ checkedAt: new Date(now).toISOString(), checks: SERVICES.map(s => ({ key: s.key, state: 'up' })) }, [], now);
  const html = render(data);
  assert.ok(html.indexOf('A House Divided<em>') < html.indexOf('id="ahd-turns"'));
  assert.ok(html.indexOf('id="ahd-turns"') < html.indexOf('Margin of Victory<em>'));
});

const feed = () => ({
  version: 1, generatedAt: '2026-10-08T13:51:00Z', intervalMinutes: 60, sinceTurn: 42,
  slots: [{ at: '2026-10-08T13:00:00Z', state: 'clean', attempts: [{ turn: 44, startedAt: '2026-10-08T13:00:00Z', durationMs: 118400, outcome: 'clean' }] }],
  health: {
    onTimeMinutes: 5, internal: 'private',
    lastTurn: { turn: 44, startedAt: '2026-10-08T13:00:00Z', seconds: 118.4, outcome: 'clean', phase: 'private' },
    day: { hours: 24, turns: 24, clean: 23, degraded: 1, failedAttempts: 0, missedSlots: 0, medianSeconds: 122.5, p90Seconds: 174.3, onTimeShare: 0.958 },
    week: { hours: 168, turns: 43, clean: 26, degraded: 17, failedAttempts: 7, missedSlots: 2, medianSeconds: 158.7, p90Seconds: 520.9, onTimeShare: 0.907 }
  },
  schedule: { paused: false, runningTurn: null, nextTurn: 45, nextAt: '2026-10-08T14:00:00+00:00' },
  periodic: [
    { id: 'full-turn', label: 'Full turn', detail: 'Every scheduled turn', everyTurns: 1, phase: 'private',
      recent: [42, 43, 44].map((t) => ({ turn: t, startedAt: `2026-10-08T${String(t - 31).padStart(2, '0')}:00:00Z`, outcome: 'clean', seconds: 110, sub: 'private' })),
      upcoming: [45, 46, 47].map((t) => ({ turn: t, at: `2026-10-08T${String(t - 31).padStart(2, '0')}:00:00+00:00`, running: false })) },
    { id: 'government-bonds', label: 'Government bond auctions', detail: 'New bonds are issued', everyTurns: 12,
      recent: [{ turn: 36, startedAt: '2026-10-08T05:00:00Z', outcome: 'degraded', seconds: 24.9 }],
      upcoming: [{ turn: 48, at: '2026-10-08T17:00:00+00:00', running: false }] },
    { id: 'Bad Id!', label: 'Rejected', everyTurns: 4, recent: [], upcoming: [] },
    { id: 'savings-interest', label: 'Quarterly savings interest', everyTurns: 12,
      recent: [{ turn: 36, startedAt: '2026-10-08T05:00:00Z', outcome: 'clean', seconds: null }, { turn: 'x', startedAt: 'bad' }], upcoming: [] }
  ]
});

test('turn feed keeps health, schedule and periodic work as public fields only', async () => {
  const result = await turnSnapshot(null, async () => Response.json(feed()));
  assert.equal(result.failed, false);
  assert.ok(!JSON.stringify(result).includes('private'));
  assert.equal(result.data.health.day.medianSeconds, 122.5);
  assert.equal(result.data.schedule.nextTurn, 45);
  assert.deepEqual(result.data.periodic.map((r) => r.id), ['full-turn', 'government-bonds', 'savings-interest']);
  assert.equal(result.data.periodic[2].recent.length, 1);
});

test('a malformed optional section is dropped without discarding the slot history', async () => {
  const broken = { ...feed(), health: 'oops', periodic: 'oops', schedule: null };
  const result = await turnSnapshot(null, async () => Response.json(broken));
  assert.equal(result.failed, false);
  assert.equal(result.data.slots.length, 1);
  assert.equal(result.data.periodic, undefined);
  const html = renderTurnStatus(result, Date.parse('2026-10-08T13:52:00Z'));
  assert.match(html, /Hourly schedule/);
  assert.doesNotMatch(html, /Periodic work/);
});

test('turn health panel renders summary, hourly strip and a periodic timeline with a now marker', async () => {
  const snapshot = await turnSnapshot(null, async () => Response.json(feed()));
  const html = renderTurnStatus(snapshot, Date.parse('2026-10-08T13:52:00Z'));
  assert.match(html, /<li class="turn-system" id="ahd-turns"/);
  assert.match(html, /Turn health/);
  assert.match(html, /Last turn<\/span><span class="th-v">T44/);
  assert.match(html, /Next turn<\/span><span class="th-v">T45/);
  assert.match(html, /in 8 min/);
  assert.match(html, /<td>23 <small>\(95\.8%\)<\/small><\/td><td>26 <small>\(60\.4%\)<\/small><\/td>/);
  assert.match(html, /<td>2m 03s<\/td><td>2m 39s<\/td>/);
  assert.match(html, /<td>95\.8%<\/td><td>90\.7%<\/td>/);
  assert.ok(html.indexOf('Hourly schedule') < html.indexOf('Periodic work'));
  assert.equal((html.match(/class="pw-now"/g) || []).length, 3);
  assert.equal((html.match(/data-scroll-now/g) || []).length, 3);
  assert.equal((html.match(/class="pw-chip pw-empty"/g) || []).length, 4);
  assert.match(html, /Every 12 turns/);
  assert.match(html, /pw-past o-degraded[^>]*><b>T36<\/b>/);
  assert.match(html, /Not timed/);
  assert.match(html, /<time datetime="2026-10-08T17:00:00.000Z" data-local="short">Oct 8, 17:00<\/time>/);
  assert.match(html, /data-tz-note/);
  const order = ['Full turn', 'Government bond auctions', 'Quarterly savings interest'].map((label) => html.indexOf(label));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  const row = html.slice(html.indexOf('Government bond auctions'));
  assert.ok(row.indexOf('T36') < row.indexOf('pw-now') && row.indexOf('pw-now') < row.indexOf('T48'));
});

test('an older feed without the new sections still renders the hourly strip', () => {
  const { health, schedule, periodic, ...old } = feed();
  const html = renderTurnStatus({ failed: false, data: old }, Date.parse('2026-10-08T13:52:00Z'));
  assert.match(html, /turn-track/);
  assert.doesNotMatch(html, /th-table|Periodic work/);
});

test('a paused world and a running turn are described without projected times', async () => {
  const { periodic, ...base } = feed();
  const paused = { ...base, schedule: { paused: true, runningTurn: null, nextTurn: 45, nextAt: null } };
  assert.match(renderTurnStatus({ data: paused }, Date.parse('2026-10-08T13:52:00Z')), /no turns are scheduled/);
  const running = { ...base, schedule: { paused: false, runningTurn: 45, nextTurn: 46, nextAt: '2026-10-08T15:00:00Z' } };
  assert.match(renderTurnStatus({ data: running }, Date.parse('2026-10-08T14:02:00Z')), /T45 is running now/);
});

test('uptime shows the measured window and day tooltips carry check counts', () => {
  const now = Date.parse('2026-10-08T04:00:00Z');
  const data = view({ checkedAt: new Date(now).toISOString(), checks: SERVICES.map(s => ({ key: s.key, state: 'up' })) }, [{ service: 'ahd', date: '2026-10-08', up: 1439, total: 1440 }], now);
  const html = render(data);
  assert.match(html, /<b>99\.93%<\/b> uptime<small>1 measured day, 1,440 checks<\/small>/);
  assert.match(html, /2026-10-08: 99\.93% up, 1439 of 1440 checks/);
  assert.match(html, /Collecting/);
});

test('the page allows only its own script, which rewrites times locally', async () => {
  const env = { DB: { prepare: () => ({ first: async () => null, all: async () => ({ results: [] }) }) } };
  const response = await worker.fetch(new Request('https://status.lakesidegames.net/'), env);
  assert.match(response.headers.get('Content-Security-Policy'), /script-src 'self';/);
  assert.match(await response.text(), /<script src="\/status\/assets\/local-time.js" defer><\/script>/);
});
