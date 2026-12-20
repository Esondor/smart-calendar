import { html, useState, useEffect, useLayoutEffect, useRef, S, api, post, patch, load, toast, openModal, confirmDialog, startOfDay, addDays, hm, DN, SH, dh, isoDate, fromIso, n24, priColor, isAppt, parseQuick, SwitchN, eventBack, deleteEvent } from './lib.js';
import { openTask } from './taskedit.js';
import { I } from './icons.js';
import { blockTime } from './now.js';
import { bookingSheet } from './bookings.js';
import { openEventSheet, EventFields, googleCals, atTime, AlsoDots, newAppointment } from './eventsheet.js';

const H0 = 0, H1 = 24;   // the whole day, 00:00 to 24:00
const WIN = 63, SHIFT = 28;            // day strip: 9 weeks rendered, moved by 4 weeks near an edge
const MWIN = 30, MSHIFT = 8;           // month: 30 weeks rendered, moved by 8 weeks
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// ISO 8601 calendar week
export const isoWeek = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7); const w1 = new Date(d.getFullYear(), 0, 4); return 1 + Math.round(((d - w1) / 864e5 - 3 + (w1.getDay() + 6) % 7) / 7); };
const firstOfMonth = (ms, n = 0) => { const d = new Date(ms); return +new Date(d.getFullYear(), d.getMonth() + n, 1); };
const monday = d => addDays(startOfDay(d), -((new Date(d).getDay() + 6) % 7));
const dayIdx = (from, d) => Math.round((startOfDay(d) - from) / 864e5);
// a task split into several blocks: its open checklist points are shared out over the blocks in order
const partPoints = (points, part = 1, parts = 1) => { const open = (points || []).filter(p => !p.done); if (parts <= 1) return open; const n = Math.ceil(open.length / parts); return open.slice((part - 1) * n, part * n); };
function lanes(items) {   // side-by-side layout for overlapping items
  items.sort((a, b) => a.s - b.s || b.e - a.e);
  let cluster = [], end = 0;
  const flush = () => { const cols = []; cluster.forEach(it => { let c = cols.findIndex(e => e <= it.s); if (c < 0) { c = cols.length; cols.push(0); } cols[c] = it.e; it.lane = c; }); cluster.forEach(it => it.lanes = cols.length); cluster = []; };
  items.forEach(it => { if (it.s >= end && cluster.length) flush(); cluster.push(it); end = Math.max(end, it.e); });
  flush(); return items;
}
// New: the same choices from the + button and from an empty spot in the calendar (there: at the time clicked)
// New: the same choices from the + button and from an empty spot in the calendar (there: at the time clicked or the range
// dragged). On top a line for a quick add: what it reads is shown as you type, Enter opens the form filled in.
export async function newMenu({ at = null, end = null, project_id } = {}) {
  const v = await openModal(close => { const B = () => {
    const [q, setQ] = useState(''), r = q.trim() ? parseQuick(q) : null;
    const go = () => r && r.title && close({ quick: r });
    const pv = r && r.title && [r.kind === 'appt' ? 'Appointment' : 'Task', r.start ? `${DN[new Date(r.start).getDay()]} ${SH(r.start)}, ${hm(r.start)}${r.minutes ? '–' + hm(r.start + r.minutes * 60000) : ''}` : r.day ? `${DN[new Date(r.day).getDay()]} ${SH(r.day)}` : '',
      !r.start && r.minutes ? dh(r.minutes) : '', r.due ? `due ${DN[new Date(r.due).getDay()]} ${SH(r.due)}` : '', r.priority != null ? ['ASAP', 'High', 'Medium', 'Low'][r.priority] : '', r.place ? '@' + r.place : ''].filter(Boolean).join(' · ');
    return html`<div class="modal sm"><h3>${at ? `${DN[new Date(at).getDay()]} ${SH(at)}, ${hm(at)}${end ? '–' + hm(end) : ''}` : 'New'}</h3>
      <input type="text" class="quick" placeholder="Dentist tue 15:00 1h @Main St" value=${q} onInput=${e => setQ(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter') { e.preventDefault(); go(); } }}
        ref=${el => el && !el.dataset.f && matchMedia('(pointer:fine)').matches && (el.dataset.f = 1, setTimeout(() => el.focus(), 50))}/>
      ${pv && html`<button class="qprev" onClick=${go}>${pv}${I('right', 14)}</button>`}
      <div class="menu">
      <button onClick=${() => close('task')}>${I('list')}Task</button>
      <button onClick=${() => close('appt')}>${I('calendar')}Appointment</button>
      <button onClick=${() => close('break')}>${I('cup')}Break / Block Time</button></div>
      <div class="acts"><button onClick=${() => close(null)}>Cancel</button></div></div>`; }; return html`<${B}/>`; });
  if (v?.quick) {
    const r = v.quick;
    // from the calendar: a click gives the day (and time) when the line has none
    if (at && r.kind === 'appt' && r.day == null) { const d = new Date(at); d.setHours(0, 0, 0, 0); r.start = +d + r.time * 60000; }
    if (r.kind === 'appt') return newAppointment(r.start, r.start + (r.minutes || (end && at ? (end - at) / 60000 : 60)) * 60000, { title: r.title, place: r.place, notes: '' });
    await openTask('new', { ...(project_id ? { project_id } : {}), title: r.title, ...(r.minutes ? { duration: r.minutes } : {}), ...(r.due ? { deadline: isoDate(r.due) } : {}),
      ...(r.priority != null ? { priority: r.priority } : {}), ...(r.place ? { location: r.place } : {}), ...(r.hours ? { schedule: r.hours } : {}), ...(r.day ? { at: r.day + 8 * 3600e3, when: 'auto' } : at ? { at, fixed: true } : {}),
      ...(at && end && !r.day && !r.minutes ? { duration: Math.round((end - at) / 60000) } : {}) });
    return;
  }
  if (v === 'task') openTask('new', { ...(project_id ? { project_id } : {}), ...(at ? { at, fixed: true } : {}), ...(end ? { duration: Math.round((end - at) / 60000) } : {}) });
  if (v === 'appt') newAppointment(at, end);
  if (v === 'break') blockTime(at, end);
}
// with reduced motion nothing lifts, springs, glides or tilts
const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
const store = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const stored = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };

// what the colors mean: priority (tasks, the edge of an appointment) and the calendars that are in view
function Legend({ plan }) {
  if (!plan) return null;
  const cals = new Map();
  for (const e of plan.events || []) if (e.color && !cals.has(e.cal)) cals.set(e.cal, e.color);
  const byId = new Map((S.state.accounts || []).flatMap(a => a.calendars || []).map(c => [+c.id, c]));
  for (const u of Object.values(plan.units || {})) {
    const c = byId.get(+u.meta?.calendarId); if (c?.color && !cals.has(c.name)) cals.set(c.name, c.color);
    if (u.ordered && u.p_color && !cals.has(u.p_name)) cals.set(u.p_name, u.p_color);   // an ordered project shows in its own color
  }
  return html`<div class="legend"><span class="lg"><span>Low</span><i class="pgrad"></i><span>ASAP</span></span>
    ${[...cals].sort((a, b) => a[0].localeCompare(b[0])).map(([n, c]) => html`<span class="lg" key=${n}><i style=${{ background: c }}></i>${n}</span>`)}</div>`;
}
export default function CalendarView() {
  const st = S.state;
  const mobile = matchMedia('(max-width:860px)').matches, GUT = mobile ? 44 : 52;
  const [mode, setMode] = useState(() => stored('cal-mode', mobile ? 'day' : 'week'));
  const month = mode === 'month', n = mode === 'day' ? 1 : mobile ? 3 : 7;
  const who = st.me.id;   // only your own calendar
  const [collapse, setCollapse] = useState(() => stored('cal-collapse', '1') === '1');
  const target0 = d => month ? monday(firstOfMonth(d)) : mode === 'week' && !mobile ? monday(d) : startOfDay(d);
  const [focus, setFocus] = useState(() => month ? firstOfMonth(Date.now()) : target0(Date.now()));   // first visible day / the visible month
  const lastDay = useRef(null);
  useEffect(() => { if (!month) lastDay.current = focus; }, [focus, month]);
  const [from, setFrom] = useState(() => month ? addDays(monday(firstOfMonth(Date.now())), -70) : addDays(target0(Date.now()), -21));
  const sc = useRef(), pending = useRef({ day: target0(Date.now()) }), [size, setSize] = useState({ w: 0, h: 0 });
  // pinch to zoom (phone): the hour height, kept between visits
  const [zoom, setZoom] = useState(() => Math.min(2.2, Math.max(0.45, +stored('cal-zoom', '1') || 1)));
  const hh = Math.round((n === 1 ? 96 : 46) * (mobile ? zoom : 1));
  const cw = size.w ? (size.w - GUT) / n : 0, rowH = size.h ? (size.h - 28) / 5 : 0;
  const span = month ? MWIN * 7 : WIN, to = addDays(from, span);
  const [plan, setPlan] = useState(null);
  useEffect(() => { api(`/api/plan?from=${from}&to=${to}`).then(pl => { for (const p of pend.current) if (p.done) pend.current.delete(p); setPlan(pl); }).catch(e => toast(e.message)); }, [from, mode, st.plan]);
  useEffect(() => { const el = sc.current; if (!el) return; const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight })); ro.observe(el); return () => ro.disconnect(); }, [mode]);

  // scroll position: slide to a day; keep the view still when the rendered window moves
  const unit = month ? rowH : cw;
  // the rendered window only moves while nothing is animating or under a finger (moving it mid-slide sent the slide on
  // to the old place, past the next edge, and on and on)
  const anim = useRef(null), touch = useRef(null), busy = () => !!anim.current || touch.current?.axis === 'x';
  // phone: the days are moved sideways by the app (a transform of the strip, the hours column held in place), not
  // through the scroller's sideways position: iOS resets that one while you scroll up or down, which jumped weeks back
  // and, put back every frame, flickered. The scroller itself only scrolls up and down.
  const want = useRef(null), guard = mobile && !month && matchMedia('(pointer:coarse)').matches, track = useRef();
  const applyX = () => { const t = track.current; if (!guard || !t) return; const x = want.current || 0;
    t.style.transform = `translate3d(${-x}px,0,0)`; t.querySelectorAll(':scope > .crow > .corner, :scope > .ctop > .crow > .corner').forEach(c => { c.style.transform = `translate3d(${x}px,0,0)`; }); };
  const setLeft = (el, v) => { if (guard) { want.current = Math.max(0, v); applyX(); onScroll(); } else el.scrollLeft = v; };   // no scroll event here: tell the title
  const getLeft = el => guard ? want.current || 0 : el.scrollLeft;
  useLayoutEffect(applyX);
  const prevCw = useRef(0);   // turned the phone: the same day at the new width
  useLayoutEffect(() => { const el = sc.current; if (guard && el && want.current != null && prevCw.current && cw && prevCw.current !== cw) setLeft(el, Math.round(want.current / prevCw.current) * cw); prevCw.current = cw; }, [cw]);
  const slide = (to, v) => {   // our own ease-out slide (phone): starts at the finger's speed v (px/ms), stops where a finger catches it
    const el = sc.current; if (!el) return;
    const from0 = getLeft(el), d = to - from0; if (Math.abs(d) < 1) { setLeft(el, to); return; }
    const ms = v ? Math.min(450, Math.max(200, 3 * Math.abs(d) / Math.max(Math.abs(v), 0.3))) : Math.min(380, Math.max(200, Math.abs(d) / (cw || 1) * 140));
    const t0 = performance.now(), me = {}; anim.current = me;
    const step = t => { if (anim.current !== me) return;
      const k = Math.min(1, (t - t0) / ms); setLeft(el, from0 + d * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step); else { anim.current = null; onScroll(); } };
    requestAnimationFrame(step);
  };
  const go = (day, smooth) => {
    const t = month ? monday(day) : day, i = month ? dayIdx(from, t) / 7 : dayIdx(from, t);
    const max = month ? MWIN - 5 : WIN - n;
    if (i < 5 || i > max - 5) { anim.current = null; pending.current = { day: t, now: false }; setFrom(month ? addDays(t, -70) : addDays(t, -21)); return; }   // too near an edge: re-centre first
    if (guard) return smooth ? slide(i * unit) : setLeft(sc.current, i * unit);
    if (smooth && !month && mobile) return slide(i * unit);
    sc.current?.scrollTo({ [month ? 'top' : 'left']: i * unit, behavior: smooth ? 'smooth' : 'auto' });
  };
  useLayoutEffect(() => {
    const el = sc.current, p = pending.current; if (!el || !unit || !p) return;
    pending.current = null;
    if (p.keep != null) { if (guard) setLeft(el, p.keep); else el.scrollTo({ [month ? 'top' : 'left']: p.keep, behavior: 'auto' }); return; }
    const i = month ? dayIdx(from, monday(p.day)) / 7 : dayIdx(from, p.day);
    if (guard) setLeft(el, i * unit); else el.scrollTo({ [month ? 'top' : 'left']: i * unit, behavior: 'auto' });
    if (!month && p.now !== false) el.scrollTop = Math.max(0, (new Date().getHours() - H0 - 1.5) * hh);
  });
  // phone, like a calendar app: the days follow the finger sideways and settle on the day that shows the most when
  // let go; a quick flick turns one day; up and down scrolls the hours; two fingers zoom.
  // The direction is fixed by the first few points of movement, so a scroll never turns into a page turn halfway.
  useEffect(() => {
    const el = sc.current; if (!el || month || !mobile) return;
    const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const settle = () => { if (cw) slide(Math.round(getLeft(el) / cw) * cw); };
    const start = e => {
      if (e.touches.length === 2) { anim.current = null; const r = el.getBoundingClientRect(), my = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
        touch.current = { pinch: true, d0: dist(e.touches), z0: zoom, hours: (el.scrollTop + my) / hh, my }; return; }
      if (e.touches.length !== 1) return;
      const caught = !!anim.current; anim.current = null;   // a finger stops a slide where it is
      touch.current = e.target.closest('.ev.sel, .ev.drag') ? null   // a selected block is being moved, not the days
        : { x: e.touches[0].clientX, y: e.touches[0].clientY, sl: getLeft(el), st: el.scrollTop, axis: null, caught, t0: e.timeStamp, pts: [[e.touches[0].clientX, e.timeStamp]] };
    };
    const move = e => {
      const g = touch.current; if (!g) return;
      if (g.pinch) {
        if (e.touches.length !== 2) return;
        e.preventDefault();
        const z = Math.min(2.2, Math.max(0.45, g.z0 * dist(e.touches) / g.d0)); g.z = z; setZoom(z);
        const nh = Math.round((n === 1 ? 96 : 46) * z); el.scrollTop = Math.max(0, g.hours * nh - g.my);   // keep the hour under the fingers
        return;
      }
      const p = e.touches[0], dx = p.clientX - g.x, dy = p.clientY - g.y;
      // one direction per gesture: decided after the first few points; once the browser scrolls up or down by itself
      // (the move can't be held back any more), it stays up/down. Sideways, the hours stay exactly where they were.
      if (!g.axis) {
        if (Math.hypot(dx, dy) < 7) return;
        g.axis = Math.abs(dx) > Math.abs(dy) * 1.2 && e.cancelable ? 'x' : 'y';
      }
      if (g.axis !== 'x') return;
      if (e.cancelable) e.preventDefault();
      if (el.scrollTop !== g.st) el.scrollTop = g.st;
      setLeft(el, g.sl - dx);
      g.pts.push([p.clientX, e.timeStamp]); if (g.pts.length > 6) g.pts.shift();
    };
    const end = e => {
      const g = touch.current; if (!g) return;
      if (g.pinch) { if (e.touches.length === 0) { touch.current = null; if (g.z) store('cal-zoom', String(g.z)); } return; }
      if (e.touches.length) return;
      touch.current = null;
      if (g.axis !== 'x' || !cw) { if (g.caught || g.axis !== 'y') settle(); return; }   // never left between two days
      const q = g.pts, [x1, t1] = q[q.length - 1], [x0, t0] = q[0], v = t1 > t0 ? (x1 - x0) / (t1 - t0) : 0;   // px per ms, + = finger to the right
      // a quick swipe: in day view exactly one day, with several days on screen as far as its speed carries, one to
      // n days (one page at most); a slower drag, where the days follow the finger, ends on the day that shows the most
      const i0 = Math.round(g.sl / cw), pos = getLeft(el), quick = t1 - g.t0 < 300 && Math.abs(v) > 0.2 && Math.abs(pos - g.sl) > 10;
      let i = Math.round(pos / cw);
      if (quick) { const dir = pos > g.sl ? 1 : -1, far = Math.round(Math.abs(pos - v * 180 - g.sl) / cw);
        i = i0 + dir * Math.max(1, Math.min(n, far)); }
      i = Math.max(0, Math.min(span - n, i));
      slide(i * cw, v);
    };
    el.addEventListener('touchstart', start, { passive: true }); el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end, { passive: true }); el.addEventListener('touchcancel', end, { passive: true });
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end); };
  }, [month, mobile, zoom, hh, focus, cw, from]);
  // desktop (trackpad, a mouse's side wheel, Shift + wheel): sideways scrolling goes straight through and further than
  // the browser's own, without snapping on every step; once it stops, it settles on the nearest day
  useEffect(() => {
    const el = sc.current; if (!el || month || guard) return;
    let rest = null;
    const wheel = e => {
      const dx = e.deltaX || (e.shiftKey ? e.deltaY : 0);
      if (!dx || Math.abs(dx) < Math.abs(e.deltaY) && !e.shiftKey) return;
      e.preventDefault();
      const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? el.clientWidth : 1;   // lines, pages or pixels
      el.style.scrollSnapType = 'none';
      el.scrollLeft += dx * k * 2.5;
      clearTimeout(rest); rest = setTimeout(() => { el.style.scrollSnapType = ''; }, 160);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => { el.removeEventListener('wheel', wheel); clearTimeout(rest); };
  }, [month, guard, mode]);
  const ticking = useRef(false);
  // more days/weeks are rendered only once scrolling has come to rest: on a phone the momentum (and the snapping in
  // month view) carries on after the finger lifts, and moving the window under it sent it scrolling on without end
  const live = useRef({}), idle = useRef(null);
  live.current = { from, unit, month, n, getLeft };
  useEffect(() => () => clearTimeout(idle.current), []);
  function onScroll() {
    if (ticking.current || !unit) return; ticking.current = true;
    requestAnimationFrame(() => {
      ticking.current = false; const el = sc.current; if (!el) return;
      const pos = month ? el.scrollTop : getLeft(el), i = Math.round(pos / unit);
      if (month) { const mid = firstOfMonth(addDays(from, (i + 2) * 7 + 3)); if (mid !== focus) setFocus(mid); }
      else if (!busy()) { const f = addDays(from, i); if (f !== focus) setFocus(f); }   // the title follows once the days stand still: no redraw mid-slide
      clearTimeout(idle.current); idle.current = setTimeout(edge, 200);
    });
  }
  function edge() {
    const el = sc.current, L = live.current; if (!el || !L.unit) return;
    if (busy() || touch.current || pending.current) { idle.current = setTimeout(edge, 200); return; }
    const pos = L.month ? el.scrollTop : L.getLeft(el), i = Math.round(pos / L.unit);
    const max = L.month ? MWIN - 5 : WIN - L.n, sh = L.month ? MSHIFT : SHIFT, stepDays = L.month ? sh * 7 : sh;
    if (i < 4) { pending.current = { keep: pos + sh * L.unit }; setFrom(addDays(L.from, -stepDays)); }
    else if (i > max - 4) { pending.current = { keep: pos - sh * L.unit }; setFrom(addDays(L.from, stepDays)); }
  }
  // the day to keep when switching: from month, the day last shown in day/week if it is in this month, else today if it is,
  // else the 1st; into month, today's month if today is on screen
  const switchMode = m => { if (m === mode) return; store('cal-mode', m); setSel(null);
    const now = startOfDay(Date.now()), sameM = d => new Date(d).getMonth() === new Date(focus).getMonth() && new Date(d).getFullYear() === new Date(focus).getFullYear();
    const day = month ? (sameM(lastDay.current) ? lastDay.current : sameM(now) ? now : focus) : now >= focus && now <= addDays(focus, n - 1) ? now : focus;
    const f = m === 'month' ? monday(firstOfMonth(day)) : m === 'week' && !mobile ? monday(day) : startOfDay(day);
    pending.current = { day: f }; setFocus(m === 'month' ? firstOfMonth(day) : f); setFrom(addDays(f, m === 'month' ? -70 : -21)); setSize({ w: 0, h: 0 }); setMode(m); };
  const openDay = d => { store('cal-mode', 'day'); pending.current = { day: d }; setFocus(d); setFrom(addDays(d, -21)); setSize({ w: 0, h: 0 }); setMode('day'); };
  const today = () => go(month ? monday(firstOfMonth(Date.now())) : target0(Date.now()), true);
  const step = k => go(month ? monday(firstOfMonth(focus, k)) : addDays(focus, k * n), true);

  const top = ms => ((ms - startOfDay(ms)) / 3600e3 - H0) * hh;
  const toggleCollapse = () => { store('cal-collapse', collapse ? '0' : '1'); setCollapse(!collapse); };

  const dayItems = d0 => {
    const d1 = addDays(d0, 1), out = [], allDay = [], mini = [];
    if (!plan) return { out, allDay, mini };
    plan.events.filter(e => e.end + e.after * 60000 > d0 && e.start - e.before * 60000 < d1).forEach(e => {
      // all day: with non-blocking events minimised, one that is not for you (the calendar's filter) or hidden is left out
      if (e.all_day || e.end - e.start >= 864e5) { if (collapse && (e.hidden || !e.mine)) return; if (e.end > d0 && e.start < d1) allDay.push({ t: e.title, cal: e.cal, free: !e.blocks, color: e.color, ev: e }); return; }
      const x = { kind: 'event', ev: e, s: Math.max(e.start - e.before * 60000, d0), e: Math.min(e.end + e.after * 60000, d1), s0: Math.max(e.start, d0), e0: Math.min(e.end, d1), t: e.title, cal: e.cal, free: !e.blocks, color: e.color };
      (collapse && (!e.blocks || e.hidden) ? mini : out).push(x);
    });
    plan.busy.filter(b => b.e > d0 && b.s < d1).forEach(b => out.push({ kind: b.kind === 'fixed' || b.kind === 'break' ? 'fixed' : 'appt', s: Math.max(b.s, d0), e: Math.min(b.e, d1), t: b.t, id: b.id, busy: b }));   // breaks look like Lunch
    plan.blocks.map(b => { const p = pendFor(b); return p ? { ...b, s: p.s, e: p.e, srv: b.s, pinned: true } : b; })
      .filter(b => b.e > d0 && b.s < d1).forEach(b => { const u = plan.units[b.key]; if (u) out.push({ kind: 'block', s: b.s, e: b.e, b, u }); });
    // done and tracked: kept as it happened (timer sessions; a task ticked off without one, as the quarter hour before)
    const log = plan.log || [];
    log.filter(l => l.end > d0 && l.start < d1).forEach(l => out.push({ kind: 'past', s: Math.max(l.start, d0), e: Math.min(l.end, d1), s1: l.start, e1: l.end, t: l.title || 'Session', c: l.color, p: l.p_name, done: !!l.done, task: l.task_id, research: l.kind === 'research', id: l.id }));
    (plan.done || []).filter(x => x.at >= d0 && x.at < d1 && !log.some(l => l.task_id === x.id && l.start <= x.at + 300000 && l.end >= x.at - 300000))
      .forEach(x => out.push({ kind: 'past', s: Math.max(d0, x.at - 900000), e: x.at, s1: x.at, e1: x.at, t: x.title, c: x.color, done: true, task: x.id, tick: true }));
    return { out: lanes(out.filter(x => !x.nolane)).concat(out.filter(x => x.nolane)), allDay, mini };
  };

  // first tap selects a block (then it can be dragged / resized at either end), a second tap opens it; scrolling never moves anything.
  // Where you drop it is where it stays: shown there at once, kept there through plan reloads, and saved shortly after the
  // last drop (several drags in a row are one change), then the plan around it follows.
  const drag = useRef(null), [sel, setSel] = useState(null), [, redraw] = useState(0);
  const pend = useRef(new Set());   // { key, starts: server starts it had, srv: its start on the server, s, e, ver, t, busy }
  // what is on screen by its key (filled while drawing), so the selected item can be removed with ⌫ / Delete;
  // every change made here can be taken back with ⌘Z / Ctrl+Z, the last one first
  const onScreen = useRef(new Map()); onScreen.current = new Map();
  const reg = it => { onScreen.current.set(selKey(it), it); return selKey(it); };
  const undos = useRef([]);
  const remember = fn => { undos.current.push(fn); if (undos.current.length > 40) undos.current.shift(); };
  const pendFor = b => { for (const p of pend.current) if (p.key === b.key && p.starts.has(b.s)) return p; return null; };
  const selKey = it => it.b.key + ':' + it.b.s;
  // drawn with CSS variables and a data attribute only: what the page renders (top, height, text) is never touched, so
  // nothing is left behind or put back wrong when the plan redraws during or after a drag
  // Moving: the block is lifted and follows the pointer freely (tilting a little with its sideways speed); the drag layer
  // shows where it was (a dashed outline), where it will land (the snapped slot with its time) and the day it lands on.
  // Resizing stays snapped to the quarter hour. The time in the block is always the snapped one.
  const lay = useRef(), hovT = useRef();
  const put = (n, x, y, w, h) => { n.style.transform = `translate(${x}px,${y}px)`; n.style.width = w + 'px'; if (h != null) n.style.height = h + 'px'; };
  const unguide = () => { const L = lay.current; if (L) [...L.children].slice(0, 3).forEach(n => delete n.dataset.on); };
  const guides = (g, el, s, e) => {
    const L = lay.current, col = el.parentElement; if (!L || !col?.classList.contains('daycol')) return;
    const [dcol, home, snap] = L.children, x0 = col.offsetLeft + el.offsetLeft, y0 = el.offsetTop, w = el.offsetWidth, h = el.offsetHeight;
    put(dcol, col.offsetLeft + g.dd * g.cw, 0, col.offsetWidth);
    put(snap, x0 + g.dd * g.cw, y0 + g.dm / 60 * hh, w, h); snap.dataset.t = `${hm(s)}–${hm(e)}`;
    if (!home.dataset.on) { put(home, x0, y0, w, h); home.offsetWidth; [dcol, home, snap].forEach(n => n.dataset.on = 1); }   // in place first, then shown: no glide in from elsewhere
  };
  const paint = (g, el) => {
    if (!el) return;
    const k = g.mode === 'move' ? g.dm * 60000 + g.dd * 864e5 : g.dm * 60000;
    const s = g.mode === 'end' ? g.it.s : g.it.s + k, e = g.mode === 'start' ? g.it.e : g.it.e + k;
    const px = m => (m / 60 * hh) + 'px', free = g.mode === 'move' && g.px != null && !still();
    el.style.setProperty('--dx', g.mode === 'move' ? (free ? g.px : g.dd * g.cw) + 'px' : '0px');
    el.style.setProperty('--dy', g.mode === 'end' ? '0px' : free ? g.py + 'px' : px(g.dm));
    if (g.mode === 'move') { el.style.removeProperty('--dh'); el.style.setProperty('--rot', (free ? g.rot || 0 : 0) + 'deg'); el.classList.add('lift'); }
    else el.style.setProperty('--dh', (g.h0 + (g.mode === 'end' ? 1 : -1) * g.dm / 60 * hh) + 'px');
    el.classList.add('drag');
    const em = el.querySelector('.em'); if (em) em.dataset.t = `${hm(s)}–${hm(e)}`;
    if (g.mode === 'move') guides(g, el, s, e);
  };
  const unpaint = el => { unguide(); if (!el) return; ['--dx', '--dy', '--dh', '--rot'].forEach(v => el.style.removeProperty(v)); el.classList.remove('drag', 'lift', 'land'); const em = el.querySelector('.em'); if (em) delete em.dataset.t; };
  // let go: the lifted block springs from the pointer into its slot (or back home), then it is saved
  const land = (g, el, home) => new Promise(r => {
    unguide();
    if (!el || g.mode !== 'move' || !g.moved || still()) return r();
    el.classList.remove('lift'); el.classList.add('land');
    el.style.setProperty('--dx', (home ? 0 : g.dd * g.cw) + 'px'); el.style.setProperty('--dy', (home ? 0 : g.dm / 60 * hh) + 'px'); el.style.setProperty('--rot', '0deg');
    setTimeout(() => { el.classList.remove('land'); r(); }, 230);
  });
  const elOf = g => g.el?.isConnected ? g.el : (g.el = document.querySelector(`.ev[data-k="${CSS.escape(g.k)}"]`));
  useLayoutEffect(() => { const g = drag.current; if (g?.moved) paint(g, elOf(g)); });
  const listen = on => ['pointermove', 'pointerup', 'pointercancel'].forEach((t, i) => (on ? addEventListener : removeEventListener)(t, [onMove, onUp, onCancel][i]));
  const onDown = (e, it) => {
    if (drag.current) return;
    const el = e.currentTarget;
    // with a mouse, anything you can change is dragged (or resized at its edges) right away and a click selects it;
    // by touch, the first tap selects it and only then can it be dragged, so scrolling never moves anything by mistake
    const can = who === st.me.id && !(it.kind === 'event' && !it.ev.editable), direct = can && e.pointerType === 'mouse';
    if (!direct && (who !== st.me.id || sel !== selKey(it))) drag.current = { it, tap: true, x0: e.clientX, y0: e.clientY };
    else {
      const h = e.target.closest('.rs'), mode = !h ? 'move' : h.classList.contains('rs-top') ? 'start' : 'end';
      drag.current = { it, el, k: selKey(it), x0: e.clientX, y0: e.clientY, cw: el.parentElement.getBoundingClientRect().width, moved: false, dm: 0, dd: 0, mode, h0: el.offsetHeight, was: sel === selKey(it) };
      try { el.setPointerCapture(e.pointerId); } catch {}
    }
    listen(true);
  };
  function onCancel() { listen(false); const g = drag.current; drag.current = null; if (g?.el) { const el = elOf(g); land(g, el, true).then(() => unpaint(el)); } }
  function onMove(e) {
    const g = drag.current; if (!g) return;
    const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (g.tap) { if (Math.hypot(dx, dy) > 8) { drag.current = null; listen(false); } return; }
    if (!g.moved && Math.hypot(dx, dy) < 6) return;
    g.moved = true;
    const len = (g.it.e - g.it.s) / 60000;
    g.dm = Math.round(dy / hh * 4) * 15; g.dd = g.mode === 'move' ? Math.round(dx / g.cw) : 0;
    if (g.mode === 'end') g.dm = Math.max(g.dm, 15 - len);
    if (g.mode === 'start') g.dm = Math.min(g.dm, len - 15);
    // the pointer itself (the lifted block follows it) and its sideways speed, for the tilt; upright again once it rests
    const t = e.timeStamp, v = g.lt != null && t > g.lt ? (dx - g.px) / (t - g.lt) : 0;
    g.vx = (g.vx || 0) * .6 + v * .4; g.rot = Math.max(-5, Math.min(5, g.vx * 6)); g.px = dx; g.py = dy; g.lt = t;
    paint(g, elOf(g));
    clearTimeout(g.rt); g.rt = setTimeout(() => { if (drag.current !== g) return; g.vx = g.rot = 0; elOf(g)?.style.setProperty('--rot', '0deg'); }, 80);
  }
  // save a block's new place: after a short pause, one at a time, the latest place wins
  const flush = async p => {
    p.t = null;
    if (p.busy) { p.again = true; return; }
    p.busy = true; const { s, e, ver } = p;
    try { await post(`/api/tasks/${p.task}/pin`, { period: p.period, oldStart: p.srv, s, e }); p.srv = s; p.starts.add(s); }
    catch (err) { toast(err.message); pend.current.delete(p); p.busy = false; redraw(x => x + 1); return; }
    p.busy = false;
    if (p.ver !== ver) { if (!p.t) flush(p); return; }
    await load(['plan', 'tasks']);
    // kept until the calendar's own plan has come back with it (else it showed at its old place for a moment)
    if (p.ver === ver && !p.busy && !p.t) { p.done = true; setTimeout(() => { if (p.done && pend.current.delete(p)) redraw(x => x + 1); }, 5000); }
  };
  const place = (it, s, e) => {
    const srv = it.b.srv ?? it.b.s;
    { const s0 = it.b.s, e0 = it.b.e, task = it.u.taskId, period = it.u.period || 0, was = !!it.b.pinned;   // undo: back where it was
      remember(async () => { await post(`/api/tasks/${task}/pin`, { period, oldStart: s, s: s0, e: e0 }); if (!was) await post(`/api/tasks/${task}/auto`, { period }); }); }
    let p = pendFor({ key: it.b.key, s: srv });
    if (!p) pend.current.add(p = { key: it.b.key, task: it.u.taskId, period: it.u.period || 0, starts: new Set([srv]), srv, ver: 0 });
    p.s = s; p.e = e; p.ver++; p.done = false;
    setSel(it.b.key + ':' + s); redraw(x => x + 1);
    clearTimeout(p.t); p.t = setTimeout(() => flush(p), 600);
  };
  async function onUp() {
    listen(false);
    const g = drag.current; drag.current = null; if (!g) return;
    const isEv = g.it.kind === 'event', isBusy = g.it.kind === 'busy', isLog = g.it.kind === 'log';
    if (g.tap) return who !== st.me.id ? (isEv || isBusy || isLog ? null : openTask(g.it.u.taskId)) : isEv && !g.it.ev.editable ? eventSheet(g.it.ev) : setSel(selKey(g.it));
    const el = elOf(g);
    if (!g.moved && !g.was) { unpaint(el); return setSel(selKey(g.it)); }   // a mouse click on something not selected: select it
    if (!g.moved) { unpaint(el); setSel(null); return isEv ? eventSheet(g.it.ev) : isBusy ? busySheet(g.it.bu) : isLog ? openTask(g.it.task) : blockSheet(g.it); }
    const k = g.mode === 'move' ? g.dm * 60000 + g.dd * 864e5 : g.dm * 60000;
    if (!k) { await land(g, el, true); return unpaint(el); }
    await land(g, el);
    const s = g.mode === 'end' ? g.it.s : g.it.s + k, e = g.mode === 'start' ? g.it.e : g.it.e + k;
    if (isEv) {
      const ev = g.it.ev;
      if (ev.recurring && !(await confirmDialog(`Move only this “${ev.title}”?`, 'This Event'))) return unpaint(el);
      setSel(null);
      try { await patch('/api/events/' + ev.id, { start: s, end: e }); remember(() => eventBack(ev)); await load(['plan']); toast('Moved', 6000, undo); } catch (err) { toast(err.message); }
      return unpaint(elOf(g));
    }
    if (isBusy) { setSel(null); if (await saveBusy(g.it.bu, { s, e })) toast('Moved', 6000, undo); return unpaint(elOf(g)); }
    if (isLog) { setSel(null); try { const { id, s: s0, e: e0 } = g.it; await patch('/api/worklog/' + id, { start: s, end: e }); remember(() => patch('/api/worklog/' + id, { start: s0, end: e0 })); await load(['plan', 'tasks']); toast('Moved', 6000, undo); } catch (err) { toast(err.message); } return unpaint(elOf(g)); }
    unpaint(el); place(g.it, s, e);
  }
  // a break, blocked time or one day of a fixed break (Lunch, …): moved, changed or removed here; a fixed one only on that day
  const saveBusy = async (bu, { s, e, t, remove }) => {
    try {
      if (bu.id) {
        await (remove ? api('/api/appts/' + bu.id, { method: 'DELETE', body: {} }) : patch('/api/appts/' + bu.id, { start: s, end: e, title: t || undefined }));
        remember(remove ? () => post('/api/appts', { start: bu.s, end: bu.e, title: bu.t, kind: bu.kind === 'break' ? 'break' : 'appt' }) : () => patch('/api/appts/' + bu.id, { start: bu.s, end: bu.e, title: bu.t }));
      } else {
        const date = isoDate(bu.s), r = await post(`/api/fixed/${bu.fixedId}/day`, { date, start: s, end: e, title: t || bu.t, remove: !!remove });
        remember(() => api(`/api/fixed/${bu.fixedId}/day?date=${date}${r?.id ? '&break=' + r.id : ''}`, { method: 'DELETE', body: {} }));
      }
      await load(['plan']); return true;
    } catch (err) { toast(err.message); return false; }
  };
  // ⌫ / Delete: the selected item goes; a planned task to the Later list (a repeating one skips this round), an
  // appointment out of its calendar, a break or a logged session away; ⌘Z puts it back
  const removeSel = async it => {
    setSel(null);
    try {
      if (it.kind === 'block') {
        // a block you moved or pinned: back to the planner (⌘Z pins it there again); otherwise the task is deleted
        const id = it.u.taskId, period = it.u.period || 0, { s, e } = it.b;
        if (it.b.pinned || moved(it)) { await post(`/api/tasks/${id}/auto`, { period }); remember(() => post(`/api/tasks/${id}/pin`, { period, oldStart: 0, s, e })); }
        else { const r = await api('/api/tasks/' + id, { method: 'DELETE', body: {} }); remember(() => post('/api/tasks/restore', { token: r.undo })); }
      } else if (it.kind === 'event') {
        const ev = it.ev; if (!ev.editable) return;
        if (!(await deleteEvent(ev, false, remember))) return;
      } else if (it.kind === 'busy') { if (await saveBusy(it.bu, { remove: true })) toast('Removed', 6000, undo); return; }
      else if (it.kind === 'log') { const r = await api('/api/worklog/' + it.id, { method: 'DELETE', body: {} }); const w = r.session; remember(() => post('/api/worklog', w)); }
      await load(['plan', 'tasks']);
      toast(it.kind === 'block' && (it.b.pinned || moved(it)) ? 'Back to auto-schedule' : it.kind === 'block' && it.u.recur ? 'Skipped' : 'Deleted', 6000, undo);
    } catch (err) { toast(err.message); }
  };
  const undo = async () => { const fn = undos.current.pop(); if (!fn) return; setSel(null); try { await fn(); await load(['plan', 'tasks']); toast('Undone'); } catch (err) { toast(err.message); } };
  const keys = useRef(); keys.current = { sel, removeSel, undo, get: k => onScreen.current.get(k), today, switchMode, step };
  useEffect(() => {
    const down = e => {
      const t = e.target, typing = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
      if (typing || document.querySelector('.modalbg .modal')) return;
      const K = keys.current;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); K.undo(); return; }
      if ((e.key === 'Backspace' || e.key === 'Delete') && K.sel) { const it = K.get(K.sel); if (it) { e.preventDefault(); K.removeSel(it); } return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 't') K.today(); else if (k === 'd') K.switchMode('day'); else if (k === 'w') K.switchMode('week'); else if (k === 'm') K.switchMode('month');
      else if (e.key === 'ArrowLeft') K.step(-1); else if (e.key === 'ArrowRight') K.step(1); else return;
      e.preventDefault();
    };
    addEventListener('keydown', down); return () => removeEventListener('keydown', down);
  }, []);
  const busySheet = async bu => {
    const r = await openModal(close => { const B = () => {
      const [d, setD] = useState(isoDate(bu.s)), [s, setS] = useState(hm(bu.s)), [e, setE] = useState(hm(bu.e)), [t, setT] = useState(bu.t);
      return html`<div class="modal sm"><h3>${bu.t}</h3>
        <div class="row"><input type="date" value=${d} onInput=${x => setD(x.target.value)}/><input class="t24" value=${s} onChange=${x => setS(n24(x.target.value) || s)}/>–<input class="t24" value=${e} onChange=${x => setE(n24(x.target.value) || e)}/></div>
        <input type="text" style="width:100%;margin-top:8px" placeholder="Title" value=${t} onInput=${x => setT(x.target.value)}/>
        <div class="acts"><button class="danger" onClick=${() => close({ remove: true })}>${bu.id ? 'Remove' : 'Skip This Day'}</button><span style="flex:1"></span><button onClick=${() => close(null)}>Cancel</button><button class="pri" onClick=${() => close({ d, s, e, t })}>Save</button></div></div>`; }; return html`<${B}/>`; });
    if (!r) return;
    if (r.remove) { if (await saveBusy(bu, { remove: true })) toast('Removed', 6000, undo); return; }
    const base = fromIso(r.d), toMs = x => base + (+x.slice(0, 2) * 60 + +x.slice(3)) * 60000;
    if (toMs(r.e) <= toMs(r.s)) return toast('End must be after start');
    saveBusy(bu, { s: toMs(r.s), e: toMs(r.e), t: r.t.trim() });
  };
  const moved = it => (plan?.moved || []).some(m => m.task_id === it.u.taskId && m.period === (it.u.period || 0));
  const blockSheet = async it => {
    if (!it.b.pinned && !moved(it)) return openTask(it.u.taskId);
    const v = await openModal(close => html`<div class="modal sm"><h3>${it.u.title}</h3><div class="hint" style="margin:-4px 0 12px">${hm(it.s)}–${hm(it.e)} · ${it.u.p_name}</div>
      <div class="menu"><button onClick=${() => close('auto')}>${I('repeat')}Auto-schedule</button><button onClick=${() => close('open')}>${I('list')}Open Task</button></div>
      <div class="acts"><button onClick=${() => close(null)}>Cancel</button></div></div>`);
    if (v === 'open') openTask(it.u.taskId);
    if (v === 'auto') { try { await post(`/api/tasks/${it.u.taskId}/auto`, { period: it.u.period || 0 }); await load(['plan', 'tasks']); } catch (e) { toast(e.message); } }
  };
  const eventSheet = ev => { if (who === st.me.id) openEventSheet(ev); };
  const [ghost, setGhost] = useState(null), made = useRef(false);
  const createDown = (e, d0) => {
    if (e.target !== e.currentTarget || e.pointerType !== 'mouse' || e.button !== 0 || who !== st.me.id) return;
    const col = e.currentTarget, top = col.getBoundingClientRect().top, at = y => d0 + Math.round(((y - top) / hh + H0) * 4) * 900000;
    const a = d0 + Math.floor(((e.clientY - top) / hh + H0) * 4) * 900000, y0 = e.clientY;
    const move = m => { if (Math.abs(m.clientY - y0) < 8) return; const b = at(m.clientY); setGhost({ d0, s: Math.min(a, b), e: Math.max(a + 900000, b) }); };
    const up = m => { removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      if (Math.abs(m.clientY - y0) >= 8) { made.current = true; const b = at(m.clientY), s = Math.min(a, b), en = Math.max(a + 900000, b); setGhost(null); setSel(null); newMenu({ at: s, end: en }); } };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  };
  const clickEmpty = async (e, d0) => {
    if (made.current) { made.current = false; return; }   // that was a drag: New is already open
    if (e.target !== e.currentTarget) return;
    if (sel) return setSel(null);
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top, ms = d0 + Math.floor((y / hh + H0) * 4) * 900000;
    newMenu({ at: ms });
  };

  // after the plan is reloaded, the blocks the planner moved glide to their new places and new ones fade in (a block is
  // known by its task and part, not by its time); not on the first drawing, nor when the days shown changed
  const flip = useRef({ geo: '', plan: null, pos: new Map() });
  useLayoutEffect(() => {
    const T = track.current, F = flip.current, geo = [from, mode, n, hh, cw, collapse].join();
    if (month || !T?.isConnected) { F.pos = new Map(); F.plan = null; return; }
    const pos = new Map();
    for (const el of T.querySelectorAll('.ev.block[data-f]')) pos.set(el.dataset.f, [el.parentElement.offsetLeft + el.offsetLeft, el.offsetTop, el]);
    if (F.plan && plan && F.plan !== plan && F.geo === geo && F.pos.size && !drag.current && !still())
      for (const [f, [x, y, el]] of pos) {
        const p = F.pos.get(f);
        if (!p) { el.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' }); continue; }
        const dx = p[0] - x, dy = p[1] - y;
        if (Math.abs(dx) > .5 || Math.abs(dy) > .5) el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.34,1.22,.5,1)' });
      }
    F.pos = pos; F.geo = geo; F.plan = plan;
  });
  // with a mouse over an empty spot: a line at the quarter hour a click would start, its time in the hours column
  const hover = e => {
    const n = lay.current?.children[3], t = hovT.current; if (!n) return;
    const col = e.target, on = e.pointerType === 'mouse' && !e.buttons && !drag.current && col.classList?.contains('daycol');
    if (!on) { if (n.dataset.on) { delete n.dataset.on; if (t) delete t.dataset.on; } return; }
    const q = Math.max(0, Math.floor((e.clientY - col.getBoundingClientRect().top) / hh * 4) / 4), y = q * hh;
    put(n, col.offsetLeft, y, col.offsetWidth); n.dataset.on = 1;
    if (t) { t.style.transform = `translateY(${y}px)`; t.dataset.t = `${String(Math.floor(q + H0)).padStart(2, '0')}:${String(Math.round(q % 1 * 60)).padStart(2, '0')}`; t.dataset.on = 1; }
  };
  const unhover = () => { const n = lay.current?.children[3]; if (n) delete n.dataset.on; if (hovT.current) delete hovT.current.dataset.on; };

  const nowMs = Date.now(), t0 = startOfDay(nowMs);
  const lastVis = addDays(focus, n - 1);
  const title = month ? `${MONTHS[new Date(focus).getMonth()]} ${new Date(focus).getFullYear()}` : n === 1 ? `${DN[new Date(focus).getDay()]} ${SH(focus)}` : `${SH(focus)} – ${SH(lastVis)}`;
  const wk = isoWeek(focus) + (!month && isoWeek(lastVis) !== isoWeek(focus) ? '–' + isoWeek(lastVis) : '');
  const days = Array.from({ length: span }, (_, i) => addDays(from, i));

  // short blocks: title and time on one line, the shortest smaller
  const sz = h => h < 22 ? ' s1' : h < 34 ? ' s2' : '';
  const dur = m => { m = Math.round(m); return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}` : `${m}m`; };
  const renderCol = d0 => { const { out, mini } = dayItems(d0);
    return html`<div class=${'daycol' + (d0 === t0 ? ' today' : '')} key=${d0} onPointerDown=${e => createDown(e, d0)} onClick=${e => clickEmpty(e, d0)}>
      ${ghost && ghost.d0 === d0 && html`<div class="ev ghost" style=${{ top: top(ghost.s) + 'px', height: (ghost.e - ghost.s) / 3600e3 * hh - 2 + 'px' }}><span class="em">${hm(ghost.s)}–${hm(ghost.e)}</span></div>`}
      ${out.map(x => {
        const style = { top: top(x.s) + 'px', height: Math.max(14, (x.e - x.s) / 3600e3 * hh - 2) + 'px' }, z = sz((x.e - x.s) / 3600e3 * hh - 2);
        if (x.lanes > 1) { style.left = `calc(${100 * x.lane / x.lanes}% + 2px)`; style.width = `calc(${100 / x.lanes}% - 4px)`; style.right = 'auto'; }
        if (x.kind === 'past') { const it = x.id && { kind: 'log', id: x.id, task: x.task, s: x.s1, e: x.e1, b: { key: 'w' + x.id, s: x.s1 } };   // a logged session: drag it or its edges to correct it
          return html`<div class=${'ev past' + z + (x.done ? ' dn' : '') + (it && sel === selKey(it) ? ' sel' : '')} style=${{ ...style, '--c': x.c || 'var(--done)' }} title=${`${x.t}${x.p ? '\n' + x.p : ''}\n${x.tick ? 'Done ' + hm(x.e1) : hm(x.s1) + '–' + hm(x.e1)}`}
            data-k=${it ? reg(it) : null} onPointerDown=${it ? e => onDown(e, it) : null} onClick=${!it && x.task ? () => openTask(x.task) : null}>
          <span class="et"><span class="kind">${I('check', 12)}</span>${x.research ? 'Research · ' : ''}${x.t}</span><span class="em">${x.tick ? 'Done ' + hm(x.e1) : `${hm(x.s1)}–${hm(x.e1)}`}${n === 1 && x.p ? ' · ' + x.p : ''}</span>${it && html`<div class="rs rs-top"></div><div class="rs"></div>`}</div>`; }
        if (x.kind === 'block') { const cur = plan.active && plan.active.task_id === x.u.taskId, fit = Math.floor(((x.e - x.s) / 3600e3 * hh - 44) / 16), pts = n === 1 && fit > 0 ? partPoints(x.u.points, x.b.part, x.b.parts).slice(0, fit) : [];   // only as many points as fit
          // a task in its priority's color; an appointment in its calendar's, the priority at its edge; an ordered project
          // (a thesis, worked through in its order) in its own color, as its calendar
          const ap = isAppt(x.u.meta), own = x.u.ordered, pc = priColor(x.u.pri ?? x.u.priority);
          return html`<div class=${'ev block' + z + (x.b.pinned ? ' pinned' : '') + (x.u.late ? ' late' : '') + (cur ? ' cur' : '') + (sel === selKey(x) ? ' sel' : '')} style=${{ ...style, '--c': ap || own ? x.u.p_color : pc, ...(ap ? { '--e': pc } : {}) }}
            data-k=${reg(x)} data-f=${x.b.key + ':' + (x.b.part || 1)} onPointerDown=${e => onDown(e, x)} title=${`${x.u.title}\n${x.u.p_name}${x.u.late ? '\nAfter deadline' : ''}${own ? '' : `\nPriority ${['ASAP', 'High', 'Medium', 'Low'][Math.round(x.u.pri ?? x.u.priority)]}`}`}>
            <span class="et">${x.u.late ? html`<span class="kind" title="At risk: after its due date">${I('warn', 12)}</span>` : isAppt(x.u.meta) ? html`<span class="kind">${I('flex', 12)}</span>` : ''}${x.u.title}</span><span class="em">${hm(x.s)}–${hm(x.e)}${x.b.parts > 1 ? ` · ${x.b.part}/${x.b.parts}` : ''}${n === 1 && x.u.p_name ? ' · ' + x.u.p_name : ''}</span>
            <div class="rs rs-top"></div>${pts.length > 0 && html`<ul class="epts">${pts.map(p => html`<li>${p.t}</li>`)}</ul>`}<div class="rs"></div></div>`; }
        if (x.kind === 'event') {
          const ev = x.ev, part = (s0, e0) => ({ ...style, top: top(s0) + 'px', height: Math.max(4, (e0 - s0) / 3600e3 * hh - (e0 === x.e ? 2 : 0)) + 'px' });
          const bc = { '--bc': x.color || 'var(--faint)' }, open = () => eventSheet(ev);
          return html`
            ${x.s < x.s0 && html`<div class="ev buf b" style=${{ ...part(x.s, x.s0), ...bc }} onClick=${open} title=${ev.travel?.there ? `${dh(ev.travel.min)} by ${ev.travel.mode}${ev.travel.live ? ` · traffic ${hm(ev.travel.live)}` : ''}` : dh(ev.before) + ' before'}>${(x.s0 - x.s) / 3600e3 * hh > 14 ? html`${ev.travel?.there ? html`<span class="way">${I(ev.travel.mode, 11)}</span>` : ''}${dh(ev.before)}` : ''}</div>`}
            ${(() => { const it = { kind: 'event', ev, s: ev.start, e: ev.end, b: { key: 'e' + ev.id, s: ev.start } };
              return html`<div class=${'ev busy' + sz((x.e0 - x.s0) / 3600e3 * hh - 2) + (x.free ? ' free' : '') + (ev.before || ev.after ? ' hasb' : '') + (sel === selKey(it) ? ' sel' : '')} style=${{ ...part(x.s0, x.e0), ...bc, '--c': x.color || 'var(--faint)' }} title=${`${x.t}\n${x.cal}`}
                data-k=${reg(it)} onPointerDown=${e => onDown(e, it)}>
                <span class="et"><span class="kind">${I(ev.done ? 'check' : 'pin', 12)}</span>${x.t}<${AlsoDots} ev=${ev}/></span><span class="em">${hm(ev.start)}–${hm(ev.end)} · ${x.cal}</span>${ev.editable && html`<div class="rs rs-top"></div><div class="rs"></div>`}</div>`; })()}
            ${x.e > x.e0 && html`<div class="ev buf a" style=${{ ...part(x.e0, x.e), ...bc }} onClick=${open} title=${ev.travel?.home ? `Home: ${dh(ev.travel.min)} by ${ev.travel.mode}` : dh(ev.after) + ' after'}>${(x.e - x.e0) / 3600e3 * hh > 14 ? html`${ev.travel?.home ? html`<span class="way">${I(ev.travel.mode, 11)}</span>` : ''}${dh(ev.after)}` : ''}</div>`}`;
        }
        const bu = x.busy, it = { kind: 'busy', bu, s: bu.s, e: bu.e, t: x.t, b: { key: bu.id ? 'a' + bu.id : 'f' + bu.bid, s: bu.s } }, edit = !!(bu.id || bu.fixedId);
        return html`<div class=${'ev ' + x.kind + z + (edit ? ' rm' : '') + (sel === selKey(it) ? ' sel' : '')} style=${style} title=${x.t}
          data-k=${edit ? reg(it) : selKey(it)} onPointerDown=${edit ? e => onDown(e, it) : null}>
          <span class="et">${x.t}</span><span class="em">${hm(x.s)}–${hm(x.e)}</span>${edit && html`<div class="rs rs-top"></div><div class="rs"></div>`}</div>`;
      })}
      ${mini.map(x => html`<div class="ev mini" style=${{ top: top(x.s0) + 'px', height: Math.max(6, (x.e0 - x.s0) / 3600e3 * hh - 2) + 'px', '--c': x.color || 'var(--faint)' }} title=${`${x.t}\n${hm(x.ev.start)}–${hm(x.ev.end)} · ${x.cal}`} onClick=${() => eventSheet(x.ev)}></div>`)}
      ${d0 === t0 && html`<div class="nowl" style=${{ top: top(nowMs) + 'px' }}></div>`}
    </div>`; };

  const fm = new Date(focus), eyebrow = month ? String(fm.getFullYear()) : `${MONTHS[fm.getMonth()]} ${fm.getFullYear()} · W${wk}`;
  const ttl = month ? MONTHS[fm.getMonth()] : title, nowH = (nowMs - t0) / 3600e3, nowIn = t0 >= focus && t0 < addDays(focus, n);   // the time in the hours column while today is in view
  return html`<div class="cal" style=${{ '--hh': hh + 'px', '--cw': cw + 'px', '--gut': GUT + 'px', '--rowh': rowH + 'px' }}>
    <div class="ptools">
      <div class="ctitle"><span class="eyebrow">${eyebrow}</span><b key=${ttl}>${ttl}</b></div>
      <${SwitchN} opts=${[['day', 'Day'], ['week', 'Week'], ['month', 'Month']]} value=${mode} set=${switchMode} cls="cmode"/>
      <span class="grow"></span>
      <div class="calnav"><button class="icon" title="Previous" aria-label="Previous" onClick=${() => step(-1)}>${I('left')}</button><button class="tdy" onClick=${today}>Today</button><button class="icon" title="Next" aria-label="Next" onClick=${() => step(1)}>${I('right')}</button></div>
      <button class="icon" title="Booking Links" aria-label="Booking links" onClick=${bookingSheet}>${I('share', 18)}</button>
      <button class=${'icon' + (collapse ? '' : ' on')} title=${collapse ? 'Show non-blocking events' : 'Minimise non-blocking events'} onClick=${toggleCollapse}>${I(collapse ? 'eyeoff' : 'eye', 18)}</button>
    </div>
    <div class="cbox glass">
    ${month ? html`
      ${mobile && html`<div class="mtitle">${MONTHS[fm.getMonth()]} <span>${fm.getFullYear()}</span></div>`}
      <div class="mscroll" ref=${sc} onScroll=${onScroll} key="m">
        <div class="mhead"><div></div>${[1, 2, 3, 4, 5, 6, 0].map(d => html`<div>${mobile ? DN[d].charAt(0) : DN[d]}</div>`)}</div>
        ${rowH > 0 && Array.from({ length: MWIN }, (_, w) => html`<${MonthRow} key=${addDays(from, w * 7)} w0=${addDays(from, w * 7)} plan=${plan} focusM=${fm.getMonth()} openDay=${openDay} mobile=${mobile} collapse=${collapse}/>`)}
      </div>` : html`
      <div class="cscroll" ref=${sc} onScroll=${onScroll} onPointerMove=${hover} onPointerLeave=${unhover} onPointerDown=${unhover} key=${'d' + n}>
        ${cw > 0 && html`<div class="ctrack" ref=${track} style=${{ width: GUT + span * cw + 'px' }}>
          <div class="ctop">
            <div class="crow dhead"><div class="corner wk">W${wk}</div>${days.map(d => { const m = plan ? plan.blocks.filter(b => b.s >= d && b.s < addDays(d, 1)).reduce((a, b) => a + (b.e - b.s) / 60000, 0) : 0, dt = new Date(d);
              return html`<div class=${'dh' + (d === t0 ? ' today' : '') + (d < t0 ? ' was' : '') + (dt.getDay() % 6 === 0 ? ' we' : '')} key=${d}><span class="wd">${DN[dt.getDay()]}</span><b>${dt.getDate()}</b><span class="stat">${m ? dur(m) : ''}</span></div>`; })}</div>
            <div class="crow callday"><div class="corner"></div>${days.map(d => html`<div class="adcell" key=${d}>${dayItems(d).allDay.map(x => collapse && x.free
              ? html`<div class="ev admini" style=${{ '--c': x.color || 'var(--faint)' }} title=${x.t} onClick=${() => eventSheet(x.ev)}></div>`
              : html`<div class=${'ev busy' + (x.free ? ' free' : '')} style=${{ '--c': x.color || 'var(--faint)' }} title=${x.cal} onClick=${() => eventSheet(x.ev)}>${x.t}</div>`)}</div>`)}</div>
          </div>
          <div class="crow cbody" style=${{ height: (H1 - H0) * hh + 'px' }}>
            <div class="corner hours">${Array.from({ length: H1 - H0 }, (_, i) => html`<div class=${nowIn && Math.abs(H0 + i - nowH) * hh < 18 ? 'nr' : null}>${i ? String(H0 + i).padStart(2, '0') + ':00' : ''}</div>`)}
              ${nowIn && html`<i class="nowt" style=${{ top: top(nowMs) + 'px' }}>${hm(nowMs)}</i>`}<i class="hovt" ref=${hovT}></i></div>
            ${days.map(renderCol)}
            <div class="dlayer" ref=${lay} aria-hidden="true"><i class="dcol"></i><i class="dhome"></i><i class="dsnap"></i><i class="hovl"></i></div>
          </div>
        </div>`}
      </div>`}
    </div>
    <${Legend} plan=${plan}/>
  </div>`;
}

// month: weeks scroll continuously and snap to whole rows; week numbers first, all-day bars, then timed items with their start time
function MonthRow({ w0, plan, focusM, openDay, mobile, collapse }) {
  const today = startOfDay(Date.now()), max = mobile ? 3 : 4;
  const items = d0 => {
    const d1 = addDays(d0, 1), all = [], timed = [];
    if (!plan) return { all, timed };
    plan.events.filter(e => e.end > d0 && e.start < d1 && !(collapse && (!e.blocks || e.hidden))).forEach(e => (e.all_day || e.end - e.start >= 864e5 ? all : timed).push({ s: e.start, t: e.title, c: e.color || 'var(--faint)', free: !e.blocks }));
    const seen = new Set();
    plan.blocks.filter(b => b.s >= d0 && b.s < d1).forEach(b => { const u = plan.units[b.key]; if (!u || seen.has(b.key)) return; seen.add(b.key); timed.push({ s: b.s, t: u.title, c: u.p_color, plan: true }); });
    plan.busy.filter(b => b.kind !== 'fixed' && b.s >= d0 && b.s < d1).forEach(b => timed.push({ s: b.s, t: b.t, c: 'var(--now)' }));
    timed.sort((a, b) => a.s - b.s);
    return { all, timed };
  };
  return html`<div class="mrow"><div class="mwk">${isoWeek(w0)}</div>${Array.from({ length: 7 }, (_, i) => { const d = addDays(w0, i), dt = new Date(d), { all, timed } = items(d), list = [...all.map(x => ({ ...x, bar: true })), ...timed], more = list.length - max;
    return html`<div class=${'mday' + (dt.getMonth() !== focusM ? ' out' : '') + (d === today ? ' today' : '') + (dt.getDay() % 6 === 0 ? ' we' : '')} onClick=${() => openDay(d)}>
      <div class="mnum"><b>${dt.getDate() === 1 && !mobile ? `1. ${MONTHS[dt.getMonth()].slice(0, 3)}` : dt.getDate()}</b></div>
      ${list.slice(0, more > 0 ? max - 1 : max).map(x => x.bar
        ? html`<div class=${'mbar' + (x.free ? ' free' : '')} style=${{ '--c': x.c }}>${x.t}</div>`
        : html`<div class=${'mit' + (x.plan ? ' plan' : '')} style=${{ '--c': x.c }}><span>${x.t}</span>${!mobile && html`<time>${hm(x.s)}</time>`}</div>`)}
      ${more > 0 && html`<div class="mmore">+${more + 1} more</div>`}
    </div>`; })}</div>`;
}
