const FRESH_MS = 10 * 60_000;
const LABELS = { clean: 'Clean', degraded: 'Degraded', aborted: 'Aborted', missed: 'No turn', running: 'In progress' };
const OUTCOMES = ['clean', 'degraded', 'aborted'];
const HOUR = 3_600_000;
const BACK_MS = 24 * HOUR;
const AHEAD_MS = 24 * HOUR;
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
  const sub = data.subhour;
  if (sub && typeof sub === 'object' && Array.isArray(sub.ticks)) {
    const ticks = sub.ticks.slice(0, 8).filter((t) => t && typeof t.id === 'string' && /^[a-z0-9-]{1,40}$/.test(t.id) &&
      typeof t.label === 'string' && Array.isArray(t.minutes)).map((t) => ({
      id: t.id, label: text(t.label, 60), detail: text(t.detail, 160),
      minutes: [...new Set(t.minutes.filter((m) => Number.isInteger(m) && m >= 1 && m <= 59))].sort((a, b) => a - b).slice(0, 12)
    })).filter((t) => t.minutes.length);
    const runs = (Array.isArray(sub.runs) ? sub.runs.slice(-160) : []).filter(r => r &&
      ['markets','half-hour'].includes(r.id) && when(r.at) && when(r.startedAt) &&
      ['running','clean','degraded','aborted','skipped','incomplete'].includes(r.state)).map(r => ({
        id:r.id, at:r.at, startedAt:r.startedAt, state:r.state, durationMs:num(r.durationMs),
        turn:int(r.turn), corpsRepriced:int(r.corpsRepriced),
        failures:(Array.isArray(r.failures) ? r.failures : []).filter(n => ['elections','growth','inflation','forex','markets'].includes(n))
      }));
    extras.subhour = { intervalMinutes: int(sub.intervalMinutes, 1), observed: sub.observed === true, ticks, runs };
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

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function minutesText(minutes) {
  const parts = minutes.map((m) => `:${String(m).padStart(2, '0')}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
}

// Compact, public-only model the page script draws from: turns in the visible
// window, heavy periodic work grouped by turn, and the clock-based minutes of
// work between turns. Times are epoch milliseconds.
function timelineModel(data, now) {
  const step = data.intervalMinutes * 60_000;
  const from = now - BACK_MS - step;
  const to = now + AHEAD_MS + 2 * HOUR;
  const schedule = data.schedule;
  const paused = schedule?.paused === true;
  const turns = [];
  for (const slot of data.slots) {
    const at = Date.parse(slot.at);
    if (at < from || at > to) continue;
    const turn = slot.attempts.at(-1)?.turn ?? (slot.state === 'running' ? schedule?.runningTurn ?? null : null);
    turns.push({ at, turn, state: slot.state, attempts: slot.attempts.map((a) => ({ turn: a.turn, outcome: a.outcome, seconds: a.durationMs / 1000 })) });
  }
  if (schedule && !paused && schedule.nextTurn != null && schedule.nextAt) {
    const first = Date.parse(schedule.nextAt);
    const latest = turns.length ? Math.max(...turns.map((t) => t.at)) : -Infinity;
    if (schedule.runningTurn != null && !turns.some((t) => t.state === 'running') && first - step > latest) {
      turns.push({ at: first - step, turn: schedule.runningTurn, state: 'running' });
    }
    for (let n = 0, at = first; at <= to && n < 500; n += 1, at += step) {
      if (at > latest && at >= from) turns.push({ at, turn: schedule.nextTurn + n, state: 'upcoming' });
    }
  }
  const marks = new Map();
  const add = (turn, at, label) => {
    if (!Number.isFinite(at) || at < from || at > to) return;
    const mark = marks.get(turn) ?? { at, turn, labels: [] };
    if (!mark.labels.includes(label)) mark.labels.push(label);
    marks.set(turn, mark);
  };
  const heavy = (data.periodic || []).filter((row) => row.everyTurns > 1).sort((a, b) => b.everyTurns - a.everyTurns);
  for (const row of heavy) {
    for (const r of row.recent) add(r.turn, Math.floor(Date.parse(r.startedAt) / step) * step, row.label);
    if (!paused) for (const u of row.upcoming) add(u.turn, Date.parse(u.at), row.label);
  }
  const minutes = new Map();
  for (const tick of data.subhour?.ticks || []) {
    for (const minute of tick.minutes) minutes.set(minute, [...(minutes.get(minute) || []), tick.label]);
  }
  return {
    intervalMinutes: data.intervalMinutes, paused,
    generatedAt: Date.parse(data.generatedAt),
    checkpointRuns: (data.subhour?.runs || []).map(r => ({...r,at:Date.parse(r.at),startedAt:Date.parse(r.startedAt)})),
    activities: (data.periodic || []).map(({label, detail, everyTurns, recent, upcoming}) => ({label, detail, everyTurns, turns: [...recent, ...upcoming].map((r) => r.turn)})),
    updates: data.subhour?.ticks || [],
    turns: turns.sort((a, b) => a.at - b.at),
    marks: [...marks.values()].sort((a, b) => a.at - b.at),
    subhour: [...minutes].sort((a, b) => a[0] - b[0]).map(([minute, labels]) => ({ minute, labels }))
  };
}

function healthBadge(data, delayed) {
  if (!data) return { text: 'Unavailable', cls: 'ts-delayed' };
  if (delayed) return { text: 'Tracker delayed', cls: 'ts-delayed' };
  if (data.schedule?.paused) return { text: 'Paused', cls: 'text-missed' };
  const state = data.slots.at(-1).state;
  const text = { clean: 'Healthy', degraded: 'Degraded', aborted: 'Last turn aborted', missed: 'Turn missed', running: 'Turn running' }[state];
  return { text, cls: `text-${state}` };
}

function renderSummaryLine(data, now, delayed) {
  const badge = healthBadge(data, delayed);
  const parts = [`<span class="tl-badge ${badge.cls}">${esc(badge.text)}</span>`];
  const lastSlotAttempt = [...data.slots].reverse().find((s) => s.attempts.length)?.attempts.at(-1);
  const last = data.health?.lastTurn ?? (lastSlotAttempt ? { turn: lastSlotAttempt.turn, outcome: lastSlotAttempt.outcome, seconds: lastSlotAttempt.durationMs / 1000 } : null);
  if (last) {
    const took = duration(last.seconds);
    parts.push(`<span>Last turn <b>T${esc(last.turn)}</b>${last.outcome ? ` <em class="text-${last.outcome}">${LABELS[last.outcome].toLowerCase()}</em>` : ''}${took ? `, ${esc(took)}` : ''}</span>`);
  }
  const schedule = delayed ? null : data.schedule;
  if (schedule?.paused) {
    parts.push('<span>No turns scheduled while the world is paused</span>');
  } else if (schedule) {
    const running = schedule.runningTurn != null ? `<b>T${esc(schedule.runningTurn)}</b> running now. ` : '';
    const next = schedule.nextTurn == null ? '' : `Next turn <b>T${esc(schedule.nextTurn)}</b>${schedule.nextAt ? ` <span class="tl-count" data-countdown="${esc(schedule.nextAt)}">${esc(until(schedule.nextAt, now))}</span>` : ''}`;
    if (running || next) parts.push(`<span>${running}${next}</span>`);
  }
  const day = data.health?.day;
  if (day) {
    const stats = day.turns ? [
      day.onTimeShare == null ? null : `${percent(day.onTimeShare)} on time`,
      day.clean == null ? null : `${percent(day.clean / day.turns)} clean`,
      day.medianSeconds == null ? null : `median ${duration(day.medianSeconds)}`
    ].filter(Boolean) : ['no turns yet'];
    parts.push(`<span class="tl-day">24 h: ${esc(stats.join(', '))}</span>`);
  }
  return `<div class="tl-summary">${parts.join('')}</div>`;
}

function renderFallback(model, now) {
  const past = model.turns.filter((t) => t.state !== 'upcoming').slice(-3)
    .map((t) => `${t.turn == null ? '' : 'T' + esc(t.turn) + ' '}${esc(LABELS[t.state].toLowerCase())} at ${stamp(new Date(t.at).toISOString(), 'short')}`);
  const next = model.turns.filter((t) => t.state === 'upcoming').slice(0, 3)
    .map((t) => `T${esc(t.turn)} at ${stamp(new Date(t.at).toISOString(), 'short')}`);
  const work = model.marks.filter((m) => m.at > now).slice(0, 2)
    .map((m) => `${esc(m.labels.join(', '))} on T${esc(m.turn)}`);
  const lines = [];
  if (past.length) lines.push(`Recent: ${past.join('; ')}.`);
  if (next.length) lines.push(`Coming up: ${next.join('; ')}.`);
  if (work.length) lines.push(`Heavy work: ${work.join('; ')}.`);
  if (model.subhour.length) lines.push(`Between turns: ${model.subhour.map((s) => `${esc(s.labels.join(' and '))} at ${minutesText([s.minute])}`).join('; ')} past each hour.`);
  return lines.length ? `<p class="tl-fallback">${lines.join(' ')}</p>` : '';
}

function renderDetails(data, now) {
  const health = data.health;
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
  let periodic = '';
  if (data.periodic?.length) {
    periodic = `<h4 class="th-sub">Periodic work</h4><ul class="tl-list">${data.periodic.map((row) => {
      const last = row.recent.at(-1);
      const next = row.upcoming[0];
      const lastText = last ? `Last on T${esc(last.turn)}, ${stamp(last.startedAt, 'short')}${last.seconds == null ? (last.outcome === 'aborted' ? ', aborted' : '') : `, took ${esc(duration(last.seconds))}`}.` : 'No runs recorded yet.';
      const nextText = next ? ` ${next.running ? 'Running now on' : 'Next on'} T${esc(next.turn)}, ${stamp(next.at, 'short')}${next.running ? '' : ` (${esc(until(next.at, now))})`}.` : '';
      return `<li><strong>${esc(row.label)}</strong> <span class="tl-cad">${row.everyTurns === 1 ? 'Every turn' : `Every ${esc(row.everyTurns)} turns`}</span>${row.detail ? `<span>${esc(row.detail)}.</span>` : ''}<span>${lastText}${nextText}</span></li>`;
    }).join('')}</ul>`;
  }
  let between = '';
  if (data.subhour?.ticks?.length) {
    between = `<h4 class="th-sub">Between turns</h4><ul class="tl-list">${data.subhour.ticks.map((t) =>
      `<li><strong>${esc(t.label)}</strong> <span class="tl-cad">At ${esc(minutesText(t.minutes))} past each hour</span>${t.detail ? `<span>${esc(t.detail)}.</span>` : ''}</li>`).join('')}</ul>
      ${data.subhour.observed ? '<p class="turn-desc">Checkpoint outcomes are recorded below the timeline. Older checkpoints without a run remain untracked.</p>' : '<p class="turn-desc">These run on the clock. Their results are not tracked on this page yet.</p>'}`;
  }
  const outcomes = `<h4 class="th-sub">Turn outcomes</h4><p class="turn-desc">One entry per scheduled ${esc(data.intervalMinutes)} minute slot${data.sinceTurn == null ? '' : ' since T' + esc(data.sinceTurn)}, newest first, in UTC.</p>
    <ul class="tl-outcomes">${data.slots.slice().reverse().map((slot) => `<li>${esc(slotDescription(slot))}</li>`).join('')}</ul>`;
  return `<details class="turn-details"><summary>Health history and work schedules</summary>${table}${periodic}${between}${outcomes}</details>`;
}

function renderTurnStatus(snapshot = {}, now = Date.now()) {
  const { data, failed } = snapshot || {};
  const delayed = !data || failed || now - Date.parse(data.generatedAt) > FRESH_MS || Date.parse(data.generatedAt) > now + 60_000;
  let content = '<p class="turn-desc">Turn history is temporarily unavailable.</p>';
  if (data) {
    const model = timelineModel(delayed ? { ...data, schedule: null, periodic: [] } : data, now);
    content = `${renderSummaryLine(data, now, delayed)}
      <div class="tl-wrap">
        <div class="checkpoint-explorer" data-turn-timeline="${esc(JSON.stringify(model))}">
          <div class="explorer-toolbar"><div><h4>Checkpoint timeline</h4><p>Pinch to zoom. Drag to move. Tap a checkpoint.</p></div><div class="zoom-controls"><button type="button" data-zoom="out" aria-label="Zoom out">−</button><output data-zoom-label>6 hours</output><button type="button" data-zoom="in" aria-label="Zoom in">+</button><button type="button" data-zoom="reset">Now</button></div></div>
          <div class="timeline-viewport" aria-label="Checkpoint timeline"><div class="timeline-track"></div></div>
          <div class="checkpoint-detail" aria-live="polite"></div>
        </div>
        ${renderFallback(model, now)}
      </div>

      ${renderDetails(delayed ? { ...data, schedule: null, periodic: [] } : data, now)}
      <p class="turn-stamp">${delayed ? 'The current schedule is unavailable. Showing the last recorded snapshot. ' : ''}Updated ${stamp(data.generatedAt)}. <span data-tz-note>Times in UTC.</span></p>`;
  }
  return `<li class="turn-system" id="ahd-turns" aria-labelledby="turn-heading"><div class="turn-heading"><div><span class="turn-eyebrow">A House Divided / Turn system</span><h3 id="turn-heading">Turn health</h3></div>${data ? '' : '<span class="turn-badge ts-delayed">Unavailable</span>'}</div>${content}</li>`;
}

export { validate, publicExtras, renderTurnStatus, timelineModel };
