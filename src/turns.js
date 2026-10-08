const FRESH_MS = 10 * 60_000;
const LABELS = { clean: 'Clean', degraded: 'Degraded', aborted: 'Aborted', missed: 'No turn', running: 'In progress' };
const OUTCOMES = ['clean', 'degraded', 'aborted'];
const TIMELINE_RECENT = 3;
const TIMELINE_UPCOMING = 3;
const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const int = (value, min = 0) => (Number.isInteger(value) && value >= min ? value : null);
const num = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);
const when = (value) => (typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value)) ? value : null);
const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');

function validate(data) {
  if (data.version !== 1 || !Number.isFinite(Date.parse(data.generatedAt)) ||
      !Number.isInteger(data.intervalMinutes) || data.intervalMinutes < 1 || data.intervalMinutes > 1440 ||
      !Array.isArray(data.slots) || data.slots.length > 168 || !data.slots.length) throw new Error('Invalid turn feed');
  for (const slot of data.slots) {
    if (!Number.isFinite(Date.parse(slot.at)) || !Object.hasOwn(LABELS, slot.state) ||
        !Array.isArray(slot.attempts) || slot.attempts.length > 100) throw new Error('Invalid turn slot');
    for (const attempt of slot.attempts) {
      if (!Number.isInteger(attempt.turn) || !Number.isFinite(Date.parse(attempt.startedAt)) ||
          !Number.isFinite(attempt.durationMs) || attempt.durationMs < 0 ||
          !OUTCOMES.includes(attempt.outcome)) throw new Error('Invalid turn attempt');
    }
  }
  return data;
}

// Optional sections. Each is rebuilt field by field so only the public
// contract is stored; a malformed section is dropped without losing the slots.
function publicExtras(data) {
  const extras = {};
  const h = data.health;
  if (h && typeof h === 'object') {
    const windowStats = (w) => (w && typeof w === 'object' ? {
      hours: int(w.hours, 1), turns: int(w.turns), clean: int(w.clean), degraded: int(w.degraded),
      failedAttempts: int(w.failedAttempts), missedSlots: int(w.missedSlots),
      medianSeconds: num(w.medianSeconds), p90Seconds: num(w.p90Seconds),
      onTimeShare: num(w.onTimeShare) != null && w.onTimeShare <= 1 ? w.onTimeShare : null
    } : null);
    const last = h.lastTurn;
    extras.health = {
      onTimeMinutes: int(h.onTimeMinutes, 1),
      lastTurn: last && int(last.turn) != null && when(last.startedAt) ? {
        turn: last.turn, startedAt: last.startedAt, seconds: num(last.seconds),
        outcome: OUTCOMES.includes(last.outcome) ? last.outcome : null
      } : null,
      day: windowStats(h.day), week: windowStats(h.week)
    };
  }
  const s = data.schedule;
  if (s && typeof s === 'object') {
    extras.schedule = { paused: s.paused === true, runningTurn: int(s.runningTurn), nextTurn: int(s.nextTurn), nextAt: when(s.nextAt) };
  }
  if (Array.isArray(data.periodic)) {
    extras.periodic = data.periodic.slice(0, 24).filter((row) => row && typeof row.id === 'string' && /^[a-z0-9-]{1,40}$/.test(row.id) &&
      typeof row.label === 'string' && int(row.everyTurns, 1) != null).map((row) => ({
      id: row.id, label: text(row.label, 60), detail: text(row.detail, 160), everyTurns: row.everyTurns,
      recent: (Array.isArray(row.recent) ? row.recent.slice(-10) : []).filter((r) => r && int(r.turn) != null && when(r.startedAt))
        .map((r) => ({ turn: r.turn, startedAt: r.startedAt, outcome: OUTCOMES.includes(r.outcome) ? r.outcome : null, seconds: num(r.seconds) })),
      upcoming: (Array.isArray(row.upcoming) ? row.upcoming.slice(0, 10) : []).filter((u) => u && int(u.turn) != null && when(u.at))
        .map((u) => ({ turn: u.turn, at: u.at, running: u.running === true }))
    }));
  }
  return extras;
}

function slotDescription(slot) {
  const time = slot.at.slice(0, 16).replace('T', ' ') + ' UTC';
  const attempts = slot.attempts.map((t) => `T${t.turn}: ${LABELS[t.outcome]}, ${Math.round(t.durationMs / 1000)}s, started ${t.startedAt.slice(11, 16)} UTC`);
  return `${time}: ${LABELS[slot.state]}${attempts.length ? '. ' + attempts.join('; ') : ''}`;
}

function duration(seconds) {
  if (seconds == null) return null;
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`;
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}m ${String(total % 60).padStart(2, '0')}s`;
}

