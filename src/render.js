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
<meta http-equiv="refresh" content="60">
<link rel="icon" type="image/svg+xml" href="/status/assets/lakeside-mark.svg">
<link rel="stylesheet" href="/status/assets/site.css">
<script src="/status/assets/local-time.js" defer></script>
<style>
  .ov-unknown { --wl: #a0a8b3; } .s-unknown { color: var(--text-3); }
  :root { --track-nd: rgba(234,240,246,0.08); }
  .st-wrap { max-width: 760px; margin: 0 auto; padding: 0 24px; }
  .st-top { display: flex; align-items: center; gap: 12px; padding: 26px 0; }
  .st-top img { width: 30px; height: 30px; }
  .st-top a { color: inherit; text-decoration: none; font-weight: 700; letter-spacing: -0.2px; }
  .st-top .sp { flex: 1; }
  .st-top .back { font-size: 0.86rem; color: var(--text-2); font-weight: 500; }
  .st-top .back:hover { color: var(--text); }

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
  .th-summary { margin-top: 14px; }
  .th-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; }
  .th-tile { border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; min-width: 0; background: rgba(255,255,255,0.015); }
  .th-k { font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.7px; color: var(--text-3); }
  .th-v { font-size: 1.15rem; font-weight: 700; font-variant-numeric: tabular-nums; }
  .th-v em { font-style: normal; font-size: 0.78rem; font-weight: 600; margin-left: 6px; }
  .th-s { font-size: 0.75rem; color: var(--text-2); }
  .th-table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 0.8rem; font-variant-numeric: tabular-nums; }
  .th-table th, .th-table td { padding: 6px 0; border-top: 1px solid var(--border); text-align: right; }
  .th-table thead th { border-top: none; font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.7px; color: var(--text-3); font-weight: 600; }
  .th-table th[scope="row"] { text-align: left; font-weight: 500; color: var(--text-2); padding-right: 10px; }
  .th-table td { color: var(--text); width: 26%; }
  .pw-scroll { overflow-x: auto; padding: 2px 0 6px; }
  .th-table small { font-size: 0.72rem; color: var(--text-3); }
  .pw-grid { display: flex; flex-direction: column; gap: 14px; margin-top: 12px; }
  .pw-row { min-width: 0; }
  .pw-label { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; font-size: 0.8rem; margin-bottom: 6px; }
  .pw-label span { font-size: 0.72rem; color: var(--text-3); }
  .pw-track { list-style: none; margin: 0; padding: 0; display: flex; align-items: stretch; gap: 6px; }
  .pw-chip { flex: none; width: 92px; border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px; display: flex; flex-direction: column; gap: 1px; font-size: 0.7rem; color: var(--text-2); font-variant-numeric: tabular-nums; }
  .pw-chip b { font-size: 0.8rem; color: var(--text); }
  .pw-chip span { color: var(--text-3); }
  .pw-past { border-left: 3px solid #159947; }
  .pw-past.o-degraded { border-left-color: #bf8300; }
  .pw-past.o-aborted { border-left-color: #dd393d; }
  .pw-next { border-style: dashed; }
  .pw-running { border: 1px solid #7150ed; background: rgba(113,80,237,0.12); }
  .pw-empty { border-color: transparent; }
  .pw-now { flex: none; width: 34px; display: flex; flex-direction: column; align-items: center; position: relative; }
  .pw-now::before { content: ''; position: absolute; top: 0; bottom: 0; left: 50%; width: 2px; margin-left: -1px; background: #4cc3fc; border-radius: 2px; }
  .pw-now span { position: relative; margin-top: auto; margin-bottom: auto; background: var(--bg); color: #4cc3fc; font-size: 0.62rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; padding: 2px 0; }
  .pw-none { align-self: center; font-size: 0.72rem; color: var(--text-3); padding-left: 4px; }
  .pw-scroll:focus-visible, .turn-scroll:focus-visible { outline: 2px solid var(--water); outline-offset: 2px; }
  .nd-pct { color: var(--text-3); font-style: italic; }
  .turn-system { margin: 8px 0 24px 19px; padding: 20px; border: 1px solid var(--border); border-radius: 10px; background: linear-gradient(135deg, rgba(139,118,246,0.07), transparent 65%); }
  .turn-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; }
  .turn-eyebrow { font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.8px; color: var(--text-3); }
  .turn-heading h3 { font-size: 1.08rem; font-weight: 700; margin: 5px 0 0; letter-spacing: -0.2px; }
  .turn-badge { font-size: 0.74rem; font-weight: 600; white-space: nowrap; padding-top: 4px; }
  .turn-desc { font-size: 0.83rem; line-height: 1.6; color: var(--text-2); margin: 12px 0; }
  .turn-legend { display: flex; flex-wrap: wrap; gap: 8px 18px; margin: 14px 0 18px; font-size: 0.74rem; color: var(--text-2); }
  .turn-legend span { display: inline-flex; align-items: center; gap: 7px; }
  .turn-legend i { width: 10px; height: 10px; border-radius: 3px; }
  .ts-clean { background: #159947; } .ts-degraded { background: #bf8300; } .ts-aborted { background: #dd393d; }
  .ts-missed { background: #a0a8b3; } .ts-running { background: #7150ed; }
  .text-clean { color: #35c98b; } .text-degraded { color: #e8b45c; } .text-aborted { color: #e0655a; }
  .text-missed, .ts-delayed { color: var(--text-3); } .text-running { color: #ad99ff; }
  .turn-scroll { overflow-x: auto; padding: 4px 0 8px; }
  .turn-track { display: grid; grid-template-columns: repeat(var(--slots), minmax(14px, 1fr)); gap: 2px; }
  .turn-cell { min-width: 0; }
  .turn-block { display: block; height: 30px; border-radius: 2px; }
  .turn-block:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
  .turn-time, .turn-date { display: block; color: var(--text-3); font-size: 0.63rem; white-space: nowrap; height: 16px; padding-top: 5px; }
  .turn-date { color: var(--text-2); }
  .turn-stamp { font-size: 0.7rem; color: var(--text-3); margin-top: 8px; }
  .turn-details { margin-top: 12px; font-size: 0.75rem; color: var(--text-2); }
  .turn-details summary { cursor: pointer; width: fit-content; }
  .turn-details ul { list-style: none; padding: 8px 0 0; max-height: 200px; overflow-y: auto; }
  .turn-details li { padding: 7px 0; border-top: 1px solid var(--border); line-height: 1.5; }
  @media (max-width: 520px) { .turn-system { margin-left: 0; padding: 16px; } .turn-heading { flex-direction: column; gap: 3px; } .turn-track { grid-template-columns: repeat(var(--slots), minmax(18px, 1fr)); } }
  @media (max-width: 520px) { .svc-name em { display: none; } .th-table { font-size: 0.76rem; } .th-table small { display: block; } .th-tiles { grid-template-columns: 1fr; } }

  .st-foot { border-top: 1px solid var(--border); margin-top: 34px; padding: 22px 0 44px;
    display: flex; justify-content: space-between; flex-wrap: wrap; gap: 10px; font-size: 0.84rem; color: var(--text-3); }
  .st-foot a { color: var(--text-2); text-decoration: none; }
  .st-foot a:hover { color: var(--text); }
  .st-foot .stamp { font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
<div class="scene" aria-hidden="true" style="position:fixed;inset:0;z-index:-1;background:radial-gradient(46rem 30rem at 72% -12%, rgba(56,189,248,0.07), transparent 60%);"></div>
<div class="st-wrap">
  <header class="st-top">
    <img src="/status/assets/lakeside-mark.svg" alt="">
    <a href="https://lakesidegames.net/">Lakeside Games</a>
    <span class="sp"></span>
    <a class="back" href="https://lakesidegames.net/">Back to site</a>
  </header>

  <div class="banner ov-${data.overall}">
    <div class="eyebrow">System status</div>
    <h1>${esc(h.big)}</h1>
    <p>${esc(h.sub)}</p>
    <div class="waterline"></div>
  </div>

  ${rows}
  <p class="turn-desc">Independent checks began October 8, 2026. Gray bars have no observations. Earlier measurements from the previous monitor are retained for audit and are excluded from these percentages.</p>

  <footer class="st-foot">
    <span>Checks every ${Math.round(CACHE_MS / 1000)} seconds. Failed checks are retried.</span>
    <span class="stamp">Last checked ${esc(checkedIso.slice(0, 16).replace('T', ' '))} UTC</span>
  </footer>
</div>
</body>
</html>`;
}


export { render };
