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

// All checkpoints remain DOM buttons, including at the widest zoom.
export function zoomWindow(from, span, anchor, factor) {
  const next = Math.max(HOUR, Math.min(24 * HOUR, span * factor));
  return { from: anchor - (anchor - from) * next / span, span: next };
}
export function checkpoints(model, from, to, now) {
  const turns = model.turns.filter(t => t.at >= from && t.at <= to).map(t => ({ ...t, kind: 'turn' }));
  const updates = subhourTimes(model.subhour, from, to)
    .filter(t => !(model.paused && t.at > now) && !model.turns.some(r => r.at === t.at))
    .map(t => {
      const latest = new Map();
      for (const run of model.checkpointRuns || []) if(run.at === t.at) {
        if(!latest.has(run.id) || latest.get(run.id).startedAt < run.startedAt) latest.set(run.id,run);
      }
      const runs = [...latest.values()];
      const state = ['aborted','degraded','running','incomplete','skipped','clean'].find(s => runs.some(r => r.state===s)) || 'unobserved';
      return {...t,kind:'update',state,runs,labels:model.subhour.find(s=>s.minute===t.minute).labels};
    });
  return [...turns, ...updates].sort((a,b) => a.at - b.at);
}
export function completedTransitions(previous, next) {
  const states = new Map(previous.turns.map(t => [t.at,t.state]));
  const updates = (next.checkpointRuns || []).filter(r => ['clean','degraded','aborted','skipped'].includes(r.state) &&
    !(previous.checkpointRuns || []).some(old => old.id === r.id && old.at === r.at && ['clean','degraded','aborted','skipped'].includes(old.state)) &&
    ((previous.checkpointRuns || []).some(old => old.id === r.id && old.at === r.at && old.state === 'running') || r.startedAt >= previous.generatedAt)).map(r=>r.at);
  return [...new Set([...updates, ...next.turns.filter(t => ['clean','degraded','aborted'].includes(t.state) &&
    ['upcoming','running'].includes(states.get(t.at))).map(t => t.at)])];
}
const time = at => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const states = { clean: 'Clean', degraded: 'Degraded', aborted: 'Aborted', missed: 'No turn recorded', running: 'Running', upcoming: 'Scheduled', skipped:'Skipped', incomplete:'No completion recorded', unobserved:'Outcome not tracked' };
function element(tag, cls, text) {
  const el = document.createElement(tag); el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}