// Server text is UTC; the page script rewrites it in the viewer's time zone.
function stamp(iso, style = 'full') {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const label = `${day}, ${d.toISOString().slice(11, 16)}${style === 'full' ? ' UTC' : ''}`;
  return `<time datetime="${esc(d.toISOString())}" data-local="${style}">${esc(label)}</time>`;
}

function relative(iso, now) {
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);
  const size = Math.abs(minutes);
  const amount = size < 60 ? `${size} min` : size < 48 * 60 ? `${Math.round(size / 60)} h` : `${Math.round(size / 1440)} d`;
  if (size < 1) return 'now';
  return minutes > 0 ? `in ${amount}` : `${amount} ago`;
}

// Future work whose slot has just passed is waiting for the next tracker update.
function until(iso, now) {
  const minutes = (Date.parse(iso) - now) / 60_000;
  return minutes <= 0 && minutes > -30 ? 'due now' : relative(iso, now);
}

function percent(share) {
  return share == null ? null : `${(Math.floor(share * 1000) / 10).toFixed(1)}%`;
}

function renderSummary(data, now) {
  const health = data.health;
  const schedule = data.schedule;
  const last = health?.lastTurn;
  const tiles = [];
  if (last) {
    tiles.push(`<div class="th-tile"><span class="th-k">Last turn</span><span class="th-v">T${esc(last.turn)}${last.outcome ? ` <em class="text-${last.outcome}">${LABELS[last.outcome]}</em>` : ''}</span><span class="th-s">${last.seconds == null ? '' : esc(duration(last.seconds)) + ', '}started ${stamp(last.startedAt)}</span></div>`);
  }
  if (schedule) {
    let value = schedule.nextTurn == null ? 'Unknown' : `T${esc(schedule.nextTurn)}`;
    let sub = schedule.nextAt ? `${stamp(schedule.nextAt)}, ${esc(until(schedule.nextAt, now))}` : '';
    if (schedule.paused) { value = 'Paused'; sub = 'The world is paused; no turns are scheduled.'; }
    else if (schedule.runningTurn != null) sub = `T${esc(schedule.runningTurn)} is running now. Then ${sub}`;
    tiles.push(`<div class="th-tile"><span class="th-k">Next turn</span><span class="th-v">${value}</span><span class="th-s">${sub}</span></div>`);
  }
  let table = '';
  if (health?.day || health?.week) {
    const cols = [health.day, health.week];
    const cell = (w, pick) => `<td>${w ? pick(w) ?? 'None yet' : 'None yet'}</td>`;
    const rows = [
      ['Turns completed', (w) => esc(w.turns)],
      ['Clean', (w) => (w.turns && w.clean != null ? `${esc(w.clean)} <small>(${percent(w.clean / w.turns)})</small>` : esc(w.clean))],
      ['Degraded', (w) => esc(w.degraded)],
      ['Aborted attempts', (w) => esc(w.failedAttempts)],
      ['Slots with no turn', (w) => esc(w.missedSlots)],
      ['Median duration', (w) => esc(duration(w.medianSeconds))],
      ['90th percentile duration', (w) => esc(duration(w.p90Seconds))],
      [`Started on time${health.onTimeMinutes ? ` (within ${health.onTimeMinutes} min)` : ''}`, (w) => esc(percent(w.onTimeShare))]
    ];
    table = `<table class="th-table"><caption class="sr-only">Production turn health over the last 24 hours and 7 days</caption>
      <thead><tr><th scope="col"><span class="sr-only">Measure</span></th><th scope="col">24 hours</th><th scope="col">7 days</th></tr></thead>
      <tbody>${rows.map(([label, pick]) => `<tr><th scope="row">${esc(label)}</th>${cols.map((w) => cell(w, pick)).join('')}</tr>`).join('')}</tbody></table>`;
  }
  if (!tiles.length && !table) return '';
  return `<div class="th-summary">${tiles.length ? `<div class="th-tiles">${tiles.join('')}</div>` : ''}${table}</div>`;
}

