import { html, useState, useEffect, S, api, post, patch, load, toast, undoToast, deleteTask, openModal, askMinutes, startOfDay, addDays, hm, minsOf, dayLabel, DN, SH, dh, clock, n24, isoDate, fromIso, when, placeText, isAppt, priColor, People, peopleOf, pickPeople, projectById, Checklist } from './lib.js';
import { openTask } from './taskedit.js';
import { I } from './icons.js';
import { Count } from './ui.js';
import { openEventSheet, finishEvent, ClashCard, AlsoDots, DateTime, atTime } from './eventsheet.js';

export const keyParts = k => { const [t, p] = String(k).split('@'); return { task: +t, period: p == null ? 0 : +p }; };
export function unitOf(plan, key) { return plan.units[key] || plan.nextUnits?.[key] || null; }
export function currentUnit(plan) {
  if (!plan) return null;
  if (plan.active) {
    const k = Object.keys({ ...plan.nextUnits, ...plan.units }).find(k => { const p = keyParts(k); return p.task === plan.active.task_id && p.period === (plan.active.period || 0); });
    if (k) return unitOf(plan, k);
    return { key: String(plan.active.task_id), taskId: plan.active.task_id, period: plan.active.period, title: plan.active.title, points: [], duration: 0, spent: 0 };
  }
  if (plan.paused) {   // paused: stays here until it is resumed, done, postponed or stopped
    const pa = plan.paused, k = Object.keys({ ...plan.nextUnits, ...plan.units }).find(k => { const p = keyParts(k); return p.task === pa.task_id && p.period === (pa.period || 0); });
    if (k) return unitOf(plan, k);
  }
  return plan.nextKeys?.length ? unitOf(plan, plan.nextKeys[0]) : null;
}
const pausedOn = (plan, u) => plan.paused && u && plan.paused.task_id === u.taskId && (plan.paused.period || 0) === (u.period || 0);
const taskOf = id => S.state.tasks.find(t => t.id === id);
const running = (plan, u) => plan.active && u && plan.active.task_id === u.taskId && (plan.active.period || 0) === (u.period || 0);
const usedMin = (plan, u) => (u.spent || 0) + (running(plan, u) ? (Date.now() - plan.active.since) / 60000 : 0);

// tick the clock without re-rendering everything
export function useTick(ms = 15000) { const [, f] = useState(0); useEffect(() => { const t = setInterval(() => f(x => x + 1), ms); return () => clearInterval(t); }, []); }

async function togglePoint(u, i, on) {
  const t = taskOf(u.taskId); const pts = (t?.points || u.points || []).map((p, j) => j === i ? { ...p, done: on } : p);
  await patch('/api/tasks/' + u.taskId, { points: pts });
  if (on && pts.length && pts.every(p => p.done)) { await post(`/api/tasks/${u.taskId}/done`, { period: u.period || 0 }); toast('Completed'); }
  load(['tasks', 'plan']);
}
export function PointList({ u, big }) {
  const t = taskOf(u.taskId), pts = t?.points || u.points || [];
  if (!pts.length) return null;
  return html`<ul class=${'ptk' + (big ? '' : ' sm')}>${pts.map((p, i) => html`<li class=${p.done ? 'ok' : ''}><label><input type="checkbox" checked=${p.done} onChange=${e => togglePoint(u, i, e.target.checked)}/><span>${p.t}</span></label></li>`)}</ul>`;
}
function context(u) {
  const t = taskOf(u.taskId); if (!t) return u.p_name || '';
  const chain = []; let p = t.parent_id && taskOf(t.parent_id);
  while (p) { chain.unshift(p); p = p.parent_id && taskOf(p.parent_id); }
  const warn = chain.map(c => c.meta?.warn).filter(Boolean).pop();
  return { text: [u.p_name, ...chain.map(c => c.meta?.level === 'chapter' && c.meta.num ? `${c.meta.num} ${c.meta.short || c.title}` : c.title)].filter(Boolean).join(' · '), warn, num: t.meta?.n };
}