function start(root) {
  let model = JSON.parse(root.dataset.turnTimeline);
  const enteredAt = Date.now();
  const completions = new Map();
  const viewport = root.querySelector('.timeline-viewport');
  const track = root.querySelector('.timeline-track');
  const detail = root.querySelector('.checkpoint-detail');
  const output = root.querySelector('[data-zoom-label]');
  root.closest('.tl-wrap').classList.add('is-live');
  const defaultSpan = viewport.clientWidth < 500 ? 2 * HOUR : 6 * HOUR;
  let span = defaultSpan, from = Date.now() - defaultSpan / 3;
  let selected = model.turns.find(t => t.state === 'upcoming') || model.turns.at(-1);
  let points = [], moved = false, gesture;
  const pointers = new Map();
  function show(point) {
    selected = point;
    detail.replaceChildren();
    const title = point.kind === 'update' ? point.labels.join(' + ') : point.turn == null ? 'Turn checkpoint' : `Turn ${point.turn}`;
    detail.append(element('h5', '', title), element('p', 'checkpoint-meta', `${new Date(point.at).toLocaleDateString([], {month:'short',day:'numeric'})}, ${time(point.at)} · ${point.kind === 'update' && !point.runs?.length ? point.at > Date.now() ? 'Scheduled update' : 'Outcome not tracked' : states[point.state]}`));
    if (point.kind === 'update') {
      for (const row of model.updates || []) if (point.labels.includes(row.label)) detail.append(element('p', '', row.detail));
      if(point.runs?.length) {
        for(const run of point.runs) {
          const label = model.updates.find(u=>u.id===run.id)?.label || run.id;
          detail.append(element('p','',`${label}: ${states[run.state]}${run.durationMs==null ? '' : ', '+(run.durationMs/1000).toFixed(1)+' seconds'}`));
          if(run.corpsRepriced != null) detail.append(element('p','checkpoint-note',`${run.corpsRepriced} corporations repriced`));
          if(run.failures?.length) detail.append(element('p','checkpoint-note','Incomplete steps: '+run.failures.join(', ')));
        }
      } else detail.append(element('p', 'checkpoint-note', 'Clock schedule only. No execution result has been recorded for this checkpoint.'));
    } else {
      for (const a of point.attempts || []) detail.append(element('p', '', `Turn ${a.turn}: ${states[a.outcome]}, ${Math.round(a.seconds)} seconds`));
      const list = element('ul', 'checkpoint-work');
      const work = (model.activities || []).filter(a => a.everyTurns === 1 || a.turns.includes(point.turn));
      for (const a of work) {
        const li = element('li',''); li.append(element('strong','',a.label),element('span','',a.detail)); list.append(li);
      }
      if (work.length) detail.append(element('p','checkpoint-note','Work scheduled at this checkpoint. Turn outcome describes the whole turn.'),list);
      else detail.append(element('p','checkpoint-note','Full turn. Work details are unavailable in this snapshot.'));
    }
    const nav = element('div','checkpoint-nav');
    for (const [delta,label] of [[-1,'Previous checkpoint'],[1,'Next checkpoint']]) {
      const button = element('button','',label);button.type='button';
      const all=checkpoints(model,Date.now()-24*HOUR,Date.now()+24*HOUR,Date.now());
      const index=all.findIndex(p=>p.at===point.at && p.kind===(point.kind||'turn'));
      const target=all[index+delta];button.disabled=!target;
      button.onclick=()=>{if(target){if(target.at<from || target.at>from+span){from=target.at-span/2;draw();}show(target);}};
      nav.append(button);
    }
    detail.append(nav);
    for (const button of track.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.key === `${point.kind || 'turn'}:${point.at}`));
  }
  function draw() {
    from = Math.max(Date.now()-24*HOUR, Math.min(Date.now()+24*HOUR-span,from));
    const focused = document.activeElement?.dataset?.key;
    track.replaceChildren();
    const width = viewport.clientWidth;
    viewport.classList.toggle('compact-updates',width/(span/HOUR)/4<36);
    viewport.classList.toggle('compact-turns',width/(span/HOUR)*(model.intervalMinutes/60)<50);
    const x = at => (at - from) / span * width;
    for (const [cls,label] of [['turn-row','Full turns'],['update-row','Between turns']]) track.append(element('span',`lane-label ${cls}`,label));
    const step = span > 12*HOUR ? 4*HOUR : span > 6*HOUR ? 2*HOUR : span < 2*HOUR ? HOUR/2 : HOUR;
    for (let at = Math.ceil(from / step)*step; at <= from+span; at += step) {
      const tick = element('span','axis-time',time(at)); tick.style.left = `${x(at)}px`; track.append(tick);
    }
    const now = Date.now();
    if (now >= from && now <= from+span) { const marker = element('span','now-marker','Now');marker.style.left = `${x(now)}px`;track.append(marker); }
    points = checkpoints(model, from, from+span, now);
    for (const point of points) {
      const turn = point.kind === 'turn';
      const button = element('button', `checkpoint ${turn ? 'turn-point '+point.state : 'update-point '+point.state}`);
      if (Date.now()-enteredAt < 450) button.classList.add('checkpoint-enter');
      if ((completions.get(point.at) || 0) > Date.now()) button.classList.add('checkpoint-complete');
      button.type = 'button';button.dataset.key = `${point.kind}:${point.at}`;
      button.style.left = `${x(point.at)}px`;
      const label = turn ? point.turn == null ? 'Turn' : `T${point.turn}` : point.weight > 1 ? ':30' : `:${point.minute}`;
      button.append(element('span','point-symbol',label));
      if (turn && span/ HOUR < width/65) button.append(element('span','point-state',states[point.state]));
      button.setAttribute('aria-label', `${time(point.at)}, ${turn ? label+', '+states[point.state] : point.labels.join(', ')+', '+states[point.state]}`);
      button.setAttribute('aria-pressed',String(selected?.at===point.at && (selected.kind||'turn')===point.kind));
      button.addEventListener('click',event=> { if (!moved || event.detail === 0) show(point); });
      track.append(button);
    }
    output.textContent = `${Math.round(span/HOUR*10)/10} ${span===HOUR ? 'hour' : 'hours'}`;
    root.querySelector('[data-zoom="in"]').disabled = span<=HOUR;
    root.querySelector('[data-zoom="out"]').disabled = span>=24*HOUR;
    if (focused) [...track.querySelectorAll('button')].find(b=>b.dataset.key===focused)?.focus({preventScroll:true});
  }
  function zoom(factor, ratio = .5) {
    ({from,span} = zoomWindow(from,span,from+span*ratio,factor));draw();
  }
  root.querySelector('[data-zoom="in"]').onclick = () => zoom(.5);
  root.querySelector('[data-zoom="out"]').onclick = () => zoom(2);
  root.querySelector('[data-zoom="reset"]').onclick = () => {span=defaultSpan;from=Date.now()-defaultSpan/3;draw();};
  // pan-y preserves ordinary page scrolling. Two pointers take over horizontal
  // timeline gestures; browser page zoom remains available outside the timeline.
  viewport.addEventListener('pointerdown',event=> {
    pointers.set(event.pointerId,event.clientX);moved=false;
    if(pointers.size===2) {
      const xs=[...pointers.values()];gesture={distance:Math.abs(xs[1]-xs[0]),mid:(xs[0]+xs[1])/2,from,span};
      for(const id of pointers.keys()) viewport.setPointerCapture(id);
    } else gesture={x:event.clientX,from,span};
  });
  viewport.addEventListener('pointermove',event=> {
    if(!pointers.has(event.pointerId))return;
    pointers.set(event.pointerId,event.clientX);
    if(pointers.size===2 && gesture.distance>0) {
      const xs=[...pointers.values()],distance=Math.abs(xs[1]-xs[0]);
      const ratio=(gesture.mid-viewport.getBoundingClientRect().left)/viewport.clientWidth;
      const z=zoomWindow(gesture.from,gesture.span,gesture.from+gesture.span*ratio,gesture.distance/Math.max(1,distance));
      span=z.span;from=z.from-( (xs[0]+xs[1])/2-gesture.mid)/viewport.clientWidth*span;moved=true;draw();
    } else if(pointers.size===1 && gesture.x!=null && Math.abs(event.clientX-gesture.x)>5) {
      from=gesture.from-(event.clientX-gesture.x)/viewport.clientWidth*span;moved=true;draw();
    }
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture']) viewport.addEventListener(name,event=> {pointers.delete(event.pointerId);gesture={};});
  viewport.addEventListener('wheel',event=> {if(event.ctrlKey || event.metaKey){event.preventDefault();zoom(Math.exp(event.deltaY*.005),(event.clientX-viewport.getBoundingClientRect().left)/viewport.clientWidth);}}, {passive:false});
  new ResizeObserver(draw).observe(viewport);
  root.closest('.tl-wrap').classList.add('is-live');
  draw();if(selected)show({...selected,kind:'turn'});
  setInterval(()=> {
    for(const el of document.querySelectorAll('[data-countdown]')) el.textContent=countdown(Date.parse(el.dataset.countdown)-Date.now());
  },1000);
  // Apply fresh tracker outcomes without losing zoom, focus or scroll position.
  let refreshing = false;
  async function refresh() {
    if (refreshing || pointers.size || document.hidden) return;
    refreshing = true;
    try {
      const response = await fetch('/', {cache:'no-store'});
      if (!response.ok) return;
      const page = new DOMParser().parseFromString(await response.text(),'text/html');
      const fresh = page.querySelector('.checkpoint-explorer');
      if (!fresh) return;
      const next = JSON.parse(fresh.dataset.turnTimeline);
      for (const at of completedTransitions(model,next)) completions.set(at,Date.now()+700);
      model = next;
      // Monitoring summaries refresh too. Details stay open if being read.
      for (const selector of ['.banner','.svc-main','.tl-summary','.turn-stamp','.st-foot']) {
        const targets = [...document.querySelectorAll(selector)];
        [...page.querySelectorAll(selector)].forEach((source,i) => {
          if (targets[i]) targets[i].replaceWith(source.cloneNode(true));
        });
      }
      const focused = document.activeElement;
      draw();
      const point = checkpoints(model,Date.now()-24*HOUR,Date.now()+24*HOUR,Date.now())
        .find(p => p.at === selected?.at && p.kind === (selected?.kind || 'turn'));
      if (point) {
        const navIndex = [...detail.querySelectorAll('button')].indexOf(focused);
        show(point);
        if (navIndex >= 0) detail.querySelectorAll('button')[navIndex]?.focus({preventScroll:true});
      }
      document.dispatchEvent(new Event('status:refresh'));
      for (const [at,until] of completions) if(until<Date.now())completions.delete(at);
    } catch { /* Keep the recorded snapshot if the network is unavailable. */ }
    finally { refreshing = false; }
  }
  setInterval(refresh,30_000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});

}
if (typeof document !== 'undefined') {
  let live = false;
  for (const root of document.querySelectorAll('.checkpoint-explorer')) {
    try { start(root); live = true; } catch { /* Keep the server summary available. */ }
  }
  if (!live) setTimeout(() => location.reload(),60_000);
}
