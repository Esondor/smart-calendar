// Wall display for household chores (kiosk / Home Assistant iframe). Auth: display key from the URL (#key=…).
// Left: clock and the task in focus with big buttons (Start with timer, Done, Later). Right: every chore, grouped by place.
// Tapping a chore puts it into focus; after a few idle minutes the focus goes back to what is planned now.
import { h, render } from '/vendor/preact.mjs';
import { useState, useEffect, useRef } from '/vendor/hooks.mjs';
import htm from '/vendor/htm.mjs';
import { I } from './icons.js';
import { applyBackground } from './backgrounds.js';
import { DurDial } from './lib.js';   // the duration dial as in the app (also reloads the page after a redeploy)
const html = htm.bind(h);

const m = location.hash.match(/key=([\w-]+)/);
if (m) { try { localStorage.setItem('wall-key', m[1]); } catch {} history.replaceState(null, '', location.pathname); }
let KEY = ''; try { KEY = m?.[1] || localStorage.getItem('wall-key') || ''; } catch { KEY = m?.[1] || ''; }
document.documentElement.dataset.theme = 'dark';

const call = async (path, body) => {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + KEY, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw Object.assign(new Error((await r.json().catch(() => ({}))).error || r.status), { status: r.status });
  return r.json();
};
const pad = n => String(n).padStart(2, '0'), hm = ms => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const Av = ({ u }) => u.avatar ? html`<img class="avatar" alt="" src=${u.avatar}/>` : html`<span class="avatar" style=${{ background: u.color }}>${ini(u.name)}</span>`;
const ini = n => String(n).split(/\s+/).map(x => x[0]).join('').slice(0, 2).toUpperCase();
const dur = m => m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) : ''}` : `${m} min`;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const day0 = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return +d; };
const when = ms => { if (!ms) return ''; const d = Math.round((day0(ms) - day0(Date.now())) / 864e5); return d <= 0 ? hm(ms) : d === 1 ? 'Tomorrow' : DAYS[new Date(ms).getDay()].slice(0, 3); };
const clockTxt = s => `${Math.floor(s / 60)}:${pad(Math.floor(s % 60))}`;
const low = s => String(s || '').trim().toLowerCase();

function useTick(ms) { const [, t] = useState(0); useEffect(() => { const i = setInterval(() => t(x => x + 1), ms); return () => clearInterval(i); }, [ms]); }
function Clock() {
  useTick(10000); const d = new Date();
  return html`<div><div class="w-clock">${hm(d)}</div><div class="w-date">${DAYS[d.getDay()]}, ${d.getDate()} ${MON[d.getMonth()]}</div></div>`;
}
function Timer({ since, planned }) {
  useTick(1000); const s = (Date.now() - since) / 1000;
  return html`<div class="w-timer"><span>${clockTxt(s)}</span><div class="bar"><i style=${{ width: Math.min(100, 100 * s / 60 / Math.max(1, planned)) + '%' }}></i></div><em>of ${dur(planned)}</em></div>`;
}

// how far a chore's sub-tasks are: a thin bar that fills as they are ticked off
const Prog = ({ p }) => { const n = p.filter(x => x.done).length; return html`<span class=${'w-pb' + (n === p.length ? ' all' : '')}><i style=${{ width: (100 * n / p.length) + '%' }}></i></span>`; };
// today's ring: what this person has done of what is planned for them today
function Ring({ done, all }) {
  const r = 26, c = 2 * Math.PI * r, f = all ? Math.min(1, done / all) : done ? 1 : 0;
  return html`<svg class="w-ring" viewBox="0 0 64 64" width="64" height="64"><circle cx="32" cy="32" r=${r} class="bg"/><circle cx="32" cy="32" r=${r} class="fg" style=${{ strokeDasharray: c, strokeDashoffset: c * (1 - f) }}/><text x="32" y="38">${done}</text></svg>`;
}
const WORDS = ['Done', 'Nice', 'Great', 'Well done', 'Spotless', 'Brilliant', 'Nailed it'];
// a moment of reward after something is done: a check that springs in, the count of today, the streak
function Cheer({ c }) {
  return html`<div class="w-cheer" key=${c.k}><div class="w-cheer-in">
    <div class="w-burst">${Array.from({ length: 12 }, (_, i) => html`<i style=${{ '--r': i * 30 + 'deg' }}></i>`)}</div>
    <div class="w-cheer-ck">${I('check', 74, { w: 3 })}</div>
    <div class="w-cheer-t">${c.word}</div>
    <div class="w-cheer-m">${c.today} today${c.streak > 1 ? html` · ${I('bolt', 18)} ${c.streak} days` : ''}</div></div></div>`;
}

// add a chore: title, place, duration, person
function AddSheet({ w, uid, done }) {
  const [f, setF] = useState({ title: '', location: (w.cfg?.defPlace && w.places.includes(w.cfg.defPlace) ? w.cfg.defPlace : w.places[0]) || '', duration: 15, people: [uid], plan: false }), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const set = x => setF({ ...f, ...x });
  const save = async () => { if (!f.title.trim()) return; setBusy(true); try { await call(`/api/wall/${uid}/tasks`, f); done(true); } catch (e) { setErr(e.message); setBusy(false); } };
  return html`<div class="w-sheetbg" onClick=${e => { if (e.target === e.currentTarget) done(false); }}><div class="w-sheet">
    <div class="w-sheet-h"><b>New</b><button class="w-x" aria-label="Close" onClick=${() => done(false)}>${I('x', 22)}</button></div>
    <input class="w-in" placeholder="What needs doing?" value=${f.title} onInput=${e => set({ title: e.target.value })} onKeyDown=${e => e.key === 'Enter' && save()}/>
    <div class="w-lab">Place</div><div class="w-seg">${w.places.map(p => html`<button class=${f.location === p ? 'on' : ''} onClick=${() => set({ location: p })}>${p}</button>`)}</div>
    <div class="w-lab">Duration</div><div class="w-dur"><${DurDial} value=${f.duration} set=${m => set({ duration: m })}/></div>
    <div class="w-lab">When</div><div class="w-seg"><button class=${!f.plan ? 'on' : ''} onClick=${() => set({ plan: false })}>To-do</button><button class=${f.plan ? 'on' : ''} onClick=${() => set({ plan: true, people: f.people.slice(0, 1) })}>Plan</button></div>
    ${w.users.length > 1 && html`<div class="w-lab">For</div><div class="w-seg">${w.users.map(u => { const on = f.people.includes(u.id);
      // a to-do can be for several people (tap to add or remove); a planned chore for one
      const tap = () => set({ people: f.plan ? [u.id] : on ? (f.people.length > 1 ? f.people.filter(x => x !== u.id) : f.people) : [...f.people, u.id] });
      return html`<button class=${on ? 'on' : ''} onClick=${tap}><${Av} u=${u}/>${u.name}</button>`; })}</div>`}
    ${err && html`<div class="w-err">${err}</div>`}
    <button class="w-add" disabled=${busy || !f.title.trim()} onClick=${save}>Add</button>
  </div></div>`;
}

function App() {
  const [w, setW] = useState(null), [err, setErr] = useState(''), [uid, setUid] = useState(() => { try { return +localStorage.getItem('wall-user') || null; } catch { return null; } });
  const [d, setD] = useState(null), [off, setOff] = useState(false), [pick, setPick] = useState(null), [adding, setAdding] = useState(false), idle = useRef(null), [fp, setFp] = useState('');
  const [local, setLocal] = useState({}), [hit, setHit] = useState(null), [cheer, setCheer] = useState(null), cheerT = useRef(null);   // sub-tasks ticked here before the server answers; the reward
  // set in Smart Calendar → Settings → Tablet (read again every minute): what shows, who it starts with, text size
  const cfg = w?.cfg || {}, show = k => cfg.show?.[k] !== false;
  useEffect(() => { document.body.style.zoom = cfg.scale && cfg.scale !== 1 ? cfg.scale : ''; }, [cfg.scale]);
  // untouched for a while: back to the person it starts with (if one is set) and to the plan
  useEffect(() => {
    if (!cfg.idle) return; let t = null;
    const arm = () => { clearTimeout(t); t = setTimeout(() => { setPick(null); setFp(''); if (cfg.start && cfg.start !== 'last' && w.users.some(u => u.id === cfg.start)) { setUid(cfg.start); setD(null); } }, cfg.idle * 60000); };
    arm(); ['pointerdown', 'keydown'].forEach(e => addEventListener(e, arm)); return () => { clearTimeout(t); ['pointerdown', 'keydown'].forEach(e => removeEventListener(e, arm)); };
  }, [cfg.idle, cfg.start, w]);
  const load = async (reload) => {
    try {
      let ww = w; if (!ww || reload) { ww = await call('/api/wall'); applyBackground(ww.bg); setW(ww); }
      const first = !w && ww.cfg?.start && ww.cfg.start !== 'last' && ww.users.some(x => x.id === ww.cfg.start) ? ww.cfg.start : null;
      const u = first || (ww.users.find(x => x.id === uid) ? uid : ww.users[0]?.id); if (u !== uid) setUid(u);
      let nd = null; if (u) { nd = await call('/api/wall/' + u); setD(nd); setLocal({}); } setOff(false); return nd;
    } catch (e) { if (e.status === 401 || e.status === 403) setErr('This display is not authorized.'); else setOff(true); }
  };
  useEffect(() => { if (KEY) load(); const i = setInterval(() => load(true), 60000); return () => clearInterval(i); }, [uid]);
  useEffect(() => { try { if (uid) localStorage.setItem('wall-user', uid); } catch {} }, [uid]);
  const choose = x => { setPick(x ? x.taskId : null); clearTimeout(idle.current); if (x) idle.current = setTimeout(() => setPick(null), 3 * 60000); };
  const celebrate = nd => {
    const s = nd?.stats?.find(x => x.id === uid) || { today: 1, streak: 1 };
    navigator.vibrate?.([18, 60, 28]);
    clearTimeout(cheerT.current); setCheer({ k: Date.now(), word: WORDS[Math.floor(Math.random() * WORDS.length)], today: s.today, streak: s.streak });
    cheerT.current = setTimeout(() => setCheer(null), 1900);
  };
  const act = async (what, item) => { try { await call(`/api/wall/${uid}/${what}`, { task: item.taskId ?? item.id, period: item.period || 0 }); if (what === 'done' || what === 'later') choose(null); const nd = await load(); if (what === 'done') celebrate(nd); } catch { setOff(true); } };
  // a sub-task ticked off: at once on the screen (a small pop and buzz), then on the server; the last one completes the chore
  const ptsOf = x => local[x.taskId] || x.checklist || [];
  const tickPoint = async (x, i) => {
    const p0 = ptsOf(x), next = p0.map((q, j) => j === i ? { ...q, done: !q.done } : q);
    setLocal(l => ({ ...l, [x.taskId]: next }));
    if (next[i].done) { setHit(x.taskId + ':' + i); navigator.vibrate?.(next.every(q => q.done) ? 0 : 14); }
    try {
      const r = await call(`/api/wall/${uid}/point`, { task: x.taskId, period: x.period || 0, i, t: p0[i].t, done: next[i].done });
      if (r.completed) { choose(null); celebrate(await load()); } else load();
    } catch (e) { if (e.status === 409) load(); else { setLocal(l => ({ ...l, [x.taskId]: p0 })); setOff(true); } }
  };

  if (!KEY || err) return html`<div class="w"><div class="w-empty">${I('shield', 44)}<div>${err || 'No display key.'}</div></div></div>`;
  if (w && !w.users.length) return html`<div class="w"><div class="w-empty">${I('people', 44)}<div>No wall project</div></div></div>`;
  if (!w || !d) return html`<div class="w"></div>`;
  const now = Date.now(), all = d.chores || [], todos = d.todos || [], me = (d.stats || []).find(x => x.id === uid);
  // anything can be put into focus: a planned chore, one of today, or a to-do (tap it, or ▶ to start it right away)
  const any = id => all.find(x => x.taskId === id) || d.today.find(x => x.taskId === id) || todos.find(x => x.taskId === id);
  const running = d.active && any(d.active.task_id);
  const planned = d.today.find(x => x.start && x.start <= now + 5 * 60000) || d.today[0] || all[0];
  const cur = (pick && any(pick)) || running || planned;
  const isTodo = cur && todos.some(x => x.taskId === cur.taskId);
  const isRun = cur && d.active && d.active.task_id === cur.taskId;
  // places in the household's order, then anything else, then chores without a place
  const order = [...w.places, ...new Set(all.map(x => x.location).filter(l => l && !w.places.some(p => low(p) === low(l))))];
  const groups = order.map(p => ({ p, items: all.filter(x => low(x.location) === low(p)) })).filter(g => g.items.length);
  const none = all.filter(x => !x.location || !order.some(p => low(p) === low(x.location)));
  if (none.length) groups.push({ p: 'Other', items: none });
  const shownGroups = fp ? groups.filter(g => g.p === fp) : groups;
  const label = !cur ? '' : isRun ? 'In progress' : pick ? (isTodo ? 'To-do' : 'Selected') : cur.start && cur.start <= now ? 'Now' : cur.start ? `Next · ${when(cur.start)}` : 'Open';
  const startNow = async x => { choose(x); await act('start', x); };
  const Row = ({ x }) => html`<div class=${'w-row' + (x.late || x.overdue ? ' late' : '') + (cur && x.taskId === cur.taskId ? ' sel' : '') + (d.active?.task_id === x.taskId ? ' run' : '')} onClick=${e => { if (!e.target.closest('.chk')) choose(x); }}>
    <button class="chk" aria-label="Done" onClick=${() => act('done', x)}></button>
    <div class="tt"><b>${x.title}</b><span>${dur(x.duration)}${x.recur ? ' · repeats' : ''}${ptsOf(x).length ? ` · ${ptsOf(x).filter(q => q.done).length}/${ptsOf(x).length}` : ''}</span>${ptsOf(x).length > 0 && html`<${Prog} p=${ptsOf(x)}/>`}</div>
    <span class="tm">${d.active?.task_id === x.taskId ? I('play', 18) : when(x.start)}</span></div>`;

  return html`<div class="w">
    <div class="w-top">${show('clock') ? html`<${Clock}/>` : html`<div></div>`}
      ${show('add') && html`<button class="w-plus" aria-label="New chore" onClick=${() => setAdding(true)}>${I('plus', 30, { w: 2.2 })}</button>`}
      ${me && html`<div class="w-score"><${Ring} done=${me.today} all=${me.today + d.today.length}/>${me.streak > 1 && html`<span class="w-streak">${I('bolt', 18)}${me.streak}</span>`}</div>`}
      <div class="w-people">${w.users.map(u => { const s = (d.stats || []).find(x => x.id === u.id);
        return html`<button class=${u.id === uid ? 'on' : ''} onClick=${() => { if (u.id !== uid) { setUid(u.id); setD(null); choose(null); } }}><${Av} u=${u}/>${u.name}${s?.today > 0 && html`<em class="w-cnt">${s.today}</em>`}</button>`; })}</div></div>
    <div class="w-main">
      <div class="w-col">
        ${cur ? html`<div class=${'w-hero' + (isRun ? ' live' : '')}>
            <div class="lab">${label}${cur.location ? ' · ' + cur.location : ''}</div>
            <div class="t">${cur.title}</div>
            ${isRun ? html`<${Timer} since=${d.active.since} planned=${cur.duration}/>` : html`<div class="m">${dur(cur.duration)}${cur.overdue || cur.late ? ' · overdue' : ''}${cur.project ? ' · ' + cur.project : ''}</div>`}
            ${ptsOf(cur).length > 0 && (() => { const P = ptsOf(cur), n = P.filter(q => q.done).length; return html`<div class="w-pts">
              <div class="w-pts-h"><${Prog} p=${P}/><span>${n === P.length ? 'All done' : P.length - n === 1 ? '1 left' : `${n} of ${P.length}`}</span></div>
              ${P.map((q, i) => html`<button class=${'w-pt' + (q.done ? ' tk' : '') + (hit === cur.taskId + ':' + i && q.done ? ' pop' : '')} onClick=${() => tickPoint(cur, i)}><span class="ck">${q.done ? I('check', 22, { w: 3 }) : ''}</span><span>${q.t}</span></button>`)}</div>`; })()}
            <div class="acts">
              ${isRun ? html`<button onClick=${() => act('stop', cur)}>${I('pause', 26, { w: 2.4 })}Pause</button>` : html`<button class="go" onClick=${() => act('start', cur)}>${I('play', 26, { w: 2 })}Start</button>`}
              <button class="ok" onClick=${() => act('done', cur)}>${I('check', 26, { w: 2.6 })}Done</button>
              ${!isTodo && html`<button onClick=${() => act('later', cur)}>${I('forward', 24)}Later</button>`}
            </div>
            ${w.users.length > 1 && show('forWhom') && html`<div class="w-for">${w.users.map(u => html`<button class=${(cur.assignee || uid) === u.id ? 'on' : ''} disabled=${(cur.assignee || uid) === u.id}
              onClick=${async () => { try { await call(`/api/wall/${uid}/assign`, { task: cur.taskId, user: u.id }); choose(null); await load(); } catch { setOff(true); } }}><${Av} u=${u}/>${u.name}</button>`)}</div>`}
            ${pick && !isRun && html`<button class="w-back" onClick=${() => choose(null)}>Back to plan</button>`}
          </div>`
        : html`<div class="w-hero idle"><div class="lab">Now</div><div class="t">All done</div>${d.doneToday.length ? html`<div class="m">${d.doneToday.length} completed today</div>` : ''}</div>`}
        ${show('today') && d.today.length > 0 && html`<div class="w-sec">${I('calendar', 18)}Today<em>${dur(d.today.reduce((a, x) => a + (x.duration || 0), 0))}</em></div>
          <div class="w-list w-line">${d.today.map(x => html`<div class=${'w-row' + (cur && x.taskId === cur.taskId ? ' sel' : '') + (x.start && x.start <= now && x.end > now ? ' now' : '')} onClick=${() => choose(x)}>
            <span class="tm">${x.start ? hm(x.start) : ''}</span><div class="tt"><b>${x.title}</b><span>${x.location || ''}${x.location ? ' · ' : ''}${dur(x.duration)}</span></div></div>`)}</div>`}
        ${show('waiting') && d.waiting.length > 0 && html`<div class="w-sec">${I('clock', 18)}Waiting</div><div class="w-list">${d.waiting.map(x => html`<div class="w-row waiting">
          <button class="chk" disabled></button><div class="tt"><b>${x.title}</b><span>${x.wait_event ? x.wait_event.replace(/_/g, ' ') : ''}${x.wait_until ? ' · ' + hm(x.wait_until) : ''}</span></div>
          <button class="side" onClick=${() => act('ready', x)}>Ready</button></div>`)}</div>`}
        ${show('done') && d.doneToday.length > 0 && html`<div class="w-done">${d.doneToday.slice(0, 10).map(x => html`<span>${I('check', 16, { w: 2.4 })}${x.title}</span>`)}</div>`}
      </div>
      <div class="w-col w-over">
        ${show('todos') && (d.todos || []).length > 0 && html`<div class="w-sec">${I('list', 18)}To-do<em>${d.todos.length}</em></div><div class="w-list">${d.todos.map(x => html`<div class=${'w-row' + (cur && x.taskId === cur.taskId ? ' sel' : '') + (d.active?.task_id === x.taskId ? ' run' : '')} key=${x.taskId} onClick=${e => { if (!e.target.closest('button')) choose(x); }}>
          <button class="chk" aria-label="Done" onClick=${() => act('done', x)}></button>
          <div class="tt"><b>${x.title}</b><span>${[x.due && new Date(x.due + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), ptsOf(x).length && `${ptsOf(x).filter(q => q.done).length}/${ptsOf(x).length}`].filter(Boolean).join(' · ')}</span>${ptsOf(x).length > 0 && html`<${Prog} p=${ptsOf(x)}/>`}</div>
          ${x.people?.length > 1 && html`<span class="w-avs">${x.people.map(id => w.users.find(u => u.id === id)).filter(Boolean).map(u => html`<${Av} u=${u}/>`)}</span>`}
          ${d.active?.task_id !== x.taskId && html`<button class="w-go" aria-label="Start" onClick=${() => startNow(x)}>${I('play', 18, { w: 2 })}</button>`}</div>`)}</div>`}
        ${show('places') && show('placeFilter') && groups.length > 1 && html`<div class="w-fp">${[['', 'All'], ...groups.map(g => [g.p, g.p])].map(([v, l]) => html`<button class=${fp === v ? 'on' : ''} onClick=${() => setFp(v)}>${l}</button>`)}</div>`}
        ${!show('places') ? '' : shownGroups.length ? shownGroups.map(g => html`<div class="w-sec">${I('pin', 18)}${g.p}<em>${g.items.length}</em></div><div class="w-list">${g.items.map(x => html`<${Row} key=${x.taskId} x=${x}/>`)}</div>`)
          : !(d.todos || []).length && html`<div class="w-empty">${I('check', 56, { w: 2.2 })}<div>Nothing open</div></div>`}
      </div>
    </div>
    ${cheer && html`<${Cheer} c=${cheer}/>`}
    ${off && html`<div class="w-off">Offline – retrying</div>`}
    ${adding && html`<${AddSheet} w=${w} uid=${uid} done=${async ok => { setAdding(false); if (ok) await load(); }}/>`}
  </div>`;
}
render(html`<${App}/>`, document.getElementById('app'));