// an appointment: where and how to join; one you are in can be tracked (Start, Pause) and finished (Done). Tracked past its
// end it keeps its time, 30 min more each time, until Done
function ApptCard({ ev, lab, next }) {
  const tr = ev.track, on = !!tr?.since, used = (tr?.spent || 0) + (on ? (Date.now() - tr.since) / 60000 : 0), planned = Math.max(1, (ev.end - ev.start) / 60000);
  const act = async (fn, msg) => { try { await fn(); await load(['plan']); if (msg) toast(msg); } catch (e) { toast(e.message); } };
  const bs = [ev.join && html`<a class="join" href=${ev.join} target="_blank" rel="noopener">Join</a>`,
    !next && (on ? html`<button onClick=${() => act(() => post(`/api/events/${ev.id}/pause`))}>${I('pause', 16, { w: 2.4 })}Pause</button>`
      : html`<button class="go" onClick=${() => act(() => post(`/api/events/${ev.id}/start`))}>${I('play', 16, { w: 2 })}${tr ? 'Resume' : 'Start'}</button>`),
    !next && html`<button class="ok" onClick=${e => { e.stopPropagation(); finishEvent(ev, 'now'); }}>${I('check', 16, { w: 2.4 })}Done</button>`].filter(Boolean);
  return html`<div class=${'focus glass appt' + (next ? ' next' : ' hi')} onClick=${e => { if (!e.target.closest('a, button')) openEventSheet(ev); }}>
    <${Head} icon="pin" live=${!next}>${on ? 'In progress · until ' + hm(ev.end) : lab}<//>
    <div class="ft">${ev.title} <${AlsoDots} ev=${ev}/></div>
    <div class="ctx">${hm(ev.start)}–${hm(ev.end)}${placeText(ev.location) ? ' · ' + placeText(ev.location) : ''} · ${ev.cal}${ev.travel?.there && ev.before && ev.start > Date.now() ? html` · <span class="way" title=${`${dh(ev.travel.min)} by ${ev.travel.mode}`}>${I(ev.travel.mode, 12)}${hm(ev.start - ev.before * 60000)}</span>` : ''}</div>
    ${!next && tr && html`<${Timer} used=${used} planned=${planned}/>`}
    ${bs.length ? html`<${Btns}>${bs}<//>` : ''}</div>`;
}
// a focus card's head: the icon in its tile, the state in mono capitals (a steady dot when something runs)
const Head = ({ icon, live, children }) => html`<div class="chead"><span class="tile">${I(icon, 16, { w: 2 })}</span><span class=${'eyebrow lab' + (live ? ' live' : '')}>${children}</span></div>`;
// time used of the time planned: the minutes count up in the display face, the bar grows below
const Timer = ({ used, planned }) => html`<div class="timer"><span class="clk num"><${Count} v=${Math.floor(used)} f=${clock}/></span><span class="of">of ${dh(planned)}</span>
  <div class="bar"><i style=${{ width: Math.min(100, 100 * used / planned) + '%' }}></i></div></div>`;
