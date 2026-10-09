// Live turn timeline for the AHD turn card. The server embeds a compact,
// public-only model in canvas[data-turn-timeline]; this script draws it from
// three hours ago to six hours ahead. The now marker stays fixed at one third
// of the width and the track slides with the clock. Without this script the
// card shows a text summary instead.

export const HOUR = 3_600_000;
export const BACK_MS = 3 * HOUR;
export const AHEAD_MS = 6 * HOUR;
const LABEL_STEPS = [1, 2, 3, 4, 6, 12, 24];

// Horizontal position of time t when the track is centred on now.
export function xFor(t, now, x0, x1) {
  return x0 + (x1 - x0) * (t - (now - BACK_MS)) / (BACK_MS + AHEAD_MS);
}

// Smallest hour step at which labels of labelPx width do not touch.
export function labelStep(pxPerHour, labelPx) {
  return LABEL_STEPS.find((k) => k * pxPerHour >= labelPx) ?? 24;
}

// Clock times of work between turns inside [from, to]. Weight counts how many
// kinds of work share that minute, so the half-hour mark draws larger.
export function subhourTimes(subhour, from, to) {
  const out = [];
  if (!subhour?.length) return out;
  for (let hour = Math.floor(from / HOUR) * HOUR; hour <= to; hour += HOUR) {
    for (const { minute, labels } of subhour) {
      const at = hour + minute * 60_000;
      if (at >= from && at <= to) out.push({ at, minute, weight: labels.length });
    }
  }
  return out;
}

export function fitText(measure, text, max) {
  if (measure(text) <= max) return text;
  for (let n = text.length - 1; n > 2; n -= 1) {
    const cut = text.slice(0, n).trimEnd() + '...';
    if (measure(cut) <= max) return cut;
  }
  return '';
}

// Greedy left to right placement: each label is centred on its marker when it
// can be, kept inside the canvas and clear of the next marker, truncated to the
// room it has, and dropped when even a short label would not fit.
export function placeLabels(items, left, right, measure, gap = 8, minimum = 24) {
  const placed = [];
  let edge = left;
  items.forEach((item, i) => {
    const limit = Math.min(right, (items[i + 1]?.x ?? Infinity) - gap);
    const room = limit - edge;
    if (room < minimum) return;
    const text = fitText(measure, item.text, room);
    if (!text) return;
    const width = measure(text);
    const start = Math.max(edge, Math.min(item.x - width / 2, limit - width));
    placed.push({ ...item, text, start, width });
    edge = start + width + gap;
  });
  return placed;
}

