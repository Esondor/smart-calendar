import { html, useState, useEffect, useRef, S, api, post, patch, del, load, toast, undoToast, deleteTask, openModal, confirmDialog, when, dh, Avatar, recurText, SH, fromIso, go, InviteBox, priColor, People, peopleOf, pickPeople, projectById, Checklist, SwitchN } from './lib.js';
import { openTask } from './taskedit.js';
import { findTime } from './bookings.js';
import { I } from './icons.js';
import OutlineView from './outline.js';
import ProjectFocus from './pfocus.js';
import OrderView from './order.js';
import { TeamButton } from './team.js';
import { isLeaf, projectProgress, useCheck } from './tasks.js';
import { Count } from './ui.js';

const COLORS = ['#1971c2', '#0f5f5c', '#c2255c', '#e8590c', '#7048e8', '#2b8a3e', '#e67700', '#0c8599', '#868e96'];

export const writableCals = () => S.state.accounts.filter(a => a.kind === 'google').flatMap(a => a.calendars.filter(c => c.writable));
// project → calendar (per user); shared = every member writes into the same Google calendar
export async function setProjectCalendar(p, cal, shared, name) {
  const r = await post(`/api/projects/${p.id}/calendar`, { calendar: cal || null, shared: !!shared, name: name || p.name });
  S.set({ settings: r.settings });
  if (r.missing?.length) toast(`${r.missing.join(', ')}: connect Google to share`, 5000);
  load(['accounts', 'projects', 'plan']);
  return r;
}
export function CalendarSelect({ value, onChange, name }) {
  const cals = writableCals(), def = S.state.settings?.plan?.calendarId;
  return html`<select value=${value} onChange=${e => onChange(e.target.value)}>
    <option value="">${(cals.find(c => c.id === def) || {}).name || 'Plan calendar'}</option>
    ${cals.filter(c => c.id !== def).map(c => html`<option value=${c.id}>${c.name}</option>`)}
    <option value="new">New Calendar “${name}”</option></select>`;
}
export async function projectSettings(p) {
  const r = await openModal(close => { const B = () => {
    const [f, setF] = useState(p ? { ...p, columns: p.columns.join(', '), wall: p.meta?.wall ?? (p.places || []).length > 0, ordered: p.meta?.ordered ?? p.kind === 'outline', places: (p.places || []).join(', '), levels: (p.meta?.levels || []).join(', '), cal: String(S.state.settings?.plan?.projectCalendars?.[p.id] || ''), shared: !!p.meta?.sharedCal } : { name: '', color: '#1971c2', kind: 'board', schedule: 'personal', columns: 'To do, In progress, Done', target_date: '', wall: true, ordered: false });
    const set = x => setF(y => ({ ...y, ...x })), sch = Object.keys(S.state.settings?.hours || {});
    return html`<div class="modal sm"><h3>${p ? 'Project' : 'New Project'}</h3>
      <div style="display:grid;gap:10px">
        <input type="text" placeholder="Name" value=${f.name} onInput=${e => set({ name: e.target.value })}/>
        <div class="row">${COLORS.map(c => html`<button type="button" style=${{ background: c, width: '26px', height: '26px', padding: 0, borderRadius: '6px', outline: f.color === c ? '3px solid var(--ink)' : 'none' }} onClick=${() => set({ color: c })}></button>`)}</div>
        ${html`<label class="row"><span class="hint" style="width:110px">Layout</span><${SwitchN} opts=${[['board', 'Board'], ['outline', 'Outline']]} value=${f.kind} set=${v => set({ kind: v })}/></label>`}
        <label class="row"><span class="hint" style="width:110px">Hours</span><${SwitchN} opts=${sch.map(n => [n, n.charAt(0).toUpperCase() + n.slice(1)])} value=${f.schedule} set=${v => set({ schedule: v })}/></label>
        <label class="row"><span class="hint" style="width:110px">Columns</span><input type="text" class="grow" value=${f.columns} onInput=${e => set({ columns: e.target.value })}/></label>
        <label class="row"><span class="hint" style="width:110px">Target</span><input type="date" value=${f.target_date || ''} onInput=${e => set({ target_date: e.target.value })}/></label>
        <label class="row"><span class="hint" style="width:110px">Wall display</span><input type="checkbox" checked=${f.wall} onChange=${e => set({ wall: e.target.checked })}/></label>
        ${f.kind === 'outline' && html`<label class="row"><span class="hint" style="width:110px">Levels</span><input type="text" class="grow" placeholder=${p?.meta?.groups ? 'Chapter, Section' : 'Category, Section'} value=${f.levels || ''} onInput=${e => set({ levels: e.target.value })}/></label>`}
        <label class="row"><span class="hint" style="width:110px">Places</span><input type="text" class="grow" placeholder="Keller, Garage, Wohnung" value=${f.places || ''} onInput=${e => set({ places: e.target.value })}/></label>
        ${f.kind !== 'outline' && html`<label class="row"><span class="hint" style="width:110px">Archive done</span><select value=${String(f.archiveAfter ?? p?.meta?.archiveAfter ?? 7)} onChange=${e => set({ archiveAfter: +e.target.value })}>
          <option value="1">After a day</option><option value="7">After a week</option><option value="30">After a month</option><option value="0">Never</option></select></label>`}
        <label class="row"><span class="hint" style="width:110px">Keep order</span><input type="checkbox" checked=${f.ordered} onChange=${e => set({ ordered: e.target.checked })}/></label>
        ${p && writableCals().length > 0 && html`<label class="row"><span class="hint" style="width:110px">Calendar</span><${CalendarSelect} value=${f.cal} name=${f.name || p.name} onChange=${v => set({ cal: v })}/></label>
          ${p.members.length > 1 && f.cal && html`<label class="row"><span class="hint" style="width:110px">Shared</span><input type="checkbox" checked=${f.shared} onChange=${e => set({ shared: e.target.checked })}/></label>`}`}
      </div>
      <div class="acts">${p && html`<button class="danger" style="margin-right:auto" onClick=${() => close({ delete: true })}>${p.owner_id === S.state.me.id ? 'Delete' : 'Leave'}</button>`}
        ${p && html`<button onClick=${() => close({ ...f, archived: !p.archived })}>${p.archived ? 'Unarchive' : 'Archive'}</button>`}
        <button onClick=${() => close(null)}>Cancel</button><button class="pri" onClick=${() => close(f)}>${p ? 'Save' : 'Create'}</button></div></div>`; }; return html`<${B}/>`; });
  if (!r) return;
  try {
    if (r.delete) { if (!(await confirmDialog(p.owner_id === S.state.me.id ? `Delete “${p.name}” with all its tasks for everyone?` : `Leave “${p.name}”?`, 'Yes', true))) return; await del('/api/projects/' + p.id); go('#/tasks'); }
    else {
      const body = { name: r.name || 'Project', color: r.color, schedule: r.schedule, columns: String(r.columns).split(',').map(x => x.trim()).filter(Boolean), target_date: r.target_date || null, kind: r.kind, meta: { ...(p?.meta || {}), wall: !!r.wall, ordered: !!r.ordered, places: String(r.places || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 12), levels: String(r.levels || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 2), archiveAfter: r.archiveAfter ?? p?.meta?.archiveAfter ?? 7, ...(r.shared ? {} : { sharedCal: undefined }) }, ...('archived' in r ? { archived: r.archived } : {}) };
      const np = p ? await patch('/api/projects/' + p.id, body) : await post('/api/projects', body);
      if (p && (r.cal !== String(S.state.settings?.plan?.projectCalendars?.[p.id] || '') || (r.shared && !p.meta?.sharedCal))) await setProjectCalendar(p, r.cal, r.shared && r.cal, r.name);
      if (!p) go('#/project/' + np.id);
    }
    await load(['projects', 'tasks', 'plan']);
  } catch (e) { toast(e.message); }
}
async function share(p) {
  const u = await openModal(close => { const B = () => { const [v, setV] = useState(''), [n, setN] = useState('');
    const others = S.state.users.filter(x => !p.members.some(m => m.id === x.id));
    return html`<div class="modal sm"><h3>Share “${p.name}”</h3>
      <ul class="feed">${p.members.map(m => html`<li><${Avatar} id=${m.id}/> <span class="grow">${m.name}${m.role === 'owner' ? html` <span class="hint">Owner</span>` : ''}</span>
        ${m.role !== 'owner' && (p.owner_id === S.state.me.id || m.id === S.state.me.id) ? html`<button class="sk" onClick=${() => close({ remove: m.id })}>Remove</button>` : ''}</li>`)}</ul>
      ${others.length ? html`<div class="row" style="margin-top:10px"><select class="grow" value=${v} onChange=${e => setV(e.target.value)}><option value="">Add Person</option>${others.map(o => html`<option value=${o.id}>${o.name} (@${o.username})</option>`)}</select>
        <button class="pri" disabled=${!v} onClick=${() => close({ add: +v })}>Add</button></div>` : ''}
      <div class="row" style="margin-top:10px"><input type="text" class="grow" placeholder="ID" value=${n} onInput=${e => setN(e.target.value)} onKeyDown=${e => e.key === 'Enter' && n.trim() && close({ username: n.trim() })}/>
        <button disabled=${!n.trim()} onClick=${() => close({ username: n.trim() })}>Invite</button></div>
      <div class="cell" style="margin-top:8px;padding:0 2px"><span class="hint grow">Your ID</span><span style="user-select:all">${S.state.me.username}</span></div>
      <div class="box" style="margin:14px 0 0"><${InviteBox} project=${p}/></div>
      <div class="acts"><button onClick=${() => close(null)}>Close</button></div></div>`; }; return html`<${B}/>`; });
  if (!u) return;
  try { if (u.add) await post(`/api/projects/${p.id}/members`, { user_id: u.add }); if (u.username) { const r = await post(`/api/projects/${p.id}/members`, { username: u.username }); if (r.requested) toast('Invitation sent'); } if (u.remove) await del(`/api/projects/${p.id}/members/${u.remove}`); await load(['boot', 'projects', 'tasks', 'plan']); } catch (e) { toast(e.message); }
}