// the buttons of a card in even rows: their number picks the grid (now.css), so a wrapped row never leaves one alone
const Btns = ({ children }) => { const k = [children].flat(4).filter(Boolean); return html`<div class="btns" data-n=${k.length} style=${{ '--n': k.length }}>${k}</div>`; };
export function FocusCard({ plan, big = true }) {
  useTick(10000);
  const u0 = currentUnit(plan), nowMs = Date.now();
  const appts = (plan.events || []).filter(e => e.blocks && !e.hidden && !e.all_day && e.end - e.start < 864e5 && e.end > nowMs).sort((a, b) => a.start - b.start);
  const curAppt = appts.find(e => e.start <= nowMs), nextAppt = appts.find(e => e.start > nowMs && e.start < nowMs + 864e5);
  const taskRuns = u0 && running(plan, u0);
  const next = (lab, u, ctx, btns) => html`<div class="focus glass next"><${Head} icon="forward">${lab}<//>
    ${ctx?.text && html`<div class="ctx">${ctx.text}</div>`}
    <div class="ft" onClick=${() => openTask(u.taskId)}>${ctx?.num ? html`<span class="n">${ctx.num} </span>` : ''}${u.title}</div>${btns || ''}</div>`;
  const free = until => html`<div class="focus glass idle"><${Head} icon="sun">Now<//><div class="ft num">Free</div><div class="ctx">Until ${when(until)}</div></div>`;
  if (curAppt && !taskRuns) return html`<${ApptCard} ev=${curAppt} lab=${'Now · until ' + hm(curAppt.end)}/>${u0 && next('Then · ' + (u0.first ? when(u0.first) : ''), u0)}`;
  if (nextAppt && !taskRuns && (!u0 || !u0.first || nextAppt.start < u0.first))
    return html`${free(nextAppt.start)}<${ApptCard} ev=${nextAppt} lab=${'Next · ' + when(nextAppt.start)} next/>`;
  const u = u0;
  if (!u) return html`<div class="focus glass idle"><${Head} icon="check">Now<//><div class="ft num">Nothing planned</div></div>`;
  const run = running(plan, u), rs = run && plan.active.mode === 'r', used = usedMin(plan, u), planned = Math.max(u.duration || 0, 1);
  const pz = !run && pausedOn(plan, u);
  const startsLater = !run && !pz && u.first && u.first > Date.now() + 60000;
  // forgot to start: from the planned time, 30 min more each time, until Done; shown a minute into the block, also if the plan was not reloaded
  const due = !run && !pz && (plan.late?.key === u.key ? plan.late : (plan.blocks || []).find(b => b.key === u.key && b.s <= nowMs && b.e > nowMs));
  const late = due && due.s < nowMs - 60000 ? due : null;
  const ctx = context(u);
  const act = async (fn, msg) => { try { await fn(); await load(['plan', 'tasks']); if (msg) toast(msg); } catch (e) { toast(e.message); } };
  const p = { task: u.taskId, period: u.period || 0 };
  // nothing right now: the free time is what matters; the next task follows, smaller
  if (startsLater) return html`${free(u.first)}${next('Next · ' + when(u.first), u, ctx, html`<${Btns}>
    <button onClick=${() => act(() => post('/api/timer/start', p))}>${I('play', 16, { w: 2 })}Start Now</button><button onClick=${() => moveDialog(u)}>Postpone</button><//>`)}`;
  return html`<div class=${'focus glass hi' + (run ? ' run' : '')}>
    <${Head} icon=${rs ? 'book' : pz ? 'pause' : 'now'} live=${run}>${rs ? 'Research' + (plan.active.note ? ' · ' + plan.active.note : '') : run ? 'In progress' + (plan.active.until ? ' · until ' + hm(plan.active.until) : '') : pz ? 'Paused · ' + hm(plan.paused.at) : 'Up now'}<//>
    ${ctx.text && html`<div class="ctx">${ctx.text}</div>`}
    <div class="ft" onClick=${() => openTask(u.taskId)}>${ctx.num ? html`<span class="n">${ctx.num} </span>` : ''}${u.title}</div>
    ${big ? html`<${PointList} u=${u} big/>` : (u.points?.length ? html`<div class="hint">${u.points.filter(x => x.done).length} of ${u.points.length}</div>` : '')}
    ${big && u.notes && html`<div class="notes">${u.notes.slice(0, 600)}</div>`}
    ${big && ctx.warn && html`<div class="w">${I('warn', 15)}${ctx.warn}</div>`}
    ${u.late && html`<div class="w late">${I('warn', 15)}Misses its deadline</div>`}
    <${Timer} used=${used} planned=${planned}/>
    <${Btns}>
      ${run && !rs ? html`<button onClick=${() => act(() => post('/api/timer/stop'))}>${I('pause', 16, { w: 2.4 })}Pause</button>` : html`<button class="go" onClick=${() => act(() => post('/api/timer/start', p))}>${I('play', 16, { w: 2 })}${rs || pz ? 'Resume' : 'Start'}</button>`}
      ${pz && html`<button onClick=${() => act(() => post('/api/timer/drop'))}>Stop</button>`}
      ${!run && late && html`<button onClick=${() => act(() => post('/api/timer/start', { ...p, planned: true }))}>${I('play', 16, { w: 2 })}Start from ${hm(late.s)}</button>`}
      ${rs && html`<button onClick=${() => act(() => post('/api/timer/stop'))}>${I('pause', 16, { w: 2.4 })}Stop</button>`}
      <button class="ok" onClick=${() => act(() => post(`/api/tasks/${u.taskId}/done`, { period: u.period || 0 }), 'Completed')}>${I('check', 16, { w: 2.4 })}Done</button>
      <button onClick=${() => act(() => post('/api/timer/more', { task: u.taskId, minutes: 30 }), '30 min added')}>+30 min</button>
      <button onClick=${() => moveDialog(u)}>Postpone</button>
    <//>
  </div>`;
}

export async function moveDialog(u) {
  const v = await openModal(close => html`<div class="modal sm"><h3>${u.title.slice(0, 80)}</h3>
    <div class="menu">
      <button onClick=${() => close('1h')}>${I('clock')}In 1 Hour</button>
      <button onClick=${() => close('tomorrow')}>${I('sun')}Tomorrow</button>
      <button onClick=${() => close('week')}>${I('calendar')}Next Week</button>
      ${u.recur ? html`<button onClick=${() => close('skip')}>${I('forward')}Skip This Time</button>` : html`<button onClick=${() => close('later')}>${I('forward')}Someday</button>`}
    </div><div class="acts"><button onClick=${() => close(null)}>Cancel</button></div></div>`);
  if (!v) return;
  const p = u.period || 0, t0 = startOfDay(Date.now());
  try {
    if (v === '1h') await post(`/api/tasks/${u.taskId}/postpone`, { period: p, until: Date.now() + 3600e3 });
    if (v === 'tomorrow') await post(`/api/tasks/${u.taskId}/postpone`, { period: p, until: addDays(t0, 1) });
    if (v === 'week') await post(`/api/tasks/${u.taskId}/postpone`, { period: p, until: addDays(t0, 7 - ((new Date().getDay() + 6) % 7)) });
    if (v === 'skip') await post(`/api/tasks/${u.taskId}/skip`, { period: p });
    if (v === 'later') await patch('/api/tasks/' + u.taskId, { auto: false });
    await load(['plan', 'tasks']);
  } catch (e) { toast(e.message); }
}

