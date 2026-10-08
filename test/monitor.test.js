import { test } from 'node:test';
import assert from 'node:assert/strict';
import { probe, turnSnapshot, view, SERVICES } from '../src/monitor.js';
import { render } from '../src/render.js';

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
  assert.ok(html.indexOf('A House Divided<em>') < html.indexOf('Schedule and reliability'));
  assert.ok(html.indexOf('Schedule and reliability') < html.indexOf('Margin of Victory<em>'));
});