function renderPeriodic(rows, now) {
  if (!rows?.length) return '';
  const chip = (cls, turn, time, note, label) => `<li class="pw-chip ${cls}" aria-label="${esc(label)}"><b>T${esc(turn)}</b>${time}<span>${esc(note)}</span></li>`;
  const body = rows.map((row) => {
    const recent = row.recent.slice(-TIMELINE_RECENT);
    const upcoming = row.upcoming.slice(0, TIMELINE_UPCOMING);
    const pad = '<li class="pw-chip pw-empty" aria-hidden="true"></li>';
    const past = recent.map((r) => {
      const took = r.seconds == null ? (r.outcome === 'aborted' ? 'Aborted' : 'Not timed') : duration(r.seconds);
      const state = r.outcome ? LABELS[r.outcome] : 'Ran';
      return chip(`pw-past o-${r.outcome || 'clean'}`, r.turn, stamp(r.startedAt, 'short'), took,
        `Ran on turn ${r.turn}, ${r.startedAt.slice(0, 16).replace('T', ' ')} UTC, ${state}${r.seconds == null ? '' : ', took ' + duration(r.seconds)}`);
    });
    const next = upcoming.map((u) => chip(`pw-next${u.running ? ' pw-running' : ''}`, u.turn, stamp(u.at, 'short'), u.running ? 'Running now' : until(u.at, now),
      `${u.running ? 'Running now on' : 'Expected on'} turn ${u.turn}, ${u.at.slice(0, 16).replace('T', ' ')} UTC`));
    const nothing = !recent.length && !upcoming.length;
    return `<div class="pw-row"><div class="pw-label"><strong>${esc(row.label)}</strong><span>${row.everyTurns === 1 ? 'Every turn' : `Every ${esc(row.everyTurns)} turns`}${row.detail ? '. ' + esc(row.detail) : ''}</span></div>
      <div class="pw-scroll" data-scroll-now tabindex="0" role="region" aria-label="${esc(row.label)} timeline, scroll to see more"><ol class="pw-track" aria-label="${esc(row.label)} runs">${pad.repeat(TIMELINE_RECENT - recent.length)}${past.join('')}<li class="pw-now" aria-label="Now"><span>Now</span></li>${next.join('')}${nothing ? '<li class="pw-none">No runs recorded yet</li>' : ''}</ol></div></div>`;
  }).join('');
  return `<h4 class="th-sub">Periodic work</h4>
    <p class="turn-desc">Some work runs only on certain turns. Each row shows its last runs and how long that work took, then the next turns it is expected on. Upcoming times assume the hourly schedule holds. <span data-tz-note>Times in UTC.</span></p>
    <div class="pw-grid">${body}</div>`;
}

function renderTurnStatus(snapshot = {}, now = Date.now()) {
  const { data, failed } = snapshot || {};
  const delayed = !data || failed || now - Date.parse(data.generatedAt) > FRESH_MS || Date.parse(data.generatedAt) > now + 60_000;
  const badge = !data ? 'Unavailable' : delayed ? 'Tracker delayed' : LABELS[data.slots.at(-1).state];
  let content = '<p class="turn-desc">Turn history is temporarily unavailable.</p>';
  if (data) {
    const counts = Object.fromEntries(Object.keys(LABELS).map((state) => [state, data.slots.filter((s) => s.state === state).length]));
    const summary = `${counts.clean} clean, ${counts.degraded} degraded, ${counts.aborted} with only aborted attempts, ${counts.missed} with no turn${counts.running ? ', ' + counts.running + ' in progress' : ''}.`;
    const every = Math.max(2, Math.ceil(data.slots.length / 10));
    let previousDay = '';
    const cells = data.slots.map((slot, i) => {
      const day = slot.at.slice(0, 10);
      const date = new Date(slot.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      const dayLabel = day !== previousDay ? date : '';
      previousDay = day;
      return `<div class="turn-cell"><span class="turn-block ts-${slot.state}" tabindex="0" role="img" aria-label="${esc(slotDescription(slot))}" title="${esc(slotDescription(slot))}"></span><span class="turn-time">${i % every === 0 ? slot.at.slice(11, 16) : ''}</span><span class="turn-date">${dayLabel}</span></div>`;
    }).join('');
    content = `${renderSummary(data, now)}
      <h4 class="th-sub">Hourly schedule</h4>
      <p class="turn-desc">Production runs a turn every ${data.intervalMinutes} minutes. Each block is one scheduled slot${data.sinceTurn == null ? '' : ' since T' + esc(data.sinceTurn)}, labelled in UTC. ${summary}</p>
      <div class="turn-legend">${Object.entries(LABELS).map(([state, label]) => `<span><i class="ts-${state}" aria-hidden="true"></i>${label}</span>`).join('')}</div>
      <div class="turn-scroll" tabindex="0" role="region" aria-label="Hourly turn outcomes, scroll to see more"><div class="turn-track" style="--slots:${data.slots.length}">${cells}</div></div>
      <details class="turn-details"><summary>View turn outcomes</summary><ul>${data.slots.slice().reverse().map((slot) => `<li>${esc(slotDescription(slot))}</li>`).join('')}</ul></details>
      ${renderPeriodic(data.periodic, now)}
      <p class="turn-stamp">${delayed ? 'Tracker delayed. Showing the last recorded snapshot. ' : ''}Updated ${stamp(data.generatedAt)}</p>`;
  }
  return `<li class="turn-system" id="ahd-turns" aria-labelledby="turn-heading"><div class="turn-heading"><div><span class="turn-eyebrow">A House Divided / Turn system</span><h3 id="turn-heading">Turn health</h3></div><span class="turn-badge ${delayed ? 'ts-delayed' : 'text-' + data.slots.at(-1).state}">${badge}</span></div>${content}</li>`;
}


export { validate, publicExtras, renderTurnStatus };