async function askResearch(plan) {
  const u = currentUnit(plan); if (!u) return;
  if (plan.active && plan.active.mode === 'r') { await post('/api/timer/stop'); return load(['plan']); }
  const r = await openModal(close => { const B = () => { const [how, setHow] = useState('now'), [m, setM] = useState(15), [n, setN] = useState('');
    return html`<div class="modal sm"><h3>Research</h3><p class="hint">${u.title.slice(0, 70)}</p>
      <input type="text" style="width:100%" placeholder="Topic (optional)" value=${n} onInput=${e => setN(e.target.value)}/>
      <div class="row" style="margin:10px 0"><label><input type="radio" checked=${how === 'now'} onChange=${() => setHow('now')}/> Start now</label><label><input type="radio" checked=${how === 'past'} onChange=${() => setHow('past')}/> Already done:</label><input type="number" min="5" step="5" value=${m} style="width:70px" onInput=${e => { setM(e.target.value); setHow('past'); }}/> min</div>
      <div class="acts"><button onClick=${() => close(null)}>Cancel</button><button class="pri" onClick=${() => close({ how, m: +m, note: n.trim() })}>OK</button></div></div>`; }; return html`<${B}/>`; });
  if (!r) return;
  if (r.how === 'now') await post('/api/timer/start', { task: u.taskId, period: u.period || 0, mode: 'r', note: r.note });
  else await post('/api/timer/research', { task: u.taskId, period: u.period || 0, minutes: r.m, note: r.note });
  load(['plan']);
}
// Break / Block Time at a time you choose: shown like Lunch, the plan works around it; from the calendar at the time
// clicked (or the range dragged). The same Start | End as an appointment.
export async function blockTime(date, end = null) {
  const t0 = date && date !== startOfDay(date) ? date : Math.ceil(Date.now() / 900000) * 900000, t1 = end && end > t0 ? end : t0 + 30 * 60000;
  const r = await openModal(close => { const B = () => {
    const [f, setF] = useState({ sd: isoDate(t0), st: hm(t0), ed: isoDate(t1), et: hm(t1), t: '', tried: false }), set = x => setF({ ...f, ...x });
    const s = atTime(f.sd, f.st), e = atTime(f.ed, f.et), ok = e > s;
    const setStart = x => { const n = { ...f, ...x }, ne = atTime(n.sd, n.st) + Math.max(e - s, 5 * 60000); n.ed = isoDate(ne); n.et = hm(ne); setF(n); };
    return html`<div class="modal sm appt"><input type="text" class="ttl" placeholder="Break" value=${f.t} onInput=${x => set({ t: x.target.value })}/>
      <div class="box" style="margin-top:12px"><div class=${'cell two' + (f.tried && !ok ? ' bad' : '')}>
        <div><span class="lbl">Start</span><${DateTime} d=${f.sd} t=${f.st} setD=${v => setStart({ sd: v })} setT=${v => setStart({ st: v || f.st })}/></div>
        <div><span class="lbl">End</span><${DateTime} d=${f.ed} t=${f.et} setD=${v => set({ ed: v })} setT=${v => set({ et: v || f.et })}/></div></div></div>
      <div class="acts"><button onClick=${() => close(null)}>Cancel</button><button class=${'pri' + (ok ? '' : ' off')} onClick=${() => ok ? close({ s, e, t: f.t }) : set({ tried: true })}>Add</button></div></div>`; }; return html`<${B}/>`; });
  if (!r) return;
  try { await post('/api/appts', { start: r.s, end: r.e, title: r.t.trim() || 'Break', kind: 'break' }); load(['plan']); } catch (e) { toast(e.message); }
}
export function IntrBar({ plan, cols }) {
  const go = async (fn) => { try { await fn(); await load(['plan']); } catch (e) { toast(e.message); } };
  const c = cols && 4 % cols ? 2 : cols;   // four buttons: 4, 2 or 1 in a row, never 3 + 1
  return html`<div class="intr" style=${c ? { gridTemplateColumns: `repeat(${c},minmax(0,1fr))` } : null}>
    <button onClick=${async () => { const r = await askMinutes('Break', [10, 15, 20, 30, 60], 15); if (r?.m) go(() => post('/api/now/break', { minutes: r.m, title: 'Break' })); }}><span class="tile">${I('cup', 18)}</span>Break</button>
    <button onClick=${() => go(() => post('/api/now/break', { minutes: 45, title: 'Lunch' }))}><span class="tile">${I('fork', 18)}</span>Lunch</button>
    <button onClick=${async () => { const r = await askMinutes('Interruption', [5, 10, 15, 30, 60], 15, 'Reason (optional)'); if (r?.m) go(() => post('/api/now/interrupt', { minutes: r.m, title: r.t })); }}><span class="tile">${I('bolt', 18)}</span>Interrupted</button>
    <button onClick=${() => askResearch(plan)}><span class="tile">${I('book', 18)}</span>Research</button>
  </div>`;
}