function Card({ t, cols, drag, gap, land }) {
  const s = t.sched, ordered = !!s?.ordered, roundDone = t.recur && (t.occ || []).some(o => o.period === t.period && o.status === 'done');
  const done = t.status === 'done' || roundDone;
  const c = useCheck(done, async to => { await post(`/api/tasks/${t.id}/done`, { period: roundDone ? t.period : (s?.period ?? t.period ?? 0), done: to }); await load(['tasks', 'plan']); }, !t.recur);
  const next = async e => { e.stopPropagation(); const c0 = t.col; await patch('/api/tasks/' + t.id, { col: Math.min(cols - 1, t.col + 1) }); load(['tasks', 'plan']); undoToast('Moved', () => patch('/api/tasks/' + t.id, { col: c0 })); };
  return html`<div ref=${c.ref} data-id=${t.id} class=${'card' + (c.on ? ' done' : '') + (c.hit ? ' hit' : '') + (c.out ? ' out' : '') + (drag.id === t.id ? ' src' : '') + (gap ? ' gap' : '') + (land ? ' land' : '')} draggable="true"
    onDragStart=${e => drag.start(e, t)} onDragEnd=${drag.end} onClick=${() => openTask(t.id)}>
    <div class="ct"><input type="checkbox" checked=${c.on} onClick=${c.toggle} aria-label="Done"/><span class="tx">${t.title}</span>${!ordered && html`<span class="flag" style=${{ background: priColor(t.sched?.pri ?? t.priority) }}></span>`}</div>
    <div class="cm">
      ${t.recur && html`<span class="chip">${I('repeat', 12)}${recurText(t.recur).replace(/^every /, '')}</span>`}
      <span class="chip mono">${dh(t.duration)}</span>
      ${t.deadline && html`<span class=${'chip' + (s?.late ? ' late' : '')}>Due ${SH(fromIso(t.deadline))}</span>`}
      ${roundDone ? html`<span class="chip ok">Done this time</span>` : s?.first ? html`<span class=${'chip' + (s.late ? ' late' : '')}>${when(s.first)}</span>` : t.status !== 'done' && !t.auto ? html`<span class="chip">To-do</span>` : ''}
      <span class="grow"></span>${(s?.user || t.assignee_id || t.meta?.people) && html`<${People} ids=${peopleOf(t)} onClick=${projectById(t.project_id)?.members?.length > 1 ? () => pickPeople(t) : null}/>`}
      ${!t.recur && t.col < cols - 1 && html`<button class="sk" title="Move right" aria-label="Move right" onClick=${next}>${I('right', 14)}</button>`}
    </div><${Checklist} t=${t}/></div>`;
}
// who to show on a shared board: tap the pictures, one or several; everyone selected (the start) is all. Deselecting the
// last one selects everyone again. value: '' (everyone) or ids joined by commas
function PersonFilter({ p, value, set }) {
  if ((p.members || []).length < 2) return null;
  const ids = p.members.map(m => m.id), on = value ? new Set(String(value).split(',').map(Number).filter(x => ids.includes(x))) : new Set(ids);
  const toggle = id => { const n = new Set(on); n.has(id) ? n.delete(id) : n.add(id); set(!n.size || n.size === ids.length ? '' : [...n].join(',')); };
  return html`<div class="pfilter">${p.members.map(m => html`<button class=${on.has(m.id) ? 'on' : ''} title=${m.name} aria-pressed=${on.has(m.id)} onClick=${() => toggle(m.id)}><${Avatar} id=${m.id}/></button>`)}</div>`;
}
const personMatch = (t, f) => { if (!f || f === 'both') return true; const sel = String(f).split(',').map(Number); return peopleOf(t).some(x => sel.includes(x)) || !!(t.recur && t.assign_mode === 'rotate'); };

