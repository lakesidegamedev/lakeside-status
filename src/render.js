import { renderTurnStatus } from './turns.js';
const HISTORY_DAYS = 90;
const CACHE_MS = 60_000;
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// One glyph per state. Deliberately not a pulsing dot: a small filled square
// (up), a hollow ring (degraded), a struck bar (down) read at a glance without
// animation.
function stateMark(state) {
  if (state === 'unknown') return '<span class="mk deg" aria-hidden="true"></span>';
  if (state === 'up') return '<span class="mk up" aria-hidden="true"></span>';
  if (state === 'degraded') return '<span class="mk deg" aria-hidden="true"></span>';
  return '<span class="mk down" aria-hidden="true"></span>';
}
function stateWord(state) {
  if (state === 'unknown') return 'Awaiting checks';
  return state === 'up' ? 'Operational' : state === 'degraded' ? 'Recovered on retry' : 'Not responding';
}

function headline(overall) {
  if (overall === 'unknown') return { big: 'Monitoring delayed', sub: 'Fresh service checks are unavailable. The last recorded history is shown below.' };
  if (overall === 'up') return { big: 'All systems operational', sub: 'Everything is running normally.' };
  if (overall === 'degraded') return { big: 'Services responding after retry', sub: 'Some checks needed a retry. All services responded to their latest check.' };
  return { big: 'Service disruption', sub: 'One or more services did not respond successfully to two checks.' };
}