// a planned task block: title, day and time (pins it there), move it, open the task
export async function blockSheet(u, bl) {
  const t = S.state.tasks.find(x => x.id === u.taskId);
  const r = await openModal(close => { const B = () => { const [f, setF] = useState({ title: u.title, day: isoDate(bl.s), s: hm(bl.s), e: hm(bl.e) });
    return html`<div class="modal sm"><input type="text" class="ttl" value=${f.title} onInput=${e => setF({ ...f, title: e.target.value })}/>
      <div class="hint" style="margin:6px 0 10px">${u.p_name}${bl.parts > 1 ? ` · ${bl.part}/${bl.parts}` : ''}</div>
      <div class="box"><div class="cell"><span>Day</span><input type="date" value=${f.day} onInput=${e => setF({ ...f, day: e.target.value })}/></div>
        <div class="cell"><span>Time</span><span class="row" style="gap:6px;flex:none"><input class="t24" value=${f.s} onChange=${e => setF({ ...f, s: n24(e.target.value) || f.s })}/>–<input class="t24" value=${f.e} onChange=${e => setF({ ...f, e: n24(e.target.value) || f.e })}/></span></div></div>
      <div class="sect" style="margin:16px 4px 6px">Move To</div><div class="menu">
        <button onClick=${() => close({ ...f, move: '1h' })}>${I('clock')}In 1 Hour</button>
        <button onClick=${() => close({ ...f, move: 'tomorrow' })}>${I('sun')}Tomorrow</button>
        <button onClick=${() => close({ ...f, move: 'week' })}>${I('calendar')}Next Week</button>
        ${u.recur ? html`<button onClick=${() => close({ ...f, move: 'skip' })}>${I('forward')}Skip This Time</button>` : html`<button onClick=${() => close({ ...f, move: 'later' })}>${I('forward')}Someday</button>`}
        <button onClick=${() => close({ ...f, move: 'open' })}>${I('list')}Open Task</button></div>
      <div class="acts"><button class="ok" style="margin-right:auto" onClick=${() => close({ ...f, move: 'done' })}>${I('check', 16, { w: 2.4 })}Done</button><button onClick=${() => close(null)}>Cancel</button><button class="pri" onClick=${() => close(f)}>Save</button></div></div>`; }; return html`<${B}/>`; });
  if (!r) return;
  const p = u.period || 0, t0 = startOfDay(Date.now());
  try {
    if (r.title.trim() && r.title.trim() !== u.title && t) await patch('/api/tasks/' + u.taskId, { title: r.title.trim() });
    if (r.move === 'open') return openTask(u.taskId);
    if (r.move === 'done') await post(`/api/tasks/${u.taskId}/done`, { period: p });
    else if (r.move === '1h') await post(`/api/tasks/${u.taskId}/postpone`, { period: p, until: Date.now() + 3600e3 });
    else if (r.move === 'tomorrow') await post(`/api/tasks/${u.taskId}/postpone`, { period: p, until: addDays(t0, 1) });
    else if (r.move === 'week') await post(`/api/tasks/${u.taskId}/postpone`, { period: p, until: addDays(t0, 7 - ((new Date().getDay() + 6) % 7)) });
    else if (r.move === 'skip') await post(`/api/tasks/${u.taskId}/skip`, { period: p });
    else if (r.move === 'later') await patch('/api/tasks/' + u.taskId, { auto: false });
    else {
      const s = fromIso(r.day) + (+r.s.slice(0, 2) * 60 + +r.s.slice(3)) * 60000, e = fromIso(r.day) + (+r.e.slice(0, 2) * 60 + +r.e.slice(3)) * 60000;
      if (s !== bl.s || e !== bl.e) { if (!(e > s)) return toast('End must be after start'); await post(`/api/tasks/${u.taskId}/pin`, { period: p, oldStart: bl.s, s, e }); }
    }
    await load(['plan', 'tasks']);
  } catch (e) { toast(e.message); }
}