export function countdown(ms) {
  if (ms <= 0) return 'due now';
  const total = Math.ceil(ms / 1000);
  if (total >= 3600) return `in ${Math.floor(total / 3600)}h ${String(Math.floor(total / 60) % 60).padStart(2, '0')}m`;
  return `in ${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

const COLORS = {
  clean: '#35c98b', degraded: '#e8b45c', aborted: '#e0655a', missed: '#7d8794', running: '#4cc3fc',
  line: 'rgba(226,236,246,0.14)', past: 'rgba(53,201,139,0.4)', text: '#eaf0f6', muted: 'rgba(226,236,246,0.55)',
  teal: '#2dd4bf', hole: '#0b1219', now: '#eaf0f6', nowText: '#070b11'
};
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

function hourLabel(at) {
  const d = new Date(at);
  return d.toLocaleTimeString([], d.getMinutes() ? { hour: 'numeric', minute: '2-digit' } : { hour: 'numeric' });
}

function draw(ctx, model, now, width, height, reduce) {
  const mid = 50;
  const x0 = 12;
  const x1 = width - 12;
  const from = now - BACK_MS;
  const to = now + AHEAD_MS;
  const X = (t) => xFor(t, now, x0, x1);
  const nowX = X(now);
  const pxPerHour = (x1 - x0) / 9;
  const measure = (text) => ctx.measureText(text).width;
  ctx.clearRect(0, 0, width, height);

  ctx.fillStyle = COLORS.line;
  ctx.fillRect(x0, mid - 1, x1 - x0, 2);
  ctx.fillStyle = COLORS.past;
  ctx.fillRect(x0, mid - 1, nowX - x0, 2);

  for (const tick of subhourTimes(model.subhour, from, to)) {
    if (model.paused && tick.at > now) continue;
    const x = X(tick.at);
    ctx.beginPath();
    ctx.arc(x, mid, tick.weight > 1 ? 3.6 : 2.6, 0, Math.PI * 2);
    if (tick.at <= now) { ctx.fillStyle = COLORS.teal; ctx.fill(); }
    else { ctx.lineWidth = 1.5; ctx.strokeStyle = COLORS.teal; ctx.globalAlpha = 0.7; ctx.stroke(); ctx.globalAlpha = 1; }
  }

  const visible = model.turns.filter((t) => t.at >= from - HOUR && t.at <= to + HOUR);
  ctx.font = `600 12px ${FONT}`;
  const turnWidth = Math.max(0, ...visible.map((t) => (t.turn == null ? 0 : measure(`T${t.turn}`))));
  ctx.font = `11px ${FONT}`;
  const timeWidth = Math.max(measure('12 PM'), ...visible.map((t) => measure(hourLabel(t.at))));
  const step = labelStep(pxPerHour * (model.intervalMinutes / 60), Math.max(turnWidth, timeWidth) + 10);
  const intervalMs = model.intervalMinutes * 60_000;
  const radius = Math.max(4, Math.min(7, pxPerHour * (model.intervalMinutes / 60) / 5));

  for (const t of visible) {
    const x = X(t.at);
    if (x < x0 - 10 || x > x1 + 10) continue;
    ctx.beginPath();
    if (t.state === 'upcoming') {
      ctx.arc(x, mid, radius - 1, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.hole; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = COLORS.muted; ctx.stroke();
    } else if (t.state === 'missed') {
      ctx.arc(x, mid, radius - 2, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.hole; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = COLORS.missed; ctx.stroke();
    } else {
      ctx.arc(x, mid, radius, 0, Math.PI * 2);
      ctx.fillStyle = COLORS[t.state] || COLORS.clean;
      if (t.state === 'running' && !reduce) ctx.globalAlpha = 0.55 + 0.45 * Math.sin(now / 250);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    if (Math.round(t.at / intervalMs) % step !== 0) continue;
    // Labels that would be cut by the canvas edge are skipped, not clipped.
    const fits = (text) => x - measure(text) / 2 >= 0 && x + measure(text) / 2 <= width;
    ctx.textAlign = 'center';
    if (t.turn != null) {
      ctx.font = `600 12px ${FONT}`;
      ctx.fillStyle = t.state === 'upcoming' ? COLORS.muted : COLORS.text;
      if (fits(`T${t.turn}`)) ctx.fillText(`T${t.turn}`, x, mid - 15);
    }
    ctx.font = `11px ${FONT}`;
    ctx.fillStyle = COLORS.muted;
    if (fits(hourLabel(t.at))) ctx.fillText(hourLabel(t.at), x, mid + 25);
  }

  ctx.font = `11px ${FONT}`;
  const marks = model.marks.filter((m) => m.at >= from - HOUR && m.at <= to + HOUR).map((m) => ({
    x: X(m.at), past: m.at <= now, text: m.labels.length > 1 ? `${m.labels[0]} +${m.labels.length - 1}` : m.labels[0]
  }));
  for (const m of marks) {
    if (m.x < x0 - 4 || m.x > x1 + 4) continue;
    ctx.fillStyle = m.past ? COLORS.text : COLORS.muted;
    ctx.fillRect(m.x - 1, mid + 31, 2, 6);
  }
  ctx.textAlign = 'left';
  for (const label of placeLabels(marks.filter((m) => m.x >= x0 && m.x <= x1), 0, width, measure)) {
    ctx.fillStyle = label.past ? COLORS.text : COLORS.muted;
    ctx.fillText(label.text, label.start, mid + 49);
  }

  ctx.fillStyle = COLORS.now;
  ctx.fillRect(nowX - 1, mid - 30, 2, 60);
  ctx.font = `600 11px ${FONT}`;
  const text = `Now ${new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  const pill = measure(text) + 12;
  const left = Math.min(Math.max(nowX - pill / 2, 0), width - pill);
  ctx.fillRect(left, height - 20, pill, 17);
  ctx.fillStyle = COLORS.nowText;
  ctx.textAlign = 'center';
  ctx.fillText(text, left + pill / 2, height - 7.5);
}

function start(canvas) {
  let model;
  try { model = JSON.parse(canvas.dataset.turnTimeline); } catch (_) { return; }
  const ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx || !Array.isArray(model?.turns)) return;
  canvas.closest('.tl-wrap')?.classList.add('is-live');
  const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const counters = [...document.querySelectorAll('[data-countdown]')];
  let size = '';
  let lastCount = 0;
  const frame = () => {
    const now = Date.now();
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const key = `${rect.width}x${rect.height}@${dpr}`;
    if (key !== size) {
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      size = key;
    }
    if (rect.width > 0) draw(ctx, model, now, rect.width, rect.height, reduce.matches);
    if (now - lastCount >= 250) {
      for (const el of counters) {
        const at = Date.parse(el.dataset.countdown);
        if (Number.isFinite(at)) el.textContent = countdown(at - now);
      }
      lastCount = now;
    }
    if (reduce.matches) setTimeout(frame, 1000 - (now % 1000));
    else requestAnimationFrame(frame);
  };
  frame();
}

if (typeof document !== 'undefined') {
  try { for (const canvas of document.querySelectorAll('canvas[data-turn-timeline]')) start(canvas); } catch (_) { /* Keep the text summary. */ }
}
