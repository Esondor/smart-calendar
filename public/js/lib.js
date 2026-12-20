import { h, render } from '/vendor/preact.mjs';
import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from '/vendor/hooks.mjs';
import htm from '/vendor/htm.mjs';
export const html = htm.bind(h);
export { h, render, useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback };
import { applyBackground } from './backgrounds.js';

// ---------- API ----------
export async function api(path, opt = {}) {
  const r = await fetch(path, { method: opt.method || (opt.body ? 'POST' : 'GET'), credentials: 'same-origin',
    headers: { 'x-sc': '1', ...(opt.body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: opt.body !== undefined ? JSON.stringify(opt.body) : undefined });
  if (r.status === 401 && !opt.noAuth) { S.set({ me: null }); throw new Error('Not signed in'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 403 && j.code === 'need2fa') { S.set({ must2fa: j.reason || 'setup' }); throw new Error(j.error); }
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
// actions that can be taken back: a toast with Undo after each of them
const UNDO = [
  [/^\/api\/tasks\/(\d+)\/done$/, b => b.done !== false, 'Completed', (id, b) => post(`/api/tasks/${id}/done`, { period: b.period, done: false })],
  [/^\/api\/tasks\/(\d+)\/skip$/, () => true, 'Skipped', (id, b) => post(`/api/tasks/${id}/done`, { period: b.period, done: false })],
  [/^\/api\/tasks\/(\d+)\/postpone$/, () => true, 'Postponed', (id, b) => post(`/api/tasks/${id}/auto`, { period: b.period || 0 })],
  [/^\/api\/tasks\/(\d+)\/pin$/, b => b.s != null && b.oldStart, 'Moved', (id, b) => post(`/api/tasks/${id}/pin`, { period: b.period || 0, oldStart: b.s, s: null })],
];
export const post = async (p, body = {}) => {
  const r = await api(p, { method: 'POST', body });
  for (const [re, when_, msg, undo] of UNDO) { const m = p.match(re); if (m && when_(body)) { toast(msg, 5000, async () => { try { await undo(m[1], body); await load(['tasks', 'plan']); } catch (e) { toast(e.message); } }); break; } }
  return r;
};
export const patch = (p, body = {}) => api(p, { method: 'PATCH', body });
// a delete or a move: the toast says so, with Undo for a few seconds (the only toast for that action)
export const undoToast = (msg, fn, what = ['plan', 'tasks']) => toast(msg, 6000, async () => { try { await fn(); await load(what); toast('Undone'); } catch (e) { toast(e.message); } });
// a calendar event back: deleted → restored as it was, moved → its old time (found by calendar and Google id)
export const restoreEvent = ev => post('/api/events/undo', { restore: true, calendar_id: ev.calendar_id, ext_id: ev.ext_id, title: ev.title, start: ev.start, end: ev.end, all_day: !!ev.all_day, location: ev.location || null, free: !!ev.free });
export const eventBack = ev => post('/api/events/undo', { calendar_id: ev.calendar_id, ext_id: ev.ext_id, start: ev.start, end: ev.end });
// a deleted task (with its sub-tasks, rounds, sessions …) back, within an hour
export const deleteTask = async (id, msg = 'Deleted') => { const r = await del('/api/tasks/' + id); undoToast(msg, () => post('/api/tasks/restore', { token: r.undo })); return r; };
export const del = p => api(p, { method: 'DELETE', body: {} });
// deleting an appointment of a calendar with a filtered copy: asked where. By default only the copy (Hide for Me: the
// original stays in its calendar, no longer blocks); "Also in …" deletes the original too. 'copy' | 'orig' | null (cancelled)
export async function deleteWhere(ev, all = false) {
  const cals = S.state.accounts.flatMap(a => a.calendars || []), src = cals.find(c => c.id === ev.calendar_id), copy = src?.mirror_to && cals.find(c => c.id === src.mirror_to);
  const what = `Delete “${ev.title}”${all ? ' and all its repeats' : ''}?`;
  if (!copy || ev.mine === false || ev.hidden) return !all || await confirmDialog(what, 'Delete', true) ? 'orig' : null;
  return openModal(close => html`<div class="modal sm" onKeyDown=${e => e.key === 'Enter' && close('copy')}><p style="margin:0 0 6px">${what}</p>
    <div class="acts"><button onClick=${() => close(null)}>Cancel</button><button class="danger" onClick=${() => close('orig')}>Also in ${src.name}</button><button class="pri" onClick=${() => close('copy')}>Only in ${copy.name}</button></div></div>`);
}
// the event gone where deleteWhere said, with Undo; false when cancelled. undo(fn) gets the way back (the calendar's ⌘Z)
export async function deleteEvent(ev, all = false, undo) {
  const w = await deleteWhere(ev, all); if (!w) return false;
  if (w === 'copy') { await post(`/api/events/${ev.id}/hide`, { series: all }); const back = () => post(`/api/events/${ev.id}/show`); if (undo) undo(back); else undoToast('Deleted in copy', back, ['plan']); return true; }
  await del(`/api/events/${ev.id}?scope=${all ? 'all' : 'one'}`);
  if (all) { if (!undo) toast('Deleted'); return true; }
  const back = () => restoreEvent(ev); if (undo) undo(back); else undoToast('Deleted', back, ['plan']); return true;
}

// ---------- store ----------
const subs = new Set();
export const S = {
  state: { me: undefined, settings: null, users: [], projects: [], tasks: [], plan: null, accounts: [], sync: '', route: location.hash || '#/now' },
  set(p) { Object.assign(this.state, p); subs.forEach(f => f()); },
};
// subscribed right in the render (layout effect), so a change that lands before the first paint is not missed
export function useStore() { const [, f] = useState(0); useLayoutEffect(() => { const g = () => f(x => x + 1); subs.add(g); return () => subs.delete(g); }, []); return S.state; }

let loading = {};
export async function load(what = ['projects', 'tasks', 'plan']) {
  const jobs = [];
  const once = (k, fn) => { if (loading[k]) return loading[k]; loading[k] = fn().finally(() => { loading[k] = null; }); jobs.push(loading[k]); };
  if (what.includes('boot')) once('boot', async () => { const b = await api('/api/bootstrap'); applyBackground(b.settings?.view?.bg); S.set({ me: b.me, settings: b.settings, users: b.users, google: b.google, vapid: b.vapid, baseUrl: b.baseUrl, hasAccounts: b.hasAccounts, must2fa: b.must2fa, mail: !!b.mail, maps: !!b.maps }); });
  if (what.includes('projects')) once('projects', async () => S.set({ projects: await api('/api/projects') }));
  if (what.includes('tasks')) once('tasks', async () => S.set({ tasks: await api('/api/tasks') }));
  if (what.includes('plan')) once('plan', async () => { const now = Date.now(), from = startOfDay(now) - 864e5; S.set({ plan: await api(`/api/plan?from=${from}&to=${from + 16 * 864e5}`) }); });
  if (what.includes('accounts')) once('accounts', async () => S.set({ accounts: await api('/api/accounts') }));
  if (what.includes('requests')) once('requests', async () => S.set({ requests: await api('/api/requests') }));
  if (what.includes('inbox')) once('inbox', async () => S.set({ inbox: await api('/api/inbox') }));
  await Promise.all(jobs).catch(e => { if (S.state.me !== null) toast(e.message); });   // no toast on the sign-in screen
}
// live updates from the server (other devices, partner, calendar sync)
let es = null, debounce = null;
export function connectStream() {
  if (es) es.close();
  es = new EventSource('/api/stream');
  es.onmessage = e => {
    const { what } = JSON.parse(e.data);
    if (what === 'hello') return S.set({ sync: 'live' });
    clearTimeout(debounce);
    debounce = setTimeout(() => load(what === 'sync' ? ['plan', 'tasks', 'accounts', 'projects', 'inbox'] : what === 'requests' || what === 'inbox' ? ['requests', 'inbox'] : what === 'timer' || what === 'plan' ? ['plan'] : ['plan', 'tasks', 'projects']), 250);
  };
  es.onerror = () => S.set({ sync: 'offline – reconnecting' });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { checkBuild(); if (S.state.me) load(['plan', 'tasks', 'requests', 'inbox']); } });
// a new version on the server (a redeploy): reload once, so a phone's home-screen app never keeps running old code
let build0 = null;
export async function checkBuild() {
  try { const b = (await (await fetch('/build', { cache: 'no-store' })).json()).build; if (!build0) { build0 = b; return; }
    if (b && b !== build0 && !document.querySelector('.modal')) { build0 = b; location.reload(); } } catch { /* offline: next time */ }
}
checkBuild(); setInterval(checkBuild, 5 * 60000);

// ---------- time + format ----------
export const startOfDay = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return +d; };
export const addDays = (ms, n) => { const d = new Date(ms); d.setDate(d.getDate() + n); return +d; };
export const pad = n => String(n).padStart(2, '0');
export const isoDate = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const fromIso = s => +new Date(s + 'T00:00:00');
export const hm = ms => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const minsOf = ms => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };
export const DN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const SH = ms => { const d = new Date(ms); return `${d.getDate()} ${MN[d.getMonth()]}`; };
export const dayLabel = ms => { const t = startOfDay(Date.now()), d = startOfDay(ms); return d === t ? 'today' : d === addDays(t, 1) ? 'tomorrow' : d === addDays(t, -1) ? 'yesterday' : `${DN[new Date(ms).getDay()]} ${SH(ms)}`; };
export const when = ms => ms ? `${dayLabel(ms)} ${hm(ms)}` : '';
// one of several choices: the knob is liquid, its leading edge goes first and the trailing one follows, both overshooting a
// little. opts: [value, label, { title, disabled }]; color: the knob's color for a value (Priority: green → red)
export function SwitchN({ opts, value, set, wide = false, color = null, cls = '' }) {
  const i = Math.max(0, opts.findIndex(([v]) => v === value)), prev = useRef(i), dir = i > prev.current ? ' fwd' : i < prev.current ? ' back' : '';
  const ref = useRef();
  // in a row that scrolls sideways (many projects): the chosen one moves into view
  useEffect(() => { if (prev.current !== i) ref.current?.querySelectorAll('button')[i]?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }); prev.current = i; });
  return html`<div ref=${ref} class=${'swn' + dir + (wide ? ' wide' : '') + (cls ? ' ' + cls : '')} style=${{ '--n': opts.length, '--i': i, ...(color ? { '--kc': color(opts[i]?.[0]) } : {}) }}><i class="knob"></i>${opts.map(([v, l, o = {}], k) =>
    html`<button type="button" class=${k === i ? 'on' : ''} title=${o.title || null} disabled=${o.disabled || null} onClick=${() => set(v)}>${l}</button>`)}</div>`;
}
// one line you turn like the iOS time picker, sideways: drag or swipe and the one that stops in the middle is chosen; its
// neighbours get smaller, fainter and turned away. Desktop: ‹ › at the ends, the mouse wheel, the arrow keys.
export function Wheel({ opts, value, set, w = 124, cls = '' }) {
  const box = useRef(), idle = useRef(), cur = useRef(value), [shown, setShown] = useState(value);
  const idx = Math.max(0, opts.findIndex(([v]) => v === shown));
  const paint = () => { const el = box.current; if (!el) return; const mid = el.scrollLeft + el.clientWidth / 2;
    el.querySelectorAll('.wi').forEach((b, k) => { const d = Math.max(-3, Math.min(3, (k * w + w / 2 + el.clientWidth / 2 - w / 2 - mid) / w)); b.style.setProperty('--d', d.toFixed(3)); b.style.setProperty('--a', Math.abs(d).toFixed(3)); b.dataset.mid = Math.abs(d) < .5 ? '1' : ''; }); };
  const go = (k, smooth = true) => { const el = box.current; if (el) el.scrollTo({ left: k * w, behavior: smooth ? 'smooth' : 'auto' }); };
  useLayoutEffect(() => { go(Math.max(0, opts.findIndex(([v]) => v === value)), false); paint(); }, []);
  useEffect(() => { if (value !== cur.current) { cur.current = value; setShown(value); go(Math.max(0, opts.findIndex(([v]) => v === value))); } }, [value]);
  const scrolled = () => { paint(); clearTimeout(idle.current); idle.current = setTimeout(() => { const el = box.current; if (!el) return;
    const k = Math.max(0, Math.min(opts.length - 1, Math.round(el.scrollLeft / w))); const v = opts[k][0];
    if (v !== cur.current) { cur.current = v; setShown(v); set(v); } }, 110); };
  const step = d => go(Math.max(0, Math.min(opts.length - 1, idx + d)));
  const wheel = e => { const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX; if (Math.abs(d) < 4) return; e.preventDefault();
    const now = Date.now(); if (now - (wheel.t || 0) < 140) return; wheel.t = now; step(d > 0 ? 1 : -1); };
  return html`<div class=${'wheelw' + (cls ? ' ' + cls : '')} tabIndex="0" onKeyDown=${e => { if (e.key === 'ArrowRight') { e.preventDefault(); step(1); } if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); } }}>
    <button type="button" class="wa" aria-label="Previous" disabled=${idx === 0} onClick=${() => step(-1)}>‹</button>
    <div class="wheel" ref=${box} style=${{ '--w': w + 'px' }} onScroll=${scrolled} onWheel=${wheel}>
      <i class="wpad"></i>${opts.map(([v, l], k) => html`<button type="button" class="wi" title=${l} onClick=${() => go(k)}>${l}</button>`)}<i class="wpad"></i></div>
    <button type="button" class="wa" aria-label="Next" disabled=${idx === opts.length - 1} onClick=${() => step(1)}>›</button></div>`;
}
// a dial you turn up and down like the iOS picker: the row on the band is chosen, the others get smaller, fainter and
// turned away. Drag or swipe, the mouse wheel (one row a notch), the arrow keys, or tap a row. opts: [value, label, color]
const DR = 32;   // a row of the project dial; three are in view
export function Dial({ opts, value, set, rows = 3, h = DR, cls = '', onTap = null }) {
  const DR = h;   // a compact dial (rows 1) is as tall as a switch beside it
  const box = useRef(), idle = useRef(), cur = useRef(value);
  const at = v => Math.max(0, opts.findIndex(([x]) => x === v));
  const paint = () => { const el = box.current; if (!el) return; const mid = el.scrollTop / DR;
    el.querySelectorAll('.dli').forEach((b, k) => { const d = Math.max(-3, Math.min(3, k - mid)); b.style.setProperty('--d', d.toFixed(3)); b.style.setProperty('--a', Math.abs(d).toFixed(3)); b.dataset.mid = Math.abs(d) < .5 ? '1' : ''; }); };
  // turned by the program (the value changed elsewhere, e.g. the end following the start): that is not a choice
  const auto = useRef(0);
  const go = (k, smooth = true, mine = false) => { if (!mine) auto.current = Date.now() + 700; box.current?.scrollTo({ top: k * DR, behavior: smooth ? 'smooth' : 'auto' }); };
  useLayoutEffect(() => { go(at(value), false); paint(); }, []);
  useEffect(() => { if (value !== cur.current) { cur.current = value; go(at(value)); } }, [value]);
  // after a turn by the program, it settles exactly on its value (an interrupted slide can stop between two rows)
  const settle = () => { const el = box.current; if (el && Math.abs(el.scrollTop - at(cur.current) * DR) > 1) { auto.current = Date.now() + 400; el.scrollTo({ top: at(cur.current) * DR, behavior: 'smooth' }); } };
  const scrolled = () => { paint(); clearTimeout(idle.current); idle.current = setTimeout(() => { const el = box.current; if (!el) return; if (Date.now() < auto.current) { idle.current = setTimeout(settle, auto.current - Date.now() + 30); return; }
    const v = opts[Math.max(0, Math.min(opts.length - 1, Math.round(el.scrollTop / DR)))][0]; if (v !== cur.current) { cur.current = v; set(v); } }, 110); };
  const step = d => go(Math.max(0, Math.min(opts.length - 1, at(cur.current) + d)), true, true);
  const wheel = e => { if (Math.abs(e.deltaY) < 4) return; e.preventDefault(); const now = Date.now(); if (now - (wheel.t || 0) < 120) return; wheel.t = now; step(e.deltaY > 0 ? 1 : -1); };
  return html`<div class=${'dial' + (cls ? ' ' + cls : '')} style=${{ '--dr': h + 'px', '--rows': rows }} tabIndex="0" onKeyDown=${e => { if (e.key === 'ArrowDown') { e.preventDefault(); step(1); } if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); } }}>
    <i class="dlband"></i><div class="dlcol" ref=${box} onScroll=${scrolled} onWheel=${wheel}><i class="dlpad"></i>
      ${opts.map(([v, l, c], k) => html`<div class="dli" onClick=${() => onTap && opts[k][0] === cur.current ? onTap() : go(k, true, true)}>${c && html`<i class="dot" style=${{ background: c }}></i>`}<span>${l}</span></div>`)}<i class="dlpad"></i></div></div>`;
}
// how long: a dial you turn sideways like a watch's crown (5 min … 8 h), ticks above the values
const DURS = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 75, 90, 105, 120, 150, 180, 210, 240, 300, 360, 420, 480];
const durTxt = m => m < 60 ? m + 'm' : m % 60 ? `${Math.floor(m / 60)}h ${m % 60}` : m / 60 + 'h';
export function DurDial({ value, set }) {
  const L = DURS.includes(+value) ? DURS : [...DURS, +value].sort((a, b) => a - b);
  return html`<${Wheel} cls="watch" w=${58} opts=${L.map(m => [m, durTxt(m)])} value=${+value} set=${set}/>`;
}
// a day stacked beside its time: year above, the day on a dial in line with hour and minute, month below; a tap opens the date picker.
// Beside it the time on two small dials (hours, minutes in 5s); optT: no time is a choice too ("–")
const MONS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
// the day on a dial too: swipe up or down for a day earlier or later (the mouse wheel and arrow keys likewise); a tap on it
// opens the usual date picker for anything further away. The dial covers three months around the day it started from.
const isoD = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function DayChip({ d, set, min }) {
  const pick = useRef(), anchor = useRef(d);
  const base = d ? +new Date(d + 'T12:00') : Date.now(), a0 = anchor.current ? +new Date(anchor.current + 'T12:00') : base;
  if (!anchor.current || Math.abs(base - a0) > 80 * 864e5) anchor.current = d || isoD(base);
  const from = +new Date(anchor.current + 'T12:00') - 90 * 864e5, lo = min ? +new Date(min + 'T12:00') : -Infinity;
  const opts = [];
  for (let k = 0; k <= 180; k++) { const t = from + k * 864e5; if (t < lo - 3600e3) continue; const x = new Date(t), iso = isoD(t);
    opts.push([iso, String(x.getDate())]); }
  const open = () => { if (drag.current?.moved) return; const i = pick.current; if (!i) return; try { i.showPicker ? i.showPicker() : i.click(); } catch { i.focus(); i.click(); } };
  // the whole block can be dragged (year and month too, not only the day): a row's height (24 px) up or down is a day
  const drag = useRef(null), shift = (iso, n) => isoD(+new Date(iso + 'T12:00') + n * 864e5);
  const down = e => { if (!d || e.target.closest('.dial')) return; drag.current = { y: e.clientY, base: d, n: 0, moved: false }; e.currentTarget.setPointerCapture?.(e.pointerId); };
  const move = e => { const g = drag.current; if (!g) return; const n = Math.round((g.y - e.clientY) / 24); if (Math.abs(g.y - e.clientY) > 6) g.moved = true;
    if (n !== g.n) { g.n = n; const v = shift(g.base, n); if (!min || v >= min) set(v); } };
  const up = () => { const g = drag.current; setTimeout(() => { if (drag.current === g) drag.current = null; }, 0); };
  const wheel = e => { if (!d || e.target.closest('.dial') || Math.abs(e.deltaY) < 4) return; e.preventDefault(); const now = Date.now(); if (now - (wheel.t || 0) < 120) return; wheel.t = now;
    const v = shift(d, e.deltaY > 0 ? 1 : -1); if (!min || v >= min) set(v); };
  const sel = d ? new Date(d + 'T12:00') : null, mon = sel && MONS[sel.getMonth()].charAt(0) + MONS[sel.getMonth()].slice(1).toLowerCase();
  // stacked: year, the day (on its dial, in line with hour and minute), month
  return html`<div class="dchip" onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up} onWheel=${wheel}>${d ? html`<span class="dmy" onClick=${open}>${sel.getFullYear()}</span><${Dial} rows=${1} h=${24} cls="dday" opts=${opts} value=${d} set=${set} onTap=${open}/><span class="dmy" onClick=${open}>${mon}</span>` : html`<button type="button" class="dnone" onClick=${open}>–</button>`}
    <input type="date" ref=${pick} class="dpick" value=${d || ''} min=${min || null} tabIndex="-1" aria-label="Day" onInput=${e => e.target.value && set(e.target.value)}/></div>`;
}
export function TimeDials({ t, set, optT = false }) {
  const [h, m] = /^\d\d:\d\d$/.test(t || '') ? t.split(':').map(Number) : [null, 0];
  const H = [...(optT ? [['', '–']] : []), ...Array.from({ length: 24 }, (_, i) => [i, String(i).padStart(2, '0')])];
  const Ms = Array.from({ length: 12 }, (_, i) => i * 5), M = (Ms.includes(m) ? Ms : [...Ms, m].sort((a, b) => a - b)).map(x => [x, String(x).padStart(2, '0')]);
  const out = (hh, mm) => set(hh === '' || hh == null ? '' : `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`);
  return html`<div class="tdials"><${Dial} rows=${3} h=${24} cls="tdl" opts=${H} value=${h == null ? '' : h} set=${v => out(v, m)}/>
    ${h != null && html`<span class="tcol">:</span><${Dial} rows=${3} h=${24} cls="tdl" opts=${M} value=${m} set=${v => out(h, v)}/>`}</div>`;
}
// a time as on iOS: hours and minutes on two wheels you scroll, the chosen row on a band
const ROW = 40;
function WheelCol({ n, step = 1, value, set }) {
  const box = useRef(), idle = useRef(), vals = Array.from({ length: Math.ceil(n / step) }, (_, i) => i * step);
  const paint = () => { const el = box.current; if (!el) return; const mid = el.scrollTop / ROW;
    el.querySelectorAll('.twi').forEach((b, k) => { const d = Math.max(-3, Math.min(3, k - mid)); b.style.setProperty('--d', d.toFixed(3)); b.style.setProperty('--a', Math.abs(d).toFixed(3)); }); };
  useLayoutEffect(() => { const el = box.current; if (el) { el.scrollTop = Math.max(0, vals.indexOf(value - value % step)) * ROW; paint(); } }, []);
  const scrolled = () => { paint(); clearTimeout(idle.current); idle.current = setTimeout(() => { const el = box.current; if (!el) return; set(vals[Math.max(0, Math.min(vals.length - 1, Math.round(el.scrollTop / ROW)))]); }, 90); };
  return html`<div class="twcol" ref=${box} onScroll=${scrolled}><i class="twpad"></i>${vals.map((v, k) => html`<div class="twi" onClick=${() => box.current.scrollTo({ top: k * ROW, behavior: 'smooth' })}>${String(v).padStart(2, '0')}</div>`)}<i class="twpad"></i></div>`;
}
export function pickTime(value, title = 'Time') {
  const [h0, m0] = (/^\d\d:\d\d$/.test(value || '') ? value : '09:00').split(':').map(Number);
  return openModal(close => { const B = () => { const [h, setH] = useState(h0), [m, setM] = useState(m0);
    return html`<div class="modal sm twsheet"><div class="twhead"><button type="button" class="twx" aria-label="Cancel" onClick=${() => close(null)}>✕</button><b>${title}</b>
        <button type="button" class="twok" aria-label="Done" onClick=${() => close(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`)}>✓</button></div>
      <div class="twwrap"><i class="twband"></i><${WheelCol} n=${24} value=${h} set=${setH}/><${WheelCol} n=${60} value=${m} set=${setM}/></div></div>`; }; return html`<${B}/>`; });
}
// every time field: on a touch screen a tap opens the wheels (no keyboard); with a mouse, type it, or turn the mouse wheel
// over the field (5 minutes a notch). Either way the field changes as if typed, so every form takes it as it is.
if (typeof document !== 'undefined') {
  const coarse = () => matchMedia('(pointer:coarse)').matches;
  const put = (i, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); };
  let open = false;
  const tap = e => { const i = e.target.closest?.('input.t24'); if (!i || i.disabled || !coarse()) return; e.preventDefault(); i.blur();
    if (open || e.type !== 'click') return; open = true;
    const lab = i.closest('.cell')?.querySelector('span, .lbl')?.textContent?.trim();
    pickTime(i.value || i.placeholder, lab && lab.length < 20 ? lab : 'Time').then(v => { open = false; if (v) put(i, v); }); };
  ['pointerdown', 'mousedown', 'click'].forEach(t => document.addEventListener(t, tap, true));
  document.addEventListener('focusin', e => { if (e.target.matches?.('input.t24') && coarse()) e.target.blur(); }, true);
  document.addEventListener('wheel', e => { const i = e.target.closest?.('input.t24'); if (!i || coarse() || document.activeElement !== i || !/^\d\d:\d\d$/.test(i.value)) return; e.preventDefault();
    const [h, m] = i.value.split(':').map(Number), t = ((h * 60 + m + (e.deltaY < 0 ? 5 : -5)) % 1440 + 1440) % 1440; put(i, `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`); }, { passive: false, capture: true });
}
// quick add: one line → what it is. "Dentist tue 15:00 1h @Main St", "Tax return by fri 2h !!", "Call mum tomorrow 18-18:30",
// German too ("Zahnarzt morgen um 15 Uhr", "bis Fr"; not "do" / "so", they are ordinary words). A time makes it an appointment, otherwise a task. What is not read stays the title.
const WDN = [['sun', 'sunday', 'sonntag'], ['mon', 'monday', 'mo', 'montag'], ['tue', 'tues', 'tuesday', 'di', 'dienstag'], ['wed', 'wednesday', 'mi', 'mittwoch'],
  ['thu', 'thur', 'thurs', 'thursday', 'donnerstag'], ['fri', 'friday', 'fr', 'freitag'], ['sat', 'saturday', 'sa', 'samstag']];
export function parseQuick(text, base = Date.now()) {
  let s = ' ' + String(text || '') + ' ';
  const out = {}, take = (re, fn) => { const m = s.match(re); if (!m) return false; fn(m); s = s.replace(m[0], ' '); return true; };
  const day0 = new Date(base); day0.setHours(0, 0, 0, 0);
  const dayOf = w => { w = w.toLowerCase().replace(/\.$/, '');
    if (/^(today|heute)$/.test(w)) return +day0; if (/^(tomorrow|morgen)$/.test(w)) return +day0 + 864e5; if (/^(übermorgen|uebermorgen)$/.test(w)) return +day0 + 2 * 864e5;
    const i = WDN.findIndex(L => L.includes(w)); if (i >= 0) { const d = new Date(day0); d.setDate(d.getDate() + ((i - d.getDay() + 7) % 7)); return +d; }
    let m = w.match(/^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?$/); if (m) { const y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : day0.getFullYear(); let d = new Date(y, +m[2] - 1, +m[1]); if (!m[3] && d < day0) d = new Date(y + 1, +m[2] - 1, +m[1]); return +d; }
    m = w.match(/^(\d{4})-(\d{2})-(\d{2})$/); if (m) return +new Date(+m[1], +m[2] - 1, +m[3]);
    return null; };
  const DAYW = '(today|heute|tomorrow|morgen|übermorgen|uebermorgen|' + WDN.flat().join('|') + '|\\d{1,2}[./]\\d{1,2}(?:[./]\\d{2,4})?|\\d{4}-\\d{2}-\\d{2})\\.?';
  // due: "by fri", "until 12.12.", "bis Fr", "due tomorrow"
  take(new RegExp('\\s(?:by|until|due|bis|fällig)\\s+' + DAYW + '(?=\\s)', 'i'), m => { out.due = dayOf(m[1]); });
  take(new RegExp('\\s(?:on|am)?\\s*' + DAYW + '(?=\\s)', 'i'), m => { const d = dayOf(m[1]); if (d != null) out.day = d; });
  // priority: !!! / asap / urgent / dringend → ASAP, !! / high / wichtig → High, low / niedrig → Low
  take(/\s(!!!|asap|urgent|dringend)(?=\s)/i, () => { out.priority = 0; }) || take(/\s(!!|high|wichtig)(?=\s)/i, () => { out.priority = 1; }) || take(/\s(low|niedrig)(?=\s)/i, () => { out.priority = 3; });
  // a time range "15-16", "15:00-16:30"; a time "15:00", "3pm", "15 uhr", "at 15"
  const tOf = (h, mi, ap) => { h = +h; if (ap) { ap = ap.toLowerCase(); if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0; } return h < 24 && (+mi || 0) < 60 ? h * 60 + (+mi || 0) : null; };
  take(/\s(?:at\s+|um\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*[-–]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|uhr)?(?=\s)/i, m => { const a = tOf(m[1], m[2], m[3] || (m[6] !== 'uhr' && m[6])), b = tOf(m[4], m[5], m[6] !== 'uhr' && m[6]); if (a != null && b != null && b > a) { out.time = a; out.minutes = b - a; } })
    || take(/\s(?:at\s+|um\s+)?(\d{1,2}):(\d{2})\s*(am|pm|uhr)?(?=\s)/i, m => { out.time = tOf(m[1], m[2], m[3] !== 'uhr' && m[3]); })
    || take(/\s(?:at\s+|um\s+)?(\d{1,2})\s*(am|pm)(?=\s)/i, m => { out.time = tOf(m[1], 0, m[2]); })
    || take(/\s(?:at\s+|um\s+)?(\d{1,2})\s*uhr(?=\s)/i, m => { out.time = tOf(m[1], 0); })
    || take(/\s(?:at|um)\s+(\d{1,2})(?=\s)/i, m => { out.time = tOf(m[1], 0); });
  // how long: "1h", "1,5h", "1h30", "45 min", "for 2 hours"
  if (out.minutes == null) take(/\s(?:for\s+|für\s+)?(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|hours?|std|stunden?)\s*(?:(\d{1,2})\s*(?:m|min)?)?(?=\s)/i, m => { out.minutes = Math.round(parseFloat(m[1].replace(',', '.')) * 60) + (+m[2] || 0); })
    || take(/\s(?:for\s+|für\s+)?(\d{1,3})\s*(?:m|min|mins|minutes?|minuten?)(?=\s)/i, m => { out.minutes = +m[1]; });
  // place: "@Main St 4" (to the end) ; hours: "#work", "#personal"
  take(/\s#(\w+)(?=\s)/, m => { out.hours = m[1].toLowerCase(); });
  take(/\s@\s*([^@]+?)\s*$/, m => { out.place = m[1].trim(); });
  out.title = s.replace(/\s+/g, ' ').trim();
  out.kind = out.time != null ? 'appt' : 'task';
  if (out.time != null) { const d = out.day ?? (out.time * 60000 + +day0 > base ? +day0 : +day0 + 864e5); out.start = d + out.time * 60000; }
  return out;
}
// a duration typed freely, in minutes: "1:30", "1;30", "1.5", "1,5", "1h30", "1 h 30 min", "90", "90m", "2h", "2 Std" …
// a plain number up to 9 is hours, from 10 on minutes; null if it can't be read
export function parseDur(txt) {
  const s = String(txt || '').trim().toLowerCase().replace(/\s+/g, ' '); if (!s) return null;
  let m = s.match(/^(\d+)\s*[:;]\s*(\d{1,2})$/); if (m) return +m[1] * 60 + +m[2];
  m = s.match(/^(?:(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|hours?|std|stunden?)\.?)?\s*(?:(\d+)\s*(?:m|min|mins|minutes?|minuten?)?\.?)?$/);
  if (m && m[1] && (m[2] || /[a-z]/.test(s))) return Math.round(parseFloat(m[1].replace(',', '.')) * 60) + (+m[2] || 0);
  m = s.match(/^(\d+)\s*(?:m|min|mins|minutes?|minuten?)\.?$/); if (m) return +m[1];
  m = s.match(/^(\d+)[.,](\d+)$/); if (m) return Math.round(parseFloat(m[1] + '.' + m[2]) * 60);
  m = s.match(/^(\d+)$/); if (m) return +m[1] < 10 ? +m[1] * 60 : +m[1];
  return null;
}
export const dh = m => { m = Math.round(m); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) : ''}` : `${m} min`; };
export const clock = m => `${pad(Math.floor(m / 60))}:${pad(Math.floor(m % 60))}`;
export const n24 = v => { v = String(v || '').trim().replace(/[.h]/, ':'); let h, m;
  if (/^\d{1,2}$/.test(v)) { h = +v; m = 0; } else if (/^\d{3,4}$/.test(v)) { h = +v.slice(0, -2); m = +v.slice(-2); } else { const x = v.match(/^(\d{1,2}):(\d{1,2})$/); if (!x) return null; h = +x[1]; m = +x[2]; }
  return h <= 24 && m < 60 && !(h === 24 && m) ? `${pad(h)}:${pad(m)}` : null; };
export const PRI = ['ASAP', 'High', 'Medium', 'Low'];
// priority as a color: Low green → Medium yellow → High orange → ASAP red (0 … 3, in between as it rises towards its end date)
export const priColor = p => `hsl(${Math.round(Math.max(0, Math.min(3, +p)) / 3 * 125)} 70% 42%)`;
export const isAppt = m => !!(m?.win || m?.appt);
// the place without web addresses (a meeting link is shown as the Join button instead)
export const placeText = l => String(l || '').replace(/https?:\/\/\S+/g, '').replace(/^[\s,;·-]+|[\s,;·-]+$/g, '').trim();
export const initials = n => String(n || '?').split(/\s+/).map(x => x[0]).join('').slice(0, 2).toUpperCase();
export const userById = id => S.state.users.find(u => u.id === id);
export const projectById = id => S.state.projects.find(p => p.id === id);
export const Avatar = ({ id, size, u: given }) => { const u = given || userById(id); if (!u) return null; const sz = size ? { width: size + 'px', height: size + 'px', fontSize: Math.round(size * .42) + 'px' } : {};
  return u.avatar ? html`<img class="avatar" alt=${u.name} title=${u.name} src=${u.avatar} style=${sz}/>` : html`<span class="avatar" title=${u.name} style=${{ background: u.color, ...sz }}>${initials(u.name)}</span>`; };
// who a task is for: several people (a to-do for both), else its assignee
export const peopleOf = t => Array.isArray(t?.meta?.people) && t.meta.people.length ? t.meta.people.map(Number) : [t?.sched?.user || t?.assignee_id || t?.created_by].filter(Boolean);
export const People = ({ ids, size, onClick }) => html`<span class=${'avs' + (onClick ? ' pick' : '')} onClick=${onClick && (e => { e.stopPropagation(); onClick(e); })}>${ids.map(id => html`<${Avatar} key=${id} id=${id} size=${size}/>`)}</span>`;
// pictures to choose who a task is for: one or several (several = everyone of them has it on their list)
export const PeoplePick = ({ members, value, set, multi = true }) => html`<div class="ppick">${members.map(m => { const on = value.includes(m.id);
  return html`<button type="button" class=${on ? 'on' : ''} title=${m.name} onClick=${() => set(multi ? (on ? (value.length > 1 ? value.filter(x => x !== m.id) : value) : [...value, m.id]) : [m.id])}><${Avatar} id=${m.id} size=${30}/><span>${(m.name || '').split(' ')[0]}</span></button>`; })}</div>`;
export async function pickPeople(t) {
  const p = projectById(t.project_id), members = p?.members || [];
  if (members.length < 2) return;
  const ids = await openModal(close => { const B = () => { const [v, setV] = useState(peopleOf(t).filter(id => members.some(m => m.id === id)));
    return html`<div class="modal sm"><h3>${t.title}</h3><${PeoplePick} members=${members} value=${v} set=${setV} multi=${!t.auto}/>
      <div class="acts"><button onClick=${() => close(null)}>Cancel</button><button class="pri" onClick=${() => close(v)}>Done</button></div></div>`; }; return html`<${B}/>`; });
  if (!ids?.length) return;
  try { await patch('/api/tasks/' + t.id, { assignee_id: ids[0], meta: { ...(t.meta || {}), people: ids.length > 1 ? ids : undefined } }); await load(['tasks', 'plan']); } catch (e) { toast(e.message); }
}
// checklist items as small sub-tasks: a progress bar on the task, ticked off right there (open when the list is short);
// the last one ticked completes the task, or this round of a repeating one
export function Checklist({ t, open: open0 }) {
  const pts = t.points || [], [open, setOpen] = useState(open0 ?? pts.length <= 5), [L, setL] = useState(pts), [hit, setHit] = useState(-1);
  useEffect(() => setL(t.points || []), [t.points]);
  if (!pts.length) return null;
  const n = L.filter(x => x.done).length, id = t.taskId || t.id;
  const tick = async (i, e) => { e.stopPropagation(); e.preventDefault(); const next = L.map((x, j) => j === i ? { ...x, done: !x.done } : x); setL(next);
    if (next[i].done) { setHit(i); navigator.vibrate?.(12); }
    try {
      await patch('/api/tasks/' + id, { points: next });
      if (next[i].done && next.every(x => x.done) && t.status !== 'done') await post(`/api/tasks/${id}/done`, { period: t.period ?? t.sched?.period ?? 0 });
      load(['tasks', 'plan']);
    } catch (x) { toast(x.message); setL(L); } };
  return html`<div class=${'subs' + (n === L.length ? ' all' : '')} onClick=${e => e.stopPropagation()}>
    <button type="button" class=${'subsh' + (open ? ' open' : '')} onClick=${() => setOpen(!open)}><span class="pbar"><i style=${{ width: Math.round(100 * n / L.length) + '%' }}></i></span><span>${n}/${L.length}</span></button>
    ${open && html`<ul>${L.map((x, i) => html`<li key=${i + x.t} class=${(x.done ? 'ok' : '') + (hit === i && x.done ? ' pop' : '')} onClick=${e => tick(i, e)}><span class="ck"></span><span>${x.t}</span></li>`)}</ul>`}</div>`;
}
export const recurText = r => !r ? '' : `${r.every > 1 ? `every ${r.every} ` : 'every '}${{ day: r.every > 1 ? 'days' : 'day', week: r.every > 1 ? 'weeks' : 'week', month: r.every > 1 ? 'months' : 'month' }[r.freq]}${r.days?.length ? ' · ' + r.days.map(d => DN[d]).join('/') : ''}${r.window && r.window !== 'any' ? ' · ' + r.window : ''}`;

// ---------- toast + dialogs ----------
export function toast(msg, ms = 3500, undo) {
  if (!undo && document.querySelector('.toast.undo:not(.out)') && /^(Completed|Postponed|Skipped|Moved)$/.test(msg)) return;   // the Undo toast already says it
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const d = document.createElement('div'); d.className = 'toast' + (undo ? ' undo' : '');
  // with Undo a thin bar runs out in the time it stays
  if (undo) d.style.setProperty('--ms', ms + 'ms');
  const t = document.createElement('span'); t.textContent = msg; d.appendChild(t);
  // it leaves sliding down (taken away at once if a new one comes)
  const out = () => { if (!d.isConnected || d.classList.contains('out')) return; d.classList.add('out'); setTimeout(() => d.remove(), 260); };
  if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = () => { out(); undo(); }; d.appendChild(b); }
  document.body.appendChild(d); setTimeout(out, ms);
}
let modalHost = null;
export function openModal(render_) {   // render_(close) → vnode
  return new Promise(res => {
    const host = document.createElement('div'); document.body.appendChild(host);
    let done = false;
    // the answer goes back at once; the sheet then leaves (fades, or slides down on a phone) and is taken away after.
    // While it leaves it is no longer a .modalbg, so shortcuts and the next sheet do not wait for it.
    // Escape closes the sheet on top, also when nothing in it has the focus
    const esc = e => { if (e.key === 'Escape' && !e.defaultPrevented && [...document.querySelectorAll('.modalbg')].pop() === host.firstElementChild) close(null); };
    document.addEventListener('keydown', esc);
    const close = v => { if (done) return; done = true; obs.disconnect(); document.removeEventListener('keydown', esc); res(v);
      const bg = host.querySelector('.modalbg'), m = bg?.querySelector('.modal'), gone = () => { if (!host.isConnected) return; render(null, host); host.remove(); };
      if (!bg || matchMedia('(prefers-reduced-motion: reduce)').matches) return gone();
      bg.className = 'mbg-out' + (m && m.style.transform ? ' pulled' : ''); bg.setAttribute('inert', '');
      bg.addEventListener('animationend', e => { if (e.target === bg) gone(); }); setTimeout(gone, 320); };
    host.addEventListener('sc-close', () => close(null));
    // close button (x) in the top corner of every sheet
    const addX = () => { const m = host.querySelector('.modal'); if (!m || m.querySelector(':scope > .mclose')) return;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'mclose icon'; b.title = 'Close'; b.setAttribute('aria-label', 'Close');
      b.innerHTML = '<svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      b.onclick = () => close(null); m.appendChild(b); };
    const obs = new MutationObserver(addX); obs.observe(host, { childList: true, subtree: true });
    // pull the sheet down by its title to close it
    let pull = null;
    host.addEventListener('touchstart', e => { const m = host.querySelector('.modal'); if (!m || e.touches.length !== 1 || e.target.closest('select, textarea, button, .seg')) return;
      const r = m.getBoundingClientRect(); pull = e.touches[0].clientY - r.top < 64 && m.scrollTop <= 0 ? { y: e.touches[0].clientY, m, d: 0 } : null; if (pull) m.style.transition = 'none'; }, { passive: true });
    host.addEventListener('touchmove', e => { if (!pull) return; pull.d = Math.max(0, e.touches[0].clientY - pull.y); pull.m.style.transform = `translateY(${pull.d}px)`; }, { passive: true });
    host.addEventListener('touchend', () => { if (!pull) return; const p = pull; pull = null; p.m.style.transition = 'transform .2s ease-out';
      if (p.d > 90) { p.m.style.transform = 'translateY(100%)'; setTimeout(() => close(null), 160); } else p.m.style.transform = ''; });
    const Wrap = () => html`<div class="modalbg" onMouseDown=${e => { if (e.target === e.currentTarget) close(null); }} onKeyDown=${e => { if (e.key === 'Escape') close(null); }}>${render_(close)}</div>`;
    render(html`<${Wrap} />`, host); addX();
    // with a mouse the first field gets the cursor (type at once); on a phone or tablet nothing is focused by itself, so the
    // keyboard only comes when you tap a field (Android would open it at once and hide half the sheet). It opens at its top.
    const top = () => { const m = host.querySelector('.modal'); if (m) m.scrollTop = 0; };
    setTimeout(() => { if (matchMedia('(pointer:fine)').matches) host.querySelector('input:not([type=checkbox]),select,textarea')?.focus({ preventScroll: true }); top(); }, 30);
    setTimeout(top, 320);
  });
}
// small dialog with minutes quick-picks
export function askMinutes(title, vals, def, textHint) {
  return openModal(close => {
    const Body = () => {
      const [m, setM] = useState(def), [t, setT] = useState('');
      const ok = () => close({ m: +m, t: t.trim() });
      return html`<div class="modal sm" onKeyDown=${e => e.key === 'Enter' && ok()}><h3>${title}</h3>
        <${SwitchN} opts=${vals.map(v => [v, v + ' min'])} value=${+m} set=${setM}/>
        ${textHint && html`<input type="text" style="width:100%;margin-top:10px" placeholder=${textHint} value=${t} onInput=${e => setT(e.target.value)}/>`}
        <div class="acts"><button onClick=${() => close(null)}>Cancel</button><button class="pri" onClick=${ok}>OK</button></div></div>`;
    };
    return html`<${Body}/>`;
  });
}
export function confirmDialog(text, okLabel = 'OK', danger = false) {
  return openModal(close => html`<div class="modal sm"><p style="margin:0 0 6px">${text}</p><div class="acts"><button onClick=${() => close(false)}>Cancel</button><button class=${danger ? 'danger' : 'pri'} onClick=${() => close(true)}>${okLabel}</button></div></div>`);
}
export const go = hash => { location.hash = hash; };

// copy to clipboard (field fallback for older browsers / plain http)
export async function copyText(text, el) {
  try { await navigator.clipboard.writeText(text); toast('Copied'); }
  catch { if (el) { el.focus(); el.select(); try { document.execCommand('copy'); toast('Copied'); } catch { toast('Select and copy'); } } }
}
// a value to copy, as one row of a box: label · value (monospace, cut off) · copy button
const COPY = html`<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 9.5A1.5 1.5 0 0 1 10.5 8h8A1.5 1.5 0 0 1 20 9.5v9a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 9 18.5v-9Z M15 8V5.5A1.5 1.5 0 0 0 13.5 4h-8A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H9"/></svg>`;
export function CopyRow({ label, value }) {
  const ref = useRef();
  return html`<div class="cell copyrow"><span>${label}</span><input ref=${ref} class="cv" readonly value=${value} onFocus=${e => e.target.select()}/>
    <button class="icon" title="Copy" aria-label=${'Copy ' + label} onClick=${() => copyText(value, ref.current)}>${COPY}</button></div>`;
}
// invite a new person (optionally straight into a project): one-time link or code, 14 days. Renders rows for a .box
export function InviteBox({ project }) {
  const [inv, setInv] = useState(null), [busy, setBusy] = useState(false);
  const make = async () => { setBusy(true); try { setInv(await post('/api/invites', { project_id: project?.id || null })); } catch (e) { toast(e.message); } finally { setBusy(false); } };
  if (!inv) return html`<div class="cell"><span>Invite Link</span><button class="ghost" disabled=${busy} onClick=${make}>Create</button></div>`;
  return html`<${CopyRow} label="Link" value=${inv.url}/><${CopyRow} label="Code" value=${inv.code}/>
    <div class="cell"><span class="hint">Once · 14 days</span>
      ${navigator.share && html`<button class="ghost" onClick=${() => navigator.share({ title: 'Smart Calendar', text: `Join me${project ? ' in “' + project.name + '”' : ''} on Smart Calendar`, url: inv.url }).catch(() => {})}>Share</button>`}
      <button class="ghost" disabled=${busy} onClick=${make}>New</button></div>`;
}