// a task of a shared project (the people it is for are shown by their pictures)
const sharedTask = u => { const t = S.state.tasks.find(x => x.id === u.taskId); return t && (projectById(t.project_id)?.members || []).length > 1 ? t : null; };
export function Timeline({ plan, date, head = true }) {
  const [sel, setSel] = useState(null);
  // tap selects an entry, a second tap opens it
  const tap = (key, open) => e => { if (e.target.closest('input,button,a')) return; if (sel === key) { setSel(null); open(); } else setSel(key); };
  const d0 = startOfDay(date), d1 = addDays(d0, 1), isT = d0 === startOfDay(Date.now()), now = Date.now(), cur = currentUnit(plan);
  const items = [];
  (plan.busy || []).filter(b => b.e > d0 && b.s < d1).forEach(b => items.push({ s: b.s, e: b.e, busy: b }));
  (plan.events || []).filter(e => e.blocks && !e.hidden && e.end > d0 && e.start < d1).forEach(e => items.push({ s: e.start, e: e.end, busy: { t: e.title, cal: e.cal, allDay: e.all_day, ev: e } }));
  plan.blocks.filter(b => b.e > d0 && b.s < d1).forEach(b => items.push({ s: b.s, e: b.e, bl: b }));
  if (isT) (plan.done || []).filter(x => x.at >= d0 && x.at < d1).forEach(x => items.push({ s: x.at, e: x.at, done: x }));
  items.sort((a, b) => a.s - b.s || a.e - b.e);
  const tot = items.filter(x => x.bl).reduce((a, x) => a + (x.e - x.s) / 60000, 0);
  const out = []; let placed = false;
  // the red line: inside the entry that is running, as far down as it has got; between entries in free time
  const line = x => { if (!isT || placed || x.done || !(x.s <= now && now < x.e)) return null; placed = true; return html`<i class="nl" style=${{ top: (100 * (now - x.s) / (x.e - x.s)).toFixed(1) + '%' }}></i>`; };
  items.forEach((x, i) => {
    if (isT && !placed && x.s >= now) { out.push(html`<li class="nowline"><span>${hm(now)}</span></li>`); placed = true; }
    if (x.busy) out.push(html`<li class=${'busy' + (x.busy.ev && sel === 'e' + x.busy.ev.id ? ' sel' : '') + (x.busy.ev?.done ? ' dn' : '') + (x.e <= now && isT ? ' past' : '')} onClick=${x.busy.ev ? tap('e' + x.busy.ev.id, () => openEventSheet(x.busy.ev)) : null}>${line(x)}<span class="tm">${x.busy.allDay || (x.s <= d0 && x.e >= d1) ? 'All day' : hm(x.s) + '–' + hm(x.e)}</span><span class="mid">${x.busy.ev && isT && x.s <= now && !x.busy.allDay ? html`<input type="checkbox" checked=${!!x.busy.ev.done} disabled=${!!x.busy.ev.done} onChange=${() => finishEvent(x.busy.ev, x.e > now ? 'now' : 'planned')}/>` : ''}<span class="tx">${x.busy.ev ? html`<span class="kind" title="Fixed appointment">${I('pin', 12)}</span>` : ''}${x.busy.t}${x.busy.ev ? html` <${AlsoDots} ev=${x.busy.ev}/>` : ''}${placeText(x.busy.ev?.location) ? html`<span class="hint loc"> · ${placeText(x.busy.ev.location)}</span>` : ''}${x.busy.ev?.travel?.there && x.busy.ev.before ? html`<span class="hint way" title=${`${dh(x.busy.ev.travel.min)} by ${x.busy.ev.travel.mode}`}> · ${I(x.busy.ev.travel.mode, 12)}${hm(x.busy.ev.start - x.busy.ev.before * 60000)}</span>` : ''}</span></span>
      ${x.busy.ev?.join ? html`<a class="join" href=${x.busy.ev.join} target="_blank" rel="noopener">Join</a>` : x.busy.id ? html`<button class="sk icon" title="Remove" onClick=${async () => { const b = x.busy; try { await api('/api/appts/' + b.id, { method: 'DELETE', body: {} }); await load(['plan']); undoToast('Removed', () => post('/api/appts', { start: x.s, end: x.e, title: b.t, kind: b.kind === 'break' ? 'break' : 'appt' }), ['plan']); } catch (e) { toast(e.message); } }}>${I('x', 14)}</button>` : html`<span></span>`}</li>`);
    else if (x.done) out.push(html`<li class="dn" style=${{ '--c': x.done.color }}><span class="tm">${hm(x.s)}</span><span class="mid"><span class="ck">${I('check', 13, { w: 2.6 })}</span><span class="tx" onClick=${() => openTask(x.done.id)}>${x.done.title}</span></span><span></span></li>`);
    else { const u = unitOf(plan, x.bl.key); if (!u) return;
      const k = 'b' + x.bl.key + ':' + x.s;
      out.push(html`<li class=${(cur && cur.key === u.key && isT ? 'cur' : '') + (sel === k ? ' sel' : '')} style=${{ '--c': u.p_color }} onClick=${tap(k, () => blockSheet(u, x.bl))}>${line(x)}<span class="tm">${hm(x.s)}–${hm(x.e)}</span>
        <span class="mid"><input type="checkbox" onChange=${async () => { await post(`/api/tasks/${u.taskId}/done`, { period: u.period || 0 }); load(['plan', 'tasks']); }}/><span class="tx">${isAppt(u.meta) ? html`<span class="kind" title="Appointment">${I('flex', 12)}</span>` : ''}${u.title}${x.bl.parts > 1 ? html` <span class="hint">(${x.bl.part}/${x.bl.parts})</span>` : ''}</span></span>
        <span class="end">${sharedTask(u) && html`<${People} ids=${peopleOf(sharedTask(u))}/>`}<span class="dur" title="Planned time">${dh(u.duration)}</span></span></li>`); }
  });
  if (isT && !placed) out.push(html`<li class="nowline"><span>${hm(now)}</span></li>`);
  if (!items.length) out.push(html`<li class="busy"><span class="tm"></span><span class="mid">Free</span><span></span></li>`);
  return html`<div class=${'glass tl' + (isT ? ' today' : '')}>${head && html`<div class="chead tlh"><span class="tile">${I(isT ? 'now' : 'calendar', 16, { w: 2 })}</span><span class="eyebrow">${isT ? 'Today' : `${DN[new Date(d0).getDay()]} ${SH(d0)}`}</span><span class="aside">${tot ? dh(tot) : ''}</span></div>`}<ul class="tline">${out}</ul></div>`;
}

