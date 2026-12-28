import { test } from 'node:test';
import assert from 'node:assert/strict';
import { probe, turnSnapshot, view, SERVICES } from '../src/monitor.js';
import { render } from '../src/render.js';
import { renderTurnStatus, timelineModel } from '../src/turns.js';
import { xFor, labelStep, placeLabels, fitText, subhourTimes, countdown, zoomWindow, checkpoints, completedTransitions, HOUR } from '../public/status/assets/turn-timeline.js';
import worker from '../src/worker.js';

test('retry recovers a transient failure without recording downtime', async () => {
  let calls = 0;
  const result = await probe(SERVICES[2], async (_url, options) => {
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
  const result = await probe(SERVICES[2], async (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('Aborted')))), 5);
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
  assert.ok(html.indexOf('id="ahd-turns"') < html.indexOf('Grand Century<em>'));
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
  const broken = { ...feed(), health: 'oops', periodic: 'oops', schedule: null, subhour: { ticks: 'oops' } };
  const result = await turnSnapshot(null, async () => Response.json(broken));
  assert.equal(result.failed, false);
  assert.equal(result.data.slots.length, 1);
  assert.equal(result.data.periodic, undefined);
  assert.equal(result.data.subhour, undefined);
  const html = renderTurnStatus(result, Date.parse('2026-10-08T13:52:00Z'));
  assert.match(html, /data-turn-timeline/);
  assert.match(html, /Last turn <b>T44<\/b>/);
  assert.doesNotMatch(html, /Periodic work|Between turns/);
});

test('sub-hour ticks keep only public fields and valid minutes', async () => {
  const withTicks = { ...feed(), subhour: { intervalMinutes: 15, observed: false, secret: 'private', ticks: [
    { id: 'markets', label: 'Market update', detail: 'Stock prices refresh between turns', minutes: [45, 15, 30, 30, 0, 61, 'x'], phase: 'private' },
    { id: 'Bad Id!', label: 'Rejected', minutes: [30] },
    { id: 'empty', label: 'No minutes', minutes: [0] }
  ] } };
  const result = await turnSnapshot(null, async () => Response.json(withTicks));
  assert.ok(!JSON.stringify(result).includes('private'));
  assert.deepEqual(result.data.subhour, { intervalMinutes: 15, observed: false, runs: [], ticks: [
    { id: 'markets', label: 'Market update', detail: 'Stock prices refresh between turns', minutes: [15, 30, 45] }
  ] });
});

const subhour = { intervalMinutes: 15, observed: false, ticks: [
  { id: 'markets', label: 'Market update', detail: 'Stock prices refresh between turns', minutes: [15, 30, 45] },
  { id: 'half-hour', label: 'Half-hour update', detail: 'Election results update halfway between turns', minutes: [30] }
] };

test('turn card is one summary line, one live timeline and collapsed details', async () => {
  const snapshot = await turnSnapshot(null, async () => Response.json({ ...feed(), subhour }));
  const html = renderTurnStatus(snapshot, Date.parse('2026-10-08T13:52:00Z'));
  assert.match(html, /<li class="turn-system" id="ahd-turns"/);
  assert.match(html, /<div class="tl-summary"><span class="tl-badge text-clean">Healthy<\/span>/);
  assert.match(html, /Last turn <b>T44<\/b> <em class="text-clean">clean<\/em>, 1m 58s/);
  assert.match(html, /Next turn <b>T45<\/b> <span class="tl-count" data-countdown="2026-10-08T14:00:00\+00:00">in 8 min<\/span>/);
  assert.match(html, /24 h: 95\.8% on time, 95\.8% clean, median 2m 03s/);
  assert.equal((html.match(/class="checkpoint-explorer"/g) || []).length, 1);
  assert.match(html, /Pinch to zoom/);
  assert.match(html, /<details class="turn-details"><summary>Health history and work schedules<\/summary><table class="th-table">/);
  const details = html.slice(html.indexOf('<details'));
  assert.match(details, /<td>23 <small>\(95\.8%\)<\/small><\/td><td>26 <small>\(60\.4%\)<\/small><\/td>/);
  assert.match(details, /Periodic work/);
  assert.match(details, /Every 12 turns/);
  assert.match(details, /Between turns/);
  assert.match(details, /At :15, :30 and :45 past each hour/);
  assert.match(details, /not tracked on this page yet/);
  assert.ok(html.indexOf('checkpoint-explorer') < html.indexOf('<details'));
  for (const old of ['turn-track', 'pw-track', 'th-tiles', 'Hourly schedule', 'data-scroll-now']) assert.ok(!html.includes(old), old);
  assert.match(html, /Recent: T44 clean/);
  assert.match(html, /Coming up: T45 at <time datetime="2026-10-08T14:00:00.000Z" data-local="short">/);
});

