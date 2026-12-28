import { validate, publicExtras } from './turns.js';

export const SERVICES = [
  { key: 'ahd', name: 'A House Divided', note: 'Game application', accent: '#e8b04a', group: 'Games', url: 'https://www.ahousedividedgame.com/api/health', jsonHealth: true },
  { key: 'awd', name: 'A World Divided', note: 'World game server', accent: '#66cc33', group: 'Games', url: 'https://world.ahousedividedgame.com/api/health', jsonHealth: true },
  { key: 'grand-century', name: 'Grand Century', note: 'Browser game', accent: '#7d9ad8', group: 'Games', url: 'https://lakesidegames.net/games/grand-century/' },
  { key: 'accounts', name: 'Sign-in', note: 'Lakeside and Discord sign-in', accent: '#7f96c8', group: 'Accounts and downloads', url: 'https://auth.ahousedividedgame.com/healthz', healthy: (h) => h.ok === true },
  { key: 'downloads', name: 'Downloads', note: 'Desktop and mobile apps', accent: '#45c4a4', group: 'Accounts and downloads', url: 'https://lakesidegames.net/download/releases.json', healthy: (h) => Boolean(h.products) },
  { key: 'mail', name: 'Account email', note: 'Password reset and confirmation emails', accent: '#c9a45b', group: 'Accounts and downloads', url: 'https://mail.lakesidegames.net/healthz', healthy: (h) => h.ok === true },
  { key: 'cdn', name: 'Game media', note: 'Maps, images and portraits', accent: '#5bb9c9', group: 'Accounts and downloads', url: 'https://cdn.ahousedividedgame.com/static/maps/uk-nuts1.json' },
  { key: 'site', name: 'Lakeside Games website', note: 'Studio website and news', accent: '#f2842f', group: 'Accounts and downloads', url: 'https://lakesidegames.net/' },
  { key: 'ask', name: 'Ask Lakeside', note: 'Answers about the games', accent: '#a9badf', group: 'Help', url: 'https://ask.lakesidegames.net/healthz' },
  { key: 'docs', name: 'Docs', note: 'Game guides and reference', accent: '#a9badf', group: 'Help', url: 'https://docs.lakesidegames.net/' },
  { key: 'wiki', name: 'A House Divided Wiki', note: 'Community wiki', accent: '#e8b04a', group: 'Help', url: 'https://wiki.ahousedividedgame.com/' }
];
export const GROUPS = ['Games', 'Accounts and downloads', 'Help'];
const FEED = 'https://lakesidegames.net/status/ahd-turns.json';
const MINUTE = 60_000;

export async function attempt(service, fetcher = fetch, timeoutMs = 6000) {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(service.url, {
      redirect: 'follow', signal: controller.signal,
      headers: { 'User-Agent': 'Lakeside-Status/1.0', 'Cache-Control': 'no-cache' },
      cf: { cacheTtl: 0, cacheEverything: false }
    });
    let ok = response.ok;
    if (ok && service.jsonHealth) {
      const health = await response.json();
      ok = health.status === 'ok' && health.checks?.app === 'ok';
    } else if (ok && service.healthy) {
      ok = await response.json().then(service.healthy, () => false);
    } else {
      await response.body?.cancel();
    }
    return { url: service.url, ok, ms: Date.now() - start, status: response.status, reason: ok ? null : 'Unexpected response' };
  } catch (error) {
    return { url: service.url, ok: false, ms: Date.now() - start, status: null,
      reason: controller.signal.aborted ? 'Timeout' : 'Connection failed',
      errorType: String(error?.name ?? 'Error').slice(0, 80),
      errorCode: String(error?.cause?.code ?? error?.code ?? '').slice(0, 80) };
  } finally { clearTimeout(timer); }
}

export async function probe(service, fetcher = fetch, timeoutMs = 6000) {
  const attempts = [await attempt(service, fetcher, timeoutMs)];
  if (!attempts[0].ok) attempts.push(await attempt(service, fetcher, timeoutMs));
  const last = attempts.at(-1);
  return { key: service.key, state: last.ok ? (attempts.length > 1 ? 'degraded' : 'up') : 'down',
    up: last.ok ? 1 : 0, ms: last.ms, status: last.status,
    reason: attempts.length > 1 && last.ok ? 'Recovered on retry' : last.reason, attempts };
}