function render(data, nowIso, turns) {
  const h = headline(data.overall);
  const checkedIso = data.checkedAt || nowIso || new Date().toISOString();
  const dayClass = (d) => {
    if (!d.total) return 'nd';                 // no data
    if (d.up === d.total) return 'ok';
    if (d.up === 0) return 'dn';
    return 'pt';                               // partial
  };
  const floor2 = (u) => `${(Math.floor(u * 100) / 100).toFixed(2)}%`;
  const dayTitle = (d) => `${d.date}: ${d.total ? `${floor2((d.up / d.total) * 100)} up, ${d.up} of ${d.total} checks` : 'no observations'}`;
  const bar = (s) => `<span class="uptrack" role="img" aria-label="${esc(s.name)}: ${HISTORY_DAYS} day uptime history, ${s.measuredDays} ${s.measuredDays === 1 ? 'day' : 'days'} with observations">` +
    s.history.map((d) => `<i class="d ${dayClass(d)}" title="${esc(dayTitle(d))}"></i>`).join('') +
    `</span>`;
  const pct = (s) => (s.uptime == null
    ? '<span class="up-pct"><span class="nd-pct">Collecting</span></span>'
    : `<span class="up-pct"><b>${floor2(s.uptime)}</b> uptime<small>${s.measuredDays} measured ${s.measuredDays === 1 ? 'day' : 'days'}, ${s.checks.toLocaleString('en-US')} checks</small></span>`);

  const rows = data.groups.map((g) => `
      <section class="grp">
        <h2 class="grp-label">${esc(g.label)}</h2>
        <ul class="svc-list">
          ${g.services.map((s) => `
          <li class="svc" style="--svc:${esc(s.accent)}">
            <span class="svc-spine" aria-hidden="true"></span>
            <div class="svc-main">
              <div class="svc-head">
                <span class="svc-name">${esc(s.name)}<em>${esc(s.note)}</em></span>
                <span class="svc-state s-${s.state}">${stateMark(s.state)}${stateWord(s.state)}</span>
              </div>
              ${bar(s)}
              <div class="svc-foot">
                <span class="up-lo">${HISTORY_DAYS} days ago</span>
                ${pct(s)}
                <span class="up-hi">today</span>
              </div>
            </div>
          </li>${s.key === 'ahd' ? renderTurnStatus(turns) : ''}`).join('')}
        </ul>
      </section>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>System status - Lakeside Games</title>
<meta name="description" content="Current operational status of Lakeside Games services.">
<meta name="robots" content="noindex">
<noscript><meta http-equiv="refresh" content="60"></noscript>

<link rel="icon" type="image/svg+xml" href="/status/assets/status-mark.svg">
<link rel="icon" type="image/png" sizes="32x32" href="/status/assets/favicon-32.png">
<link rel="apple-touch-icon" href="/status/assets/apple-touch-icon.png">
<meta name="theme-color" content="#141F3A">
<link rel="preload" href="/status/assets/fonts/fira-sans-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/status/assets/fonts/fira-sans-800.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/status/assets/site.css">
<script src="/status/assets/local-time.js" defer></script>
<script src="/status/assets/nav.js" defer></script>
<script type="module" src="/status/assets/turn-timeline.js"></script>
<style>
  .ov-unknown { --wl: #a0a8b3; } .s-unknown { color: var(--text-3); }
  :root { --track-nd: rgba(234,240,246,0.08); }
  .st-wrap { max-width: 760px; margin: 0 auto; padding: 0 24px; }

  /* Overall banner: the headline IS the status. No badge, no pulse. A single
     waterline underscores it, tinted by state. */
  .banner { padding: 30px 0 26px; }
  .banner .eyebrow { font-size: 0.74rem; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; color: var(--text-3); margin-bottom: 14px; }
  .banner h1 { font-size: clamp(2rem, 5vw, 2.9rem); font-weight: 800; letter-spacing: -1.1px; line-height: 1.05; text-wrap: balance; }
  .banner p { color: var(--text-2); margin-top: 10px; font-size: 1.02rem; }
  .waterline { position: relative; height: 2px; margin-top: 22px; border-radius: 2px;
    background: linear-gradient(90deg, var(--wl) 0%, color-mix(in srgb, var(--wl) 30%, transparent) 60%, transparent 100%); }
  .waterline::after { content: ''; position: absolute; left: 0; width: 34%; top: 3px; height: 20px; opacity: 0.5;
    background: linear-gradient(180deg, color-mix(in srgb, var(--wl) 22%, transparent), transparent 82%);
    -webkit-mask-image: repeating-linear-gradient(180deg,#000 0 2px,transparent 2px 7px); mask-image: repeating-linear-gradient(180deg,#000 0 2px,transparent 2px 7px); }
  .ov-up { --wl: #35c98b; }
  .ov-degraded { --wl: #e8b45c; }
  .ov-down { --wl: #e0655a; }

  .grp { padding: 26px 0 4px; }
  .grp-label { font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.9px; color: var(--text-3); margin-bottom: 8px; }
  .svc-list { list-style: none; margin: 0; padding: 0; }
  .svc { display: grid; grid-template-columns: 3px 1fr; align-items: stretch; gap: 16px;
    padding: 18px 0; border-top: 1px solid var(--border); }
  .grp .svc:first-child { border-top: none; }
  .svc-spine { width: 3px; border-radius: 2px; background: var(--svc); opacity: 0.85; }
  .svc-main { min-width: 0; }
  .svc-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
  .svc-name { font-weight: 650; font-size: 1rem; letter-spacing: -0.2px; display: flex; flex-direction: column; gap: 1px; }
  .svc-name em { font-style: normal; font-weight: 400; font-size: 0.82rem; color: var(--text-3); }
  .svc-state { display: inline-flex; align-items: center; gap: 8px; font-size: 0.84rem; font-weight: 600; white-space: nowrap; }
  .s-up { color: #35c98b; } .s-degraded { color: #e8b45c; } .s-down { color: #e0655a; }
  .mk { width: 9px; height: 9px; display: inline-block; flex-shrink: 0; }
  .mk.up { background: #35c98b; border-radius: 2px; }
  .mk.deg { border: 2px solid #e8b45c; border-radius: 50%; }
  .mk.down { background: #e0655a; height: 3px; align-self: center; }

  /* 90 day uptime track: one slim bar per day, colored by that day's health. */
  .uptrack { display: flex; gap: 2px; margin: 12px 0 7px; height: 30px; align-items: stretch; }
  .uptrack .d { flex: 1 1 0; min-width: 0; border-radius: 1.5px; background: var(--track-nd); }
  .uptrack .d.ok { background: #35c98b; }
  .uptrack .d.pt { background: #e8b45c; }
  .uptrack .d.dn { background: #e0655a; }
  .uptrack .d.nd { background: var(--track-nd); }
  .svc-foot { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; font-size: 0.74rem; color: var(--text-3); }
  .up-pct { color: var(--text-2); font-variant-numeric: tabular-nums; text-align: center; display: flex; flex-direction: column; align-items: center; line-height: 1.35; }
  .up-pct b { font-weight: 650; color: var(--text); font-size: 0.86rem; }
  .up-pct small { font-size: 0.68rem; color: var(--text-3); }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
  .turn-system { scroll-margin-top: 16px; }
  .th-sub { font-size: 0.8rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.7px; color: var(--text-3); margin: 22px 0 0; }
  .th-table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 0.8rem; font-variant-numeric: tabular-nums; }
  .th-table th, .th-table td { padding: 6px 0; border-top: 1px solid var(--border); text-align: right; }
  .th-table thead th { border-top: none; font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.7px; color: var(--text-3); font-weight: 600; }
  .th-table th[scope="row"] { text-align: left; font-weight: 500; color: var(--text-2); padding-right: 10px; }
  .th-table td { color: var(--text); width: 26%; }
  .th-table small { font-size: 0.72rem; color: var(--text-3); }
  .nd-pct { color: var(--text-3); font-style: italic; }
  .turn-system { margin: 8px 0 24px 19px; padding: 20px; border: 1px solid var(--border); border-radius: 10px; background: linear-gradient(135deg, rgba(139,118,246,0.07), transparent 65%); }
  .turn-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; }
  .turn-eyebrow { font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.8px; color: var(--text-3); }
  .turn-heading h3 { font-size: 1.08rem; font-weight: 700; margin: 5px 0 0; letter-spacing: -0.2px; }
  .turn-badge { font-size: 0.74rem; font-weight: 600; white-space: nowrap; padding-top: 4px; }
  .turn-desc { font-size: 0.83rem; line-height: 1.6; color: var(--text-2); margin: 12px 0; }
  .ts-clean { background: #159947; } .ts-degraded { background: #bf8300; } .ts-aborted { background: #dd393d; }
  .ts-missed { background: #a0a8b3; } .ts-running { background: #7150ed; }
  .text-clean { color: #35c98b; } .text-degraded { color: #e8b45c; } .text-aborted { color: #e0655a; }
  .text-missed, .ts-delayed { color: var(--text-3); } .text-running { color: #ad99ff; }
  .turn-date { color: var(--text-2); }
  .tl-summary { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 16px; margin-top: 14px; font-size: 0.84rem; color: var(--text-2); font-variant-numeric: tabular-nums; }
  .tl-summary b { color: var(--text); font-weight: 650; }
  .tl-summary em { font-style: normal; font-weight: 600; }
  .tl-badge { font-size: 0.74rem; font-weight: 700; padding: 2px 9px; border-radius: 99px; border: 1px solid currentColor; }
  .tl-count { color: var(--text); }
  .tl-day { color: var(--text-3); }
  .tl-wrap { margin-top: 10px; min-width: 0; }
  .tl-canvas { display: none; width: 100%; height: 124px; }
  .tl-wrap.is-live .tl-canvas { display: block; }
  .tl-fallback { font-size: 0.8rem; line-height: 1.6; color: var(--text-2); margin: 10px 0; }
  .tl-wrap.is-live .tl-fallback { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
  .tl-legend { display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 8px 0 4px; font-size: 0.72rem; color: var(--text-2); }
  .tl-legend span { display: inline-flex; align-items: center; gap: 6px; }
  .tl-dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
  .tl-clean { background: #35c98b; } .tl-degraded { background: #e8b45c; } .tl-aborted { background: #e0655a; } .tl-running { background: #4cc3fc; }
  .tl-upcoming { border: 2px solid rgba(226,236,246,0.55); }
  .tl-tick { width: 6px; height: 6px; background: #2dd4bf; }
  .tl-mark { width: 2px; height: 8px; background: var(--text-2); display: inline-block; }
  .tl-list { list-style: none; padding: 0; margin: 8px 0 0; }
  .tl-list li { padding: 8px 0; border-top: 1px solid var(--border); font-size: 0.78rem; line-height: 1.55; color: var(--text-2); display: flex; flex-wrap: wrap; gap: 2px 10px; }
  .tl-list strong { color: var(--text); font-weight: 600; }
  .tl-list .tl-cad { color: var(--text-3); }
  .tl-list span:not(.tl-cad) { flex-basis: 100%; }
  .tl-outcomes { list-style: none; padding: 8px 0 0; max-height: 200px; overflow-y: auto; }
  .tl-outcomes li { padding: 7px 0; border-top: 1px solid var(--border); line-height: 1.5; }
  .turn-details > summary { font-weight: 600; color: var(--text-2); }
  .turn-details[open] > summary { margin-bottom: 4px; }
  .turn-stamp { font-size: 0.7rem; color: var(--text-3); margin-top: 8px; }
  .turn-details { margin-top: 12px; font-size: 0.75rem; color: var(--text-2); }
  .turn-details summary { cursor: pointer; width: fit-content; }
  @media (max-width: 520px) { .turn-system { margin-left: 0; padding: 16px; } .turn-heading { flex-direction: column; gap: 3px; } }
  @media (max-width: 520px) { .svc-name em { display: none; } .th-table { font-size: 0.76rem; } .th-table small { display: block; } .tl-summary { gap: 6px 12px; } }

  .st-foot { border-top: 1px solid var(--border); margin-top: 34px; padding: 22px 0 44px;
    display: flex; justify-content: space-between; flex-wrap: wrap; gap: 10px; font-size: 0.84rem; color: var(--text-3); }
  .st-foot a { color: var(--text-2); text-decoration: none; }
  .st-foot a:hover { color: var(--text); }
  .st-foot .stamp { font-variant-numeric: tabular-nums; }
</style>
<link rel="stylesheet" href="/status/assets/status.css">
</head>
<body id="top">
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="https://lakesidegames.net/" aria-label="Lakeside Games, home">
      <img src="/status/assets/lakeside-mark.svg" alt="" width="30" height="30">
      <span>Lakeside Games</span>
    </a>
    <button class="nav-toggle" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="site-nav">
      <svg width="19" height="19" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="2" y1="4.5" x2="16" y2="4.5"></line><line x1="2" y1="9" x2="16" y2="9"></line><line x1="2" y1="13.5" x2="16" y2="13.5"></line></svg>
    </button>
    <nav class="site-nav" id="site-nav" aria-label="Primary">
      <details class="nav-games">
        <summary>Games
          <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5"/></svg>
        </summary>
        <div class="nav-games-menu">
          <div class="nav-menu-head"><span>Four games</span><a href="https://lakesidegames.net/games/">All games</a></div>
          <a class="nav-game" href="https://lakesidegames.net/a-house-divided/"><span class="dot" style="--dot:var(--ahd)"></span><span><b>A House Divided</b><small>Political MMO · Browser and app</small></span></a>
          <a class="nav-game" href="https://lakesidegames.net/corporate-warfare/"><span class="dot" style="--dot:var(--ink)"></span><span><b>Corporate Warfare</b><small>Economic strategy · Phone and desktop</small></span></a>
          <a class="nav-game" href="https://lakesidegames.net/grand-century/"><span class="dot" style="--dot:var(--century)"></span><span><b>Grand Century</b><small>Grand strategy · Browser</small></span></a>
          <a class="nav-game" href="https://lakesidegames.net/margin-of-victory/"><span class="dot" style="--dot:var(--election)"></span><span><b>Margin of Victory</b><small>Election strategy · Browser</small></span></a>
        </div>
      </details>
      <a href="https://lakesidegames.net/services/">Services</a>
      <a href="https://lakesidegames.net/news/">News</a>
      <a href="https://www.patreon.com/AHouseDividedGame" rel="noopener">Store</a>
      <a href="https://lakesidegames.net/download/">Download</a>
      <a href="https://lakesidegames.net/about/">About</a>
      <a class="nav-account" href="https://lakesidegames.net/account">Account</a>
    </nav>
  </div>
</header>

<main id="main" class="st-wrap">


  <div class="banner ov-${data.overall}">
    <div class="eyebrow">System status</div>
    <h1>${esc(h.big)}</h1>
    <p>${esc(h.sub)}</p>
    <div class="waterline"></div>
  </div>

  ${rows}
  <aside class="monitor-note"><h2>About these measurements</h2><p>Checks run every minute, with a retry after a failed response. Uptime is the share of checks that responded successfully.</p><p>Monitoring began October 8, 2026. Gray bars mean no observations. Older records from the previous monitor are kept for audit and excluded from these percentages.</p></aside>

  <div class="st-foot"><span>Independent service monitoring</span><span class="stamp">Last checked <time datetime="${esc(checkedIso)}" data-local="full">${esc(checkedIso.slice(0, 16).replace('T', ' '))} UTC</time></span></div>
</main>

<footer class="site-footer">
  <div class="wrap">
    <div class="footer-grid">
      <div class="footer-brand">
        <a class="brand" href="https://lakesidegames.net/" aria-label="Lakeside Games, home">
          <img src="/status/assets/lakeside-mark.svg" alt="" width="28" height="28">
          <span>Lakeside Games</span>
        </a>
        <p>An independent studio making deep simulation games about politics, business, and the systems underneath them.</p>
      </div>
      <div>
        <h2>Games</h2>
        <ul>
          <li><a href="https://lakesidegames.net/a-house-divided/">A House Divided</a></li>
          <li><a href="https://lakesidegames.net/corporate-warfare/">Corporate Warfare</a></li>
          <li><a href="https://lakesidegames.net/grand-century/">Grand Century</a></li>
          <li><a href="https://lakesidegames.net/margin-of-victory/">Margin of Victory</a></li>
        </ul>
      </div>
      <div>
        <h2>Studio</h2>
        <ul>
          <li><a href="https://lakesidegames.net/about/">About</a></li>
          <li><a href="https://lakesidegames.net/news/">News</a></li>
          <li><a href="https://lakesidegames.net/contact/">Contact</a></li>
          <li><a href="https://github.com/lakesidegamedev" rel="noopener">GitHub</a></li>
          <li><a href="https://www.patreon.com/AHouseDividedGame" rel="noopener">Patreon</a></li>
        </ul>
      </div>
      <div>
        <h2>Services</h2>
        <ul>
          <li><a href="https://lakesidegames.net/services/#support">Get support</a></li>
          <li><a href="https://ask.lakesidegames.net/">Ask</a></li>
          <li><a href="https://docs.lakesidegames.net/">Docs</a></li>
          <li><a href="https://status.lakesidegames.net/">Status</a></li>
          <li><a href="https://lakesidegames.net/account">Your account</a></li>
        </ul>
      </div>
      <div>
        <h2>Fine print</h2>
        <ul>
          <li><a href="https://lakesidegames.net/terms/">Terms of Service</a></li>
          <li><a href="https://lakesidegames.net/privacy/">Privacy Policy</a></li>
          <li><a href="https://lakesidegames.net/refund-policy/">Refund Policy</a></li>
          <li><a href="https://lakesidegames.net/supporters/">Supporters</a></li>
          <li><a href="https://www.patreon.com/AHouseDividedGame" rel="noopener">Store</a></li>
        </ul>
      </div>
    </div>
    <div class="footer-bottom">
      <span>© <span data-year>2026</span> Lakeside Games</span>
      <span>Four games. One small studio.</span>
      <a href="#top">Back to top ↑</a>
    </div>
  </div>
</footer>
</body>
</html>`;
}


export { render };