test('timeline model spans the window from feed data, groups heavy work and lists sub-hour minutes', async () => {
  const { data } = await turnSnapshot(null, async () => Response.json({ ...feed(), subhour }));
  const now = Date.parse('2026-10-08T13:52:00Z');
  const model = timelineModel(data, now);
  assert.deepEqual(model.turns[0], { at: Date.parse('2026-10-08T13:00:00Z'), turn: 44, state: 'clean', attempts: [{turn:44,outcome:'clean',seconds:118.4}] });
  assert.deepEqual(model.turns[1], { at: Date.parse('2026-10-08T14:00:00Z'), turn: 45, state: 'upcoming' });
  assert.ok(model.turns.at(-1).at >= now + 6 * 3_600_000);
  assert.ok(model.turns.every((t, i) => i === 0 || t.at > model.turns[i - 1].at));
  assert.deepEqual(model.marks.map((m) => [m.turn, m.labels]), [[36, ['Government bond auctions', 'Quarterly savings interest']], [48, ['Government bond auctions']]]);
  assert.deepEqual(model.subhour, [{ minute: 15, labels: ['Market update'] }, { minute: 30, labels: ['Market update', 'Half-hour update'] }, { minute: 45, labels: ['Market update'] }]);
  const embedded = renderTurnStatus({ data }, now).match(/data-turn-timeline="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  assert.deepEqual(JSON.parse(embedded), model);
});

test('an older feed without the new sections still renders the summary and timeline', () => {
  const { health, schedule, periodic, ...old } = feed();
  const html = renderTurnStatus({ failed: false, data: old }, Date.parse('2026-10-08T13:52:00Z'));
  assert.match(html, /tl-summary/);
  assert.match(html, /Last turn <b>T44<\/b> <em class="text-clean">clean<\/em>, 1m 58s/);
  assert.match(html, /data-turn-timeline/);
  assert.doesNotMatch(html, /th-table|Periodic work|Between turns|Next turn/);
});

test('a paused world and a running turn are described without projected times', async () => {
  const { periodic, ...base } = feed();
  const paused = { ...base, subhour, schedule: { paused: true, runningTurn: null, nextTurn: 45, nextAt: null } };
  const pausedHtml = renderTurnStatus({ data: paused }, Date.parse('2026-10-08T13:52:00Z'));
  assert.match(pausedHtml, /No turns scheduled while the world is paused/);
  assert.match(pausedHtml, /tl-badge text-missed">Paused/);
  const model = timelineModel(paused, Date.parse('2026-10-08T13:52:00Z'));
  assert.ok(model.paused && model.turns.every((t) => t.state !== 'upcoming'));
  const running = { ...base, generatedAt: '2026-10-08T14:01:00Z', schedule: { paused: false, runningTurn: 45, nextTurn: 46, nextAt: '2026-10-08T15:00:00Z' } };
  const now = Date.parse('2026-10-08T14:02:00Z');
  assert.match(renderTurnStatus({ data: running }, now), /<b>T45<\/b> running now\. Next turn <b>T46<\/b>/);
  assert.deepEqual(timelineModel(running, now).turns.slice(1, 3).map((t) => [t.turn, t.state]), [[45, 'running'], [46, 'upcoming']]);
});

test('timeline geometry keeps now fixed at one third and thins labels on narrow widths', () => {
  const now = Date.parse('2026-10-08T13:52:00Z');
  for (const width of [1280, 390, 320]) {
    assert.ok(Math.abs(xFor(now, now, 0, width) - width / 3) < 1e-9);
    assert.ok(Math.abs(xFor(now + 1000, now + 1000, 0, width) - width / 3) < 1e-9);
  }
  assert.ok(xFor(now - 3 * HOUR, now, 0, 900) === 0 && xFor(now + 6 * HOUR, now, 0, 900) === 900);
  assert.equal(labelStep(100, 50), 1);
  assert.equal(labelStep(29, 50), 2);
  assert.equal(labelStep(14, 50), 4);
  const measure = (t) => t.length * 6;
  const items = [0, 30, 60, 300].map((x) => ({ x, text: 'Government bond auctions +2' }));
  const placed = placeLabels(items, 0, 320, measure);
  assert.ok(placed.length >= 1);
  for (let i = 1; i < placed.length; i += 1) assert.ok(placed[i].start >= placed[i - 1].start + placed[i - 1].width);
  assert.ok(placed.every((p) => p.start >= 0 && p.start + p.width <= 320));
  assert.ok(placed.some((p) => p.text.endsWith('...')));
  assert.equal(fitText(measure, 'Short', 100), 'Short');
});

test('sub-hour ticks are drawn from the clock and countdowns read naturally', () => {
  const from = Date.parse('2026-10-08T12:50:00Z');
  const to = Date.parse('2026-10-08T14:20:00Z');
  const ticks = subhourTimes([{ minute: 15, labels: ['a'] }, { minute: 30, labels: ['a', 'b'] }, { minute: 45, labels: ['a'] }], from, to);
  assert.deepEqual(ticks.map((t) => new Date(t.at).toISOString().slice(11, 16)), ['13:15', '13:30', '13:45', '14:15']);
  assert.deepEqual(ticks.map((t) => t.weight), [1, 2, 1, 1]);
  assert.equal(countdown(8 * 60_000 + 5_000), 'in 8:05');
  assert.equal(countdown(65 * 60_000), 'in 1h 05m');
  assert.equal(countdown(-1), 'due now');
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
  const page = await (await worker.fetch(new Request('https://status.lakesidegames.net/'), env)).text();
  assert.match(page, /<script type="module" src="\/status\/assets\/turn-timeline.js"><\/script>/);
  assert.ok(!/<script>/.test(await (await worker.fetch(new Request('https://status.lakesidegames.net/'), env)).text()));
});


test('pinch zoom preserves the time under the fingers and clamps to one through 24 hours', () => {
  assert.deepEqual(zoomWindow(0,6*HOUR,2*HOUR,.5),{from:HOUR,span:3*HOUR});
  assert.equal(zoomWindow(0,HOUR,0,.1).span,HOUR);
  assert.equal(zoomWindow(0,24*HOUR,0,10).span,24*HOUR);
});
test('between-turn checkpoints never infer a successful outcome and respect pause', () => {
  const model={turns:[{at:HOUR,turn:1,state:'clean'}],subhour:[{minute:30,labels:['Markets','Half-hour']}],paused:false};
  const points=checkpoints(model,0,2*HOUR,HOUR);
  assert.equal(points.filter(p=>p.kind==='update').length,2);
  assert.ok(points.filter(p=>p.kind==='update').every(p=>p.state==='unobserved'));
  model.paused=true;
  assert.equal(checkpoints(model,0,2*HOUR,HOUR).filter(p=>p.kind==='update').length,1);
});


test('completion animation follows recorded transitions and never clock passage', () => {
  const old={turns:[{at:1,state:'upcoming'},{at:2,state:'running'},{at:3,state:'clean'}]};
  const next={turns:[{at:1,state:'clean'},{at:2,state:'aborted'},{at:3,state:'clean'},{at:4,state:'clean'}]};
  assert.deepEqual(completedTransitions(old,next),[1,2]);
  assert.deepEqual(completedTransitions(next,next),[]);
});


test('status refresh permits same-origin fetches while retaining a restrictive policy', async () => {
  const {default:worker}=await import('../src/worker.js');
  const response=await worker.fetch(new Request('https://status.example/unknown'),{});
  assert.match(response.headers.get('Content-Security-Policy'),/connect-src 'self';/);
  assert.match(response.headers.get('Content-Security-Policy'),/default-src 'none';/);
});


test('observed quarter-hour outcomes preserve safe fields and exclude raw error details', async () => {
  const snapshot=await turnSnapshot(null,async()=>Response.json({...feed(),subhour:{...subhour,observed:true,runs:[{id:'markets',at:'2026-10-08T13:15:00Z',startedAt:'2026-10-08T13:15:01Z',state:'degraded',durationMs:1200,turn:44,corpsRepriced:7,failures:['growth','private error'],error:'private exception'}]}}));
  const model=timelineModel(snapshot.data,Date.parse('2026-10-08T13:52:00Z'));
  assert.ok(!JSON.stringify(model).includes('private'));
  const point=checkpoints(model,Date.parse('2026-10-08T13:00:00Z'),Date.parse('2026-10-08T14:00:00Z'),Date.parse('2026-10-08T13:52:00Z')).find(p=>p.kind==='update');
  assert.equal(point.state,'degraded');assert.equal(point.runs[0].durationMs,1200);
});
test('a newly observed quarter-hour completion animates once, without animating old history', () => {
  const old={turns:[],generatedAt:100,checkpointRuns:[]};
  const next={turns:[],checkpointRuns:[{id:'markets',at:120,startedAt:120,state:'clean'},{id:'markets',at:10,startedAt:10,state:'clean'}]};
  assert.deepEqual(completedTransitions(old,next),[120]);
  assert.deepEqual(completedTransitions(next,next),[]);
});

test('A World Divided requires successful application health rather than a successful HTML page', async () => {
  const awd = SERVICES.find((s) => s.key === 'awd');
  assert.ok(awd);
  assert.equal(awd.url, 'https://world.ahousedividedgame.com/api/health');
  assert.equal((await probe(awd, async () => Response.json({ status: 'degraded', checks: { app: 'failed' } }))).state, 'down');
  assert.equal((await probe(awd, async () => Response.json({ status: 'ok', checks: { app: 'ok' } }))).state, 'up');
});
test('sign-in and downloads require a healthy JSON body, not only a 200', async () => {
  const signIn = SERVICES.find(s => s.key === 'accounts');
  const downloads = SERVICES.find(s => s.key === 'downloads');
  assert.equal((await probe(signIn, async () => Response.json({ ok: false }))).state, 'down');
  assert.equal((await probe(signIn, async () => Response.json({ ok: true }))).state, 'up');
  assert.equal((await probe(downloads, async () => Response.json({}))).state, 'down');
  assert.equal((await probe(downloads, async () => Response.json({ products: { ahdclient: {} } }))).state, 'up');
  assert.equal((await probe(downloads, async () => new Response('<html>'))).state, 'down');
});

test('a delayed feed shows recorded turns without an old countdown', () => {
  const html = renderTurnStatus({ data: feed(), failed: true }, Date.parse('2026-10-08T13:52:00Z'));
  assert.match(html, /The current schedule is unavailable/);
  assert.match(html, /Last turn <b>T44<\/b>/);
  assert.doesNotMatch(html, /Next turn <b>|data-countdown|Coming up:/);
});
