import { collect, view } from './monitor.js';
import { render } from './render.js';

const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; base-uri 'none'; frame-ancestors 'none'"
};
export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(collect(env, event.scheduledTime)); },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/status/assets/')) return env.ASSETS.fetch(request);
    // Browsers ask the root for these regardless of the page's link tags.
    if (url.pathname === '/favicon.ico' || url.pathname === '/apple-touch-icon.png') {
      return env.ASSETS.fetch(new Request(new URL('/status/assets' + url.pathname, url), request));
    }
    if (url.pathname === '/internal/collect' && request.method === 'POST') {
      if (!env.COLLECT_TOKEN || request.headers.get('Authorization') !== `Bearer ${env.COLLECT_TOKEN}`) return new Response('Unauthorized', { status: 401, headers });
      await collect(env);
      return new Response('Collected', { headers });
    }
    if (!['/', '/status', '/status/', '/api/status'].includes(url.pathname) || !['GET', 'HEAD'].includes(request.method)) return new Response('Not found', { status: 404, headers });
    const [raw, rows] = await Promise.all([
      env.DB.prepare("SELECT value FROM state WHERE key='snapshot'").first('value'),
      env.DB.prepare('SELECT service,date,up,total FROM days').all()
    ]);
    const snapshot = raw ? JSON.parse(raw) : null;
    const data = view(snapshot, rows.results);
    if (url.pathname === '/api/status') {
      const services = data.groups.flatMap(g => g.services.map(s => ({ key: s.key, state: s.state, uptime: s.uptime, history: s.history })));
      return Response.json({ checkedAt: snapshot?.checkedAt ?? null, overall: data.overall, services, turns: snapshot?.turns ?? { failed: true, data: null } }, { headers });
    }
    return new Response(request.method === 'HEAD' ? null : render(data, null, snapshot?.turns), { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
  }
};