// To-do: tasks with No Time (never planned), a plain list: add in one line, tick off, due dates first
function TodoList({ plan }) {
  const [q, setQ] = useState(''), [busy, setBusy] = useState(false), st = S.state;
  const byId = new Map(st.tasks.map(t => [t.id, t])), t0 = startOfDay(Date.now());
  const L = (plan.later || []).map(u => ({ u, t: byId.get(u.taskId) || {} }))
    .sort((a, b) => (a.t.deadline ? fromIso(a.t.deadline) : 9e15) - (b.t.deadline ? fromIso(b.t.deadline) : 9e15) || (a.u.priority - b.u.priority) || (a.t.created_at || 0) - (b.t.created_at || 0));
  const pid = (st.projects.find(p => String(p.id) === localStorage.getItem('last-project') && !p.archived) || st.projects.find(p => p.name === 'Inbox' && p.owner_id === st.me.id) || st.projects[0] || {}).id;
  const add = async () => { const title = q.trim(); if (!title || busy || !pid) return; setBusy(true);
    try { await post('/api/tasks', { title, project_id: pid, auto: false, duration: 15, assignee_id: st.me.id }); setQ(''); await load(['plan', 'tasks']); } catch (e) { toast(e.message); } finally { setBusy(false); } };
  const tick = async u => { await post(`/api/tasks/${u.taskId}/done`, { period: u.period || 0 }); load(['plan', 'tasks']); };
  return html`<div class="glass later todo"><div class="chead tlh"><span class="tile">${I('list', 16, { w: 2 })}</span><span class="eyebrow">To-do</span><span class="aside">${L.length ? html`<${Count} v=${L.length}/>` : ''}</span></div><ul>
    ${L.map(({ u, t }) => { const dl = t.deadline ? fromIso(t.deadline) : null, pts = u.points || [];
      return html`<li key=${u.key}><input type="checkbox" onChange=${() => tick(u)}/>
        <span class="grow todotx"><span class="tx" onClick=${() => openTask(u.taskId)}>${u.priority <= 1 ? html`<span class="flag" style=${{ background: priColor(u.priority) }}></span>` : ''}${u.title}</span>${pts.length ? html`<${Checklist} t=${{ ...t, id: u.taskId, points: pts }}/>` : ''}</span>
        ${dl && html`<span class=${'chip' + (dl < t0 ? ' late' : dl < addDays(t0, 2) ? ' warn' : '')}>${SH(dl)}</span>`}
        ${sharedTask(u) && html`<${People} ids=${peopleOf(sharedTask(u))} onClick=${() => pickPeople(sharedTask(u))}/>`}
        <span class="pdot" title=${u.p_name} style=${{ background: u.p_color }}></span>
        <button class="sk icon" title="Plan" onClick=${async () => { await patch('/api/tasks/' + u.taskId, { auto: true }); load(['plan', 'tasks']); }}>${I('calendar', 15)}</button></li>`; })}
    <li class="todoadd"><span class="plus">${I('plus', 14, { w: 2.2 })}</span><input type="text" placeholder="New To-do" value=${q} onInput=${e => setQ(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}/></li></ul></div>`;
}
export function FinishLines({ plan }) {
  const ps = S.state.projects.filter(p => p.target_date && !p.archived);
  return ps.map(p => { const e = plan.projectEnds?.[p.id], late = e && e > addDays(fromIso(p.target_date), 1);
    return html`<div class="ms glass"><span>${p.name}</span><span><b class=${late ? 'late' : ''}>${e ? `${DN[new Date(e).getDay()]} ${SH(e)}` : 'Done'}</b> <span class="hint">/ ${SH(fromIso(p.target_date))}</span></span></div>`; });
}
// group event vs. your own event at the same time: pick which one wins (your own → #TAG-blocked in the group event)
function Clashes() {
  const [c, setC] = useState(null);
  useEffect(() => { api('/api/clashes').then(setC).catch(() => {}); }, [S.state.plan]);
  if (!c?.items.length) return null;
  return html`<div class="glass clashes"><div class="chead tlh"><span class="tile">${I('warn', 16, { w: 2 })}</span><span class="eyebrow">Clashes</span><span class="aside">${c.items.length}</span></div>
    ${c.items.map(x => html`<${ClashCard} key=${x.key + x.choice} c=${x} tag=${c.tag} onChange=${setC}/>`)}</div>`;
}
// in the title row of Now: all time today and this week (work and appointments), the focus project (newest outline project) alone, and when
// each project with a target will be finished
export function NowStats() {
  const [s, setS] = useState(null), plan = S.state.plan;
  useEffect(() => {
    const get = () => { if (document.visibilityState === 'visible') api('/api/stats').then(setS).catch(() => {}); };
    get(); const t = setInterval(get, 60000); return () => clearInterval(t);     // counts on during a meeting or a session
  }, [plan]);
  const ps = plan ? S.state.projects.filter(p => p.target_date && !p.archived) : [];
  const th = s?.focus && S.state.projects.find(p => p.id === s.focus)?.name || 'Focus';
  const it = (v, l, cls = '', title) => html`<span class="ts" title=${title}><b class=${'num ' + cls}>${v}</b><small>${l}</small></span>`;
  const mins = m => html`<${Count} v=${m || 0} f=${dh}/>`;
  return html`<div class="tstats">${s && html`${it(mins(s.today), 'Today')}${it(mins(s.week), 'Week')}
    ${s.focus && html`${it(mins(s.focusToday), th + ' today')}${it(mins(s.focusWeek), th + ' week')}`}`}
    ${ps.map(p => { const e = plan.projectEnds?.[p.id], late = e && e > addDays(fromIso(p.target_date), 1);
      return it(e ? `${DN[new Date(e).getDay()]} ${SH(e)}` : 'Done', p.name + ' finished', late ? 'late' : '', `${p.name}: target ${SH(fromIso(p.target_date))}`); })}</div>`;
}

