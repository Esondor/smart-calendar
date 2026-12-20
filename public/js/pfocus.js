// Project overview, like the wall display: the task in focus with big buttons on the left, every open task grouped on the right
// (outline: by chapter/category; board: by place if the project has places, otherwise by column). Tap a task to bring it into focus.
import { html, useState, useEffect, useRef, S, post, load, toast, when, dh, hm, startOfDay, addDays, SH, DN, People, peopleOf, pickPeople, Avatar, Checklist } from './lib.js';
import { openTask } from './taskedit.js';
import { I } from './icons.js';
import { PointList, moveDialog, useTick } from './now.js';
import { isLeaf, projectProgress } from './tasks.js';
import { Count } from './ui.js';
import { levelNames } from './outline.js';

const clockTxt = m => `${Math.floor(m / 60)}:${String(Math.floor(m % 60)).padStart(2, '0')}`;
function Timer({ since, used, planned }) {
  useTick(1000); const m = used + (Date.now() - since) / 60000;
  return html`<div class="pf-timer"><span class="num">${clockTxt(m)}</span><div class="bar"><i style=${{ width: Math.min(100, 100 * m / Math.max(1, planned)) + '%' }}></i></div><em class="mono">${dh(planned)}</em></div>`;
}

export default function ProjectFocus({ p }) {
  const st = S.state, plan = st.plan, all = st.tasks.filter(t => t.project_id === p.id);
  const [pick, setPick] = useState(null), idle = useRef(null);
  useEffect(() => () => clearTimeout(idle.current), []);
  const choose = t => { setPick(t ? t.id : null); clearTimeout(idle.current); if (t) idle.current = setTimeout(() => setPick(null), 5 * 60000); };
  const byId = new Map(all.map(t => [t.id, t]));
  const top = t => { let x = t; while (x?.parent_id && byId.get(x.parent_id)) x = byId.get(x.parent_id); return x; };
  const open = all.filter(t => isLeaf(t) && t.status !== 'done' && !['chapter', 'section'].includes(t.meta?.level));
  const done = all.filter(t => isLeaf(t) && t.status === 'done' && !['chapter', 'section'].includes(t.meta?.level)).length;
  const first = t => t.sched?.first || Infinity;
  open.sort((a, b) => first(a) - first(b) || a.grp - b.grp || a.sort - b.sort);
  // a shared project: your own tasks (alone or together) up front, what the others have small at the bottom
  const me = st.me.id, shared = (p.members || []).length > 1;
  const isMine = t => peopleOf(t).includes(me) || (t.recur && t.assign_mode === 'rotate' && (t.sched?.user ?? me) === me);
  const others = shared ? p.members.filter(m => m.id !== me).map(m => ({ m, items: open.filter(t => !isMine(t) && peopleOf(t).includes(m.id)) })).filter(x => x.items.length) : [];
  if (shared) open.splice(0, open.length, ...open.filter(isMine));

  // groups
  const cols = p.columns?.length ? p.columns : ['To do', 'Done'];
  let groups;
  if (p.kind === 'outline') {
    const chs = all.filter(t => !t.parent_id && t.meta?.level === 'chapter').sort((a, b) => a.sort - b.sort);
    groups = chs.map(c => ({ k: c.id, name: (c.meta?.num && !['A', '+'].includes(c.meta.num) ? c.meta.num + ' · ' : '') + (c.meta?.short || c.title), items: open.filter(t => top(t)?.id === c.id) }));
    const rest = open.filter(t => !chs.includes(top(t)));
    if (rest.length) groups.push({ k: 'other', name: 'Other', items: rest });
  } else if (p.places) {
    groups = p.places.map(pl => ({ k: pl, name: pl, icon: 'pin', items: open.filter(t => (t.location || '').toLowerCase() === pl.toLowerCase()) }));
    const rest = open.filter(t => !p.places.some(pl => (t.location || '').toLowerCase() === pl.toLowerCase()));
    if (rest.length) groups.push({ k: 'other', name: 'Other', items: rest });
  } else groups = cols.slice(0, -1).map((c, i) => ({ k: i, name: c, items: open.filter(t => Math.min(t.col, cols.length - 1) === i) }));
  groups = groups.filter(g => g.items.length);

  const runId = plan?.active?.task_id, running = open.find(t => t.id === runId);
  const cur = (pick && open.find(t => t.id === pick)) || running || open.find(t => t.auto && t.sched?.first) || open[0];
  const isRun = cur && runId === cur.id;
  const period = cur ? (cur.sched?.period ?? cur.period ?? 0) : 0;
  const act = async (fn, after) => { try { await fn(); if (after) after(); await load(['tasks', 'plan']); } catch (e) { toast(e.message); } };
  const ctx = cur ? [top(cur) !== cur && (top(cur)?.meta?.short || top(cur)?.title), cur.parent_id && byId.get(cur.parent_id) !== top(cur) && byId.get(cur.parent_id)?.title, cur.location].filter(Boolean).join(' · ') : '';
  const label = !cur ? '' : isRun ? 'In progress' : pick ? 'Selected' : cur.sched?.first ? (cur.sched.first <= Date.now() ? 'Now' : 'Next · ' + when(cur.sched.first)) : 'Open';
  const t0 = startOfDay(Date.now()), t1 = addDays(t0, 1);
  const today = (plan?.blocks || []).filter(b => b.s < t1 && b.e > t0 && plan.units[b.key]?.project_id === p.id);
  const [L1] = levelNames(p);

  const g = projectProgress(p), dayTxt = ms => `${DN[new Date(ms).getDay()]} ${SH(ms)}`;
  const row = t => html`<div key=${t.id} class=${'pf-row' + (cur && t.id === cur.id ? ' sel' : '') + (t.id === runId ? ' run' : '') + (t.sched?.late ? ' late' : '')} onClick=${e => { if (!e.target.closest('.chk')) choose(t); }}>
    <button class="chk" aria-label="Done" onClick=${() => act(() => post(`/api/tasks/${t.id}/done`, { period: t.sched?.period ?? t.period ?? 0 }))}></button>
    <div class="tt"><b>${t.title}</b><span>${t.auto ? dh(t.duration) : 'To-do'}${t.recur ? ' · repeats' : ''}</span><${Checklist} t=${t}/></div>
    ${shared && html`<${People} ids=${peopleOf(t)} onClick=${() => pickPeople(t)}/>`}
    <span class="tm mono">${t.id === runId ? I('play', 16) : t.sched?.first ? when(t.sched.first) : ''}</span></div>`;

  return html`<div class="pf">
    <div class="pf-col">
      ${g.n > 0 && html`<section class="glass pf-stats">
        <div class="chead"><span class="tile" style=${{ '--c': p.color }}>${I(p.kind === 'outline' ? 'book' : 'board', 16)}</span><span class="eyebrow">Progress</span><span class="aside">${g.tgt ? `Target ${dayTxt(g.tgt)}` : `${g.done} / ${g.total}`}</span></div>
        <div class="pf-nums">
          <div><span class="num big"><${Count} v=${g.pct}/><small>%</small></span></div>
          <div><span class="num"><${Count} v=${g.open}/></span><span class="eyebrow dim">Open</span></div>
          <div><span class="num"><${Count} v=${g.left / 60} f=${x => x < 10 ? x.toFixed(1) : Math.round(x)}/><small>h</small></span><span class="eyebrow dim">Left</span></div>
          <div><span class=${'num' + (g.behind ? ' late' : '')}>${g.end ? dayTxt(g.end) : '–'}</span><span class="eyebrow dim">Ends</span></div>
        </div>
        <div class="bar"><i style=${{ width: g.pct + '%' }}></i></div>
      </section>`}
      ${cur ? html`<section class=${'glass pf-hero' + (isRun ? ' live' : '')}>
          <div class="chead"><span class="tile">${I(isRun ? 'play' : 'now', 16)}</span><span class="eyebrow">${label}</span>${ctx && html`<span class="aside ctx">${ctx}</span>`}</div>
          <div class="t" onClick=${() => openTask(cur.id)}>${cur.title}</div>
          ${isRun ? html`<${Timer} since=${plan.active.since} used=${cur.spent || 0} planned=${cur.duration}/>` : html`<div class="m mono">${dh(cur.duration)}${cur.sched?.late ? ' · after deadline' : ''}</div>`}
          <${PointList} u=${{ taskId: cur.id, period, points: cur.points }} big/>
          <div class="acts">
            ${isRun ? html`<button onClick=${() => act(() => post('/api/timer/stop'))}>${I('pause', 22, { w: 2.4 })}Pause</button>` : html`<button class="go" onClick=${() => act(() => post('/api/timer/start', { task: cur.id, period }))}>${I('play', 22, { w: 2 })}Start</button>`}
            <button class="ok" onClick=${() => act(() => post(`/api/tasks/${cur.id}/done`, { period }), () => choose(null))}>${I('check', 22, { w: 2.6 })}Done</button>
            <button onClick=${() => moveDialog({ taskId: cur.id, period, title: cur.title, recur: !!cur.recur })}>${I('forward', 22)}Later</button>
          </div>
          ${pick && !isRun && html`<button class="ghost pf-back" onClick=${() => choose(null)}>${I('left', 15)}Back to plan</button>`}
        </section>` : html`<section class="glass pf-hero idle"><div class="chead"><span class="tile">${I('check', 16)}</span><span class="eyebrow">Project</span></div><div class="t">All done</div></section>`}
      ${today.length > 0 && html`<section class="glass pf-card"><div class="chead"><span class="tile">${I('calendar', 16)}</span><span class="eyebrow">Today</span><span class="aside">${dh(today.reduce((a, b) => a + (b.e - b.s) / 60000, 0))}</span></div>
        <div class="pf-list">${today.map(b => { const u = plan.units[b.key];
        return html`<div class=${'pf-row tday' + (cur && u.taskId === cur.id ? ' sel' : '')} onClick=${() => choose(byId.get(u.taskId))}><span class="tm0 mono">${hm(b.s)}</span><div class="tt"><b>${u.title}</b><span>${dh((b.e - b.s) / 60000)}${b.parts > 1 ? ` · ${b.part}/${b.parts}` : ''}</span></div></div>`; })}</div></section>`}
    </div>
    <div class="pf-col">
      ${groups.length ? groups.map(g => html`<section class="glass pf-card" key=${g.k}><div class="chead"><span class="tile">${I(g.icon || (p.kind === 'outline' ? 'book' : 'list'), 16)}</span><span class="eyebrow">${g.name}</span><span class="aside">${g.items.length}</span></div>
        <div class="pf-list">${g.items.map(row)}</div></section>`)
      : html`<section class="glass pf-card"><div class="empty">${shared ? 'Nothing open for you.' : 'Nothing open in this project.'}</div></section>`}
      ${others.map(({ m, items }) => html`<section class="glass pf-card pf-others"><div class="chead"><${Avatar} id=${m.id} size=${24}/><span class="eyebrow">${m.name}</span><span class="aside">${items.length}</span></div>
        <ul>${items.slice(0, 8).map(t => html`<li onClick=${() => openTask(t.id)}><span class="grow">${t.title}</span><span class="tm mono">${t.sched?.first ? when(t.sched.first) : ''}</span></li>`)}${items.length > 8 ? html`<li class="dim">+${items.length - 8}</li>` : ''}</ul></section>`)}
    </div>
  </div>`;
}