// whole-project progress (by planned time) and the projected end, against the target date
const day = ms => { const d = new Date(ms); return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]} ${SH(ms)}`; };
function Progress({ p }) {
  const g = projectProgress(p);
  if (!g.n) return null;
  return html`<div class="pprog" title=${`${g.done} of ${g.total} tasks done`}>
    <span class="num"><${Count} v=${g.pct}/><small>%</small></span>
    <div class="bar" role="progressbar" aria-valuenow=${g.pct} aria-valuemin="0" aria-valuemax="100"><i style=${{ width: g.pct + '%' }}></i></div>
    ${g.end ? html`<span class="pend"><span class="eyebrow dim">Ends</span><b class=${'mono' + (g.behind ? ' late' : '')}>${day(g.end)}</b></span>` : g.open === 0 ? html`<span class="pend"><span class="eyebrow dim">Done</span></span>` : ''}
    ${g.tgt && html`<span class="pend"><span class="eyebrow dim">Target</span><b class="mono">${SH(g.tgt)}</b></span>`}</div>`;
}

// the board's archive: a folded last column; drop a card on it (or Archive all in Done) to put it away. Unfolded, a plain
// list of what was archived, newest first; ↺ brings one back to Done. Done tasks go there by themselves too (project setting).
function Archive({ p, tasks, over, setOver, arch, setArch, dragEnd }) {
  const open = !!arch?.open, [list, setList] = useState(null);
  useEffect(() => { if (open) api(`/api/projects/${p.id}/archive`).then(r => setList(Array.isArray(r) ? r : r?.tasks || r?.items || [])).catch(e => toast(e.message)); }, [open, arch?.v, p.id]);
  const drop = async e => {
    e.preventDefault(); dragEnd();
    const t = tasks.find(x => x.id === +e.dataTransfer.getData('text/plain')); if (!t) return;
    try { if (t.status !== 'done') await post(`/api/tasks/${t.id}/done`, { done: true }); await post(`/api/tasks/${t.id}/archive`, { archived: true }); await load(['tasks', 'plan', 'projects']); setArch(a => ({ open: !!a?.open, v: (a?.v || 0) + 1 })); }
    catch (x) { toast(x.message); }
  };
  const restore = async x => { try { await post(`/api/tasks/${x.id}/archive`, { archived: false }); await load(['tasks', 'projects']); setArch(a => ({ ...a, v: a.v + 1 })); } catch (e) { toast(e.message); } };
  return html`<div class=${'colm arch' + (open ? ' open glass' : '') + (over ? ' over' : '')} onDragOver=${e => { e.preventDefault(); setOver(); }} onDragLeave=${e => !e.currentTarget.contains(e.relatedTarget) && setOver(-1)} onDrop=${drop}>
    <div class="chead"><button class="archt" aria-expanded=${open} onClick=${() => setArch(a => ({ open: !a?.open, v: a?.v || 0 }))}><span class="tile sm">${I('download', 14)}</span><span class="eyebrow">Archive</span></button>${open && list && html`<span class="aside">${list.length}</span>`}</div>
    ${open && html`<ul class="alist">${(list || []).map(x => html`<li key=${x.id}><span class="at" onClick=${() => openTask(x.id)}>${x.title}</span><span class="mono dim">${x.done_at ? SH(x.done_at) : ''}</span>
      <button class="icon" title="Back to Done" aria-label="Back to Done" onClick=${() => restore(x)}>${I('repeat', 13)}</button></li>`)}${list && !list.length && html`<li class="dim">Empty</li>`}</ul>`}
  </div>`;
}

export default function ProjectView({ id }) {
  const st = S.state, p = st.projects.find(x => x.id === +id);
  const [feed, setFeed] = useState(null), [arch, setArch] = useState(null);   // arch: { open, v } (v: reload)
  // a card being dragged: { id, h (its height), ci (the column it is over, 'a' the archive), idx (where it would land) }
  const [dz, setDz] = useState(null), [opt, setOpt] = useState(null), [land, setLand] = useState(null), dragId = useRef(null);
  useEffect(() => { if (feed) api('/api/activity?project=' + id).then(setFeed).catch(() => {}); }, [st.tasks]);
  const [view, setView] = useState(() => { try { return localStorage.getItem('pv-' + id) || 'overview'; } catch { return 'overview'; } });
  const [who, setWho0] = useState(() => { try { return localStorage.getItem('pw-' + id) || ''; } catch { return ''; } });
  const setWho = v => { setWho0(v); try { localStorage.setItem('pw-' + id, v); } catch {} };
  useEffect(() => { if (land == null) return; const k = setTimeout(() => setLand(null), 700); return () => clearTimeout(k); }, [land]);
  if (!p) return html`<div class="empty">Project not found.</div>`;
  const pick = v => { setView(v); try { localStorage.setItem('pv-' + id, v); } catch {} };
  const vNow = view === 'overview' ? 'overview' : view === 'order' && p.kind === 'outline' ? 'order' : 'detail';
  const seg = html`<${SwitchN} cls="pvseg" opts=${[['overview', 'Overview'], ['detail', p.kind === 'outline' ? 'Outline' : 'Board'], ...(p.kind === 'outline' ? [['order', 'Order']] : [])]} value=${vNow} set=${pick}/>`;
  const board = vNow === 'detail' && p.kind !== 'outline';
  const tools = html`<div class="ptools">${seg}${vNow !== 'overview' && html`<${Progress} p=${p}/>`}<span class="grow"></span>
    ${board && p.members.length > 1 ? html`<${PersonFilter} p=${p} value=${who} set=${setWho}/>` : p.members.length > 1 ? html`<span class="avs">${p.members.map(m => html`<${Avatar} key=${m.id} id=${m.id}/>`)}</span>` : ''}
    ${p.ext_source === 'vikunja' ? html`<span class="eyebrow dim pext">Vikunja</span>` : ''}
    <span class="pbtns"><${TeamButton} p=${p}/>${p.members.length > 1 && html`<button class="icon" title="Find a Time" aria-label="Find a time" onClick=${() => findTime(p)}>${I('calendar')}</button>`}
      <button class=${'icon' + (feed ? ' on' : '')} title="Activity" aria-label="Activity" aria-pressed=${!!feed} onClick=${async () => setFeed(feed ? null : await api('/api/activity?project=' + id))}>${I('clock')}</button>
      <button class="icon" title="Share" aria-label="Share" onClick=${() => share(p)}>${I('people')}</button>
      <button class="icon" title="Project Settings" aria-label="Project settings" onClick=${() => projectSettings(p)}>${I('gear')}</button></span>
  </div>
  ${feed && html`<section class="glass pfeed"><div class="chead"><span class="tile sm">${I('clock', 14)}</span><span class="eyebrow">Activity</span><span class="aside">${feed.length}</span>
      <button class="icon" title="Close" aria-label="Close" onClick=${() => setFeed(null)}>${I('x', 14)}</button></div>
    <ul class="feed">${feed.map(a => html`<li><time class="mono">${when(a.at)}</time><b>${a.user_name || ''}</b><span>${a.text}</span></li>`)}${!feed.length && html`<li class="dim">Empty</li>`}</ul></section>`}`;
  if (view === 'overview') return html`<div class="pvwrap">${tools}<${ProjectFocus} p=${p}/></div>`;
  if (p.kind === 'outline' && view === 'order') return html`<div class="pvwrap fill">${tools}<${OrderView} p=${p}/></div>`;
  if (p.kind === 'outline') return html`<div class="pvwrap fill">${tools}<${OutlineView} p=${p}/></div>`;

  const tasks = st.tasks.filter(t => t.project_id === p.id && isLeaf(t) && personMatch(t, who)).map(t => opt && t.id === opt.id ? { ...t, col: opt.col, sort: opt.sort } : t);
  const cols = p.columns.length ? p.columns : ['To do', 'Done'];
  const byCol = cols.map((_, i) => tasks.filter(t => (t.status === 'done' && !t.recur ? cols.length - 1 : Math.min(t.col, cols.length - 1)) === i).sort((a, b) => a.sort - b.sort || (a.sched?.first || Infinity) - (b.sched?.first || Infinity)));
  const drag = {
    id: dz?.id,
    start: (e, t) => { e.dataTransfer.setData('text/plain', String(t.id)); e.dataTransfer.effectAllowed = 'move'; dragId.current = t.id;
      const h = e.currentTarget.offsetHeight; setTimeout(() => setDz({ id: t.id, h, ci: -1, idx: -1 }), 0); },
    end: () => { dragId.current = null; setDz(null); },
  };
  // where a card dropped at this height lands among the others of the column (the dragged one left out)
  const slot = (el, y) => { const cards = [...el.querySelectorAll('.cards>.card')].filter(c => +c.dataset.id !== dragId.current);
    const i = cards.findIndex(c => { const r = c.getBoundingClientRect(); return r.top + r.height / 2 > y; }); return i < 0 ? cards.length : i; };
  const over = (e, ci) => { e.preventDefault(); if (dragId.current == null) return; const idx = ci === 'a' ? -1 : slot(e.currentTarget, e.clientY); setDz(d => d && d.ci === ci && d.idx === idx ? d : d && { ...d, ci, idx }); };
  const leave = e => { if (!e.currentTarget.contains(e.relatedTarget)) setDz(d => d && d.ci !== -1 ? { ...d, ci: -1, idx: -1 } : d); };
  const drop = async (e, ci) => {
    e.preventDefault();
    const tid = +e.dataTransfer.getData('text/plain'), t = tasks.find(x => x.id === tid), idx = slot(e.currentTarget, e.clientY); drag.end(); if (!t) return;
    const L = byCol[ci].filter(x => x.id !== tid), before = L[idx], after = L[idx - 1];
    const sort = before && after ? (before.sort + after.sort) / 2 : before ? before.sort - 1 : after ? after.sort + 1 : 0;
    if (t.col === ci && t.sort === sort) return;
    setOpt({ id: tid, col: ci, sort }); setLand(tid);
    try { await patch('/api/tasks/' + tid, { col: ci, sort }); await load(['tasks', 'plan']); if (t.col !== ci) undoToast(`Moved to ${cols[ci]}`, () => patch('/api/tasks/' + tid, { col: t.col, sort: t.sort })); } catch (x) { toast(x.message); }
    setOpt(null);
  };
  return html`<div class="pvwrap fill">${tools}
    <div class=${'board' + (dz ? ' dragging' : '')} style=${{ '--gh': (dz?.h || 0) + 'px' }}>${cols.map((c, ci) => {
      const L = dz ? byCol[ci].filter(x => x.id !== dz.id) : byCol[ci], here = dz && dz.ci === ci, gapId = here ? L[dz.idx]?.id : null, gapEnd = here && dz.idx >= L.length;
      return html`<div class=${'colm glass' + (here ? ' over' : '')} key=${ci} onDragOver=${e => over(e, ci)} onDragLeave=${leave} onDrop=${e => drop(e, ci)}>
      <div class="chead"><span class=${'cdot' + (ci === cols.length - 1 ? ' fin' : '')}></span><span class="eyebrow">${c}</span><span class="aside">${byCol[ci].length}</span>
        ${ci === cols.length - 1 && byCol[ci].some(t => !t.recur) && html`<button class="icon archall" title="Archive all done" aria-label="Archive all done" onClick=${async () => { try { const r = await post(`/api/projects/${p.id}/archive-done`); await load(['tasks', 'projects']); setArch(a => a && { ...a, v: a.v + 1 }); toast(`${r.n} archived`); } catch (x) { toast(x.message); } }}>${I('download', 15)}</button>`}</div>
      <div class=${'cards' + (gapEnd ? ' gapend' : '')}>${byCol[ci].map(t => html`<${Card} key=${t.id} t=${t} cols=${cols.length} drag=${drag} gap=${t.id === gapId} land=${t.id === land}/>`)}</div>
      ${ci < cols.length - 1 && html`<button class="addc" onClick=${() => openTask('new', { project_id: p.id, col: ci })}>${I('plus', 15)}Add</button>`}
    </div>`; })}<${Archive} p=${p} tasks=${tasks} over=${dz?.ci === 'a'} setOver=${v => v === -1 ? setDz(d => d && { ...d, ci: -1, idx: -1 }) : setDz(d => d && d.ci !== 'a' ? { ...d, ci: 'a', idx: -1 } : d)} arch=${arch} setArch=${setArch} dragEnd=${drag.end}/></div>
  </div>`;
}
