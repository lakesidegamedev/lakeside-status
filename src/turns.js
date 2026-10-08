const FRESH_MS = 10 * 60_000;
const LABELS = { clean: 'Clean', degraded: 'Degraded', aborted: 'Aborted', missed: 'No turn', running: 'In progress' };
const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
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
          !['clean', 'degraded', 'aborted'].includes(attempt.outcome)) throw new Error('Invalid turn attempt');
    }
  }
  return data;
}

function slotDescription(slot) {
  const time = slot.at.slice(0, 16).replace('T', ' ') + ' UTC';
  const attempts = slot.attempts.map((t) => `T${t.turn}: ${LABELS[t.outcome]}, ${Math.round(t.durationMs / 1000)}s, started ${t.startedAt.slice(11, 16)} UTC`);
  return `${time}: ${LABELS[slot.state]}${attempts.length ? '. ' + attempts.join('; ') : ''}`;
}

function renderTurnStatus(snapshot = {}, now = Date.now()) {
  const { data, failed } = snapshot;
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
    content = `<p class="turn-desc">Production runs a turn every ${data.intervalMinutes} minutes. Each block is one scheduled slot${data.sinceTurn == null ? '' : ' since T' + esc(data.sinceTurn)}. ${summary}</p>
      <div class="turn-legend">${Object.entries(LABELS).map(([state, label]) => `<span><i class="ts-${state}" aria-hidden="true"></i>${label}</span>`).join('')}</div>
      <div class="turn-scroll" tabindex="0" role="region" aria-label="Hourly turn outcomes, scroll to see more"><div class="turn-track" style="--slots:${data.slots.length}">${cells}</div></div>
      <p class="turn-stamp">${delayed ? 'Tracker delayed. Showing the last recorded snapshot. ' : ''}Updated ${esc(data.generatedAt.slice(0, 16).replace('T', ' '))} UTC</p>
      <details class="turn-details"><summary>View turn outcomes</summary><ul>${data.slots.slice().reverse().map((slot) => `<li>${esc(slotDescription(slot))}</li>`).join('')}</ul></details>`;
  }
  return `<li class="turn-system" aria-labelledby="turn-heading"><div class="turn-heading"><div><span class="turn-eyebrow">A House Divided / Turn system</span><h3 id="turn-heading">Schedule and reliability</h3></div><span class="turn-badge ${delayed ? 'ts-delayed' : 'text-' + data.slots.at(-1).state}">${badge}</span></div>${content}</li>`;
}


export { validate, renderTurnStatus };