// how far today's planned work has got: what was done today against that plus what is still planned for today (the task
// running now counts as planned); its time is what the open blocks still hold
export function dayProgress(plan, now = Date.now()) {
  const d0 = startOfDay(now), d1 = addDays(d0, 1);
  const done = (plan.done || []).filter(x => x.at >= d0 && x.at < d1).length;
  const keys = new Set((plan.blocks || []).filter(b => b.s < d1 && b.e > d0 && b.e > now).map(b => b.key));
  const u = plan.active && currentUnit(plan); if (u && running(plan, u)) keys.add(u.key);
  const left = (plan.blocks || []).filter(b => b.s < d1 && b.e > now).reduce((a, b) => a + (Math.min(b.e, d1) - Math.max(b.s, now, d0)) / 60000, 0);
  const all = done + keys.size;
  return { done, open: keys.size, all, left: Math.round(left), pct: all ? Math.round(100 * done / all) : 0 };
}
function DayRing({ plan }) {
  const g = dayProgress(plan), R = 52, C = 2 * Math.PI * R;
  return html`<div class="glass nday">
    <div class="chead"><span class="tile">${I('sun', 16, { w: 2 })}</span><span class="eyebrow">Progress</span><span class="aside">${g.done} of ${g.all}</span></div>
    <div class="ring">
      <svg viewBox="0 0 120 120" aria-hidden="true"><circle class="trk" cx="60" cy="60" r=${R}/>
        <circle class="val" cx="60" cy="60" r=${R} style=${{ strokeDasharray: C, strokeDashoffset: C * (1 - g.pct / 100), '--C': C }}/></svg>
      <div class="c"><b class="num"><${Count} v=${g.pct}/><small>%</small></b><span class="lbl">today</span></div>
    </div>
    <div class="nstat"><div><b class="num"><${Count} v=${g.done}/></b><small>Done</small></div><div><b class="num"><${Count} v=${g.open}/></b><small>Open</small></div><div><b class="num"><${Count} v=${g.left} f=${dh}/></b><small>Planned</small></div></div>
  </div>`;
}

export default function NowView() {
  const plan = S.state.plan;
  if (!plan) return html`<div class="empty"></div>`;
  const days = []; let d = addDays(startOfDay(Date.now()), 1);
  for (let g = 0; g < 14 && days.length < 4; g++, d = addDays(d, 1)) if (plan.blocks.some(b => b.s >= d && b.s < addDays(d, 1))) days.push(d);
  // a grid of cards: what is now beside the day's progress, the day beside the lists, the next days in a row; on a phone one column
  return html`<div class="now">
    <div class="nfocus"><${FocusCard} plan=${plan}/></div>
    <${DayRing} plan=${plan}/>
    <div class="ncol a"><${IntrBar} plan=${plan}/><${Timeline} plan=${plan} date=${Date.now()}/></div>
    <div class="ncol b"><${TodoList} plan=${plan}/><${Clashes}/>
      ${(plan.unplaced || []).length ? html`<div class="ms glass"><b class="late">${plan.unplaced.length} not scheduled</b><span class="hint">no free time</span></div>` : ''}</div>
    ${days.length ? html`<div class="ndays" data-n=${days.length} style=${{ '--n': days.length }}>${days.map(x => html`<${Timeline} key=${x} plan=${plan} date=${x}/>`)}</div>` : ''}
  </div>`;
}