export async function turnSnapshot(previous, fetcher = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetcher(FEED, { redirect: 'manual', signal: controller.signal,
      headers: { 'User-Agent': 'Lakeside-Status/1.0', 'Cache-Control': 'no-cache' }, cf: { cacheTtl: 0 } });
    if (!response.ok) throw new Error('Feed unavailable');
    const body = await response.text();
    if (body.length > 256_000) throw new Error('Feed too large');
    const data = validate(JSON.parse(body));
    // Only the public contract is retained, even if a producer adds extra fields.
    return { failed: false, data: {
      version: 1, generatedAt: data.generatedAt, intervalMinutes: data.intervalMinutes,
      sinceTurn: Number.isInteger(data.sinceTurn) ? data.sinceTurn : null,
      slots: data.slots.map(s => ({ at: s.at, state: s.state, attempts: s.attempts.map(a => ({
        turn: a.turn, startedAt: a.startedAt, durationMs: a.durationMs, outcome: a.outcome
      })) })),
      ...publicExtras(data)
    } };
  } catch (error) {
    console.warn('Turn feed refresh failed', error?.name, error?.message);
    return { failed: true, data: previous?.data ?? null };
  } finally { clearTimeout(timer); }
}

export async function collect(env, now = Date.now()) {
  const previous = await env.DB.prepare("SELECT value FROM state WHERE key = 'snapshot'").first('value');
  const last = previous ? JSON.parse(previous) : null;
  const [checks, turns] = await Promise.all([
    Promise.all(SERVICES.map(s => probe(s))), turnSnapshot(last?.turns)
  ]);
  const ts = Math.floor(now / MINUTE) * MINUTE;
  const date = new Date(ts).toISOString().slice(0, 10);
  const statements = [];
  for (const c of checks) {
    statements.push(env.DB.prepare('INSERT INTO samples(service, ts, up, state, ms, status, reason, attempts) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(service,ts) DO NOTHING')
      .bind(c.key, ts, c.up, c.state, c.ms, c.status, c.reason, JSON.stringify(c.attempts)));
    statements.push(env.DB.prepare('INSERT INTO days(service,date,up,total) SELECT ?,?,?,1 WHERE changes()>0 ON CONFLICT(service,date) DO UPDATE SET up=up+excluded.up,total=total+1')
      .bind(c.key, date, c.up));
  }
  const snapshot = { checkedAt: new Date(now).toISOString(), checks, turns };
  statements.push(env.DB.prepare("INSERT INTO state(key,value) VALUES('snapshot',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(snapshot)));
  // Retain detailed evidence for 90 days; daily history remains inexpensive to read.
  statements.push(env.DB.prepare('DELETE FROM samples WHERE ts < ?').bind(ts - 90 * 86400_000));
  statements.push(env.DB.prepare('DELETE FROM days WHERE date < ?').bind(new Date(ts - 90 * 86400_000).toISOString().slice(0, 10)));
  await env.DB.batch(statements);
  return snapshot;
}

export function view(snapshot, days, now = Date.now()) {
  const stale = !snapshot || now - Date.parse(snapshot.checkedAt) > 5 * MINUTE;
  const groups = GROUPS.map(label => ({ label, services: SERVICES.filter(s => s.group === label).map(s => {
    const check = snapshot?.checks.find(c => c.key === s.key);
    const history = Array.from({ length: 90 }, (_, i) => {
      const date = new Date(now - (89 - i) * 86400_000).toISOString().slice(0, 10);
      const row = days.find(d => d.service === s.key && d.date === date);
      return { date, up: row?.up ?? 0, total: row?.total ?? 0 };
    });
    const totals = history.reduce((a, d) => ({ up: a.up + d.up, total: a.total + d.total }), { up: 0, total: 0 });
    return { ...s, state: stale ? 'unknown' : check?.state ?? 'unknown', history,
      uptime: totals.total ? totals.up / totals.total * 100 : null,
      checks: totals.total, measuredDays: history.filter(d => d.total).length };
  }) }));
  const states = groups.flatMap(g => g.services.map(s => s.state));
  return { checkedAt: snapshot?.checkedAt ?? new Date(now).toISOString(), groups,
    overall: stale || states.includes('unknown') ? 'unknown' : states.includes('down') ? 'down' : states.includes('degraded') ? 'degraded' : 'up' };
}
