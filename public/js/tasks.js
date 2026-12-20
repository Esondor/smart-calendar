import { html, useState, useEffect, useRef, S, post, load, toast, startOfDay, addDays, when, dh, hm, Avatar, projectById, recurText, PRI, SH, fromIso, priColor, isAppt, SwitchN, Wheel, Dial, Checklist } from './lib.js';
import { openTask } from './taskedit.js';
import { I } from './icons.js';
import { Count } from './ui.js';

const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
// a flexible appointment written to its own calendar shows that calendar's color
const calColor = id => id ? S.state.accounts.flatMap(a => a.calendars || []).find(c => c.id === +id)?.color || null : null;
export const isLeaf = t => !['chapter', 'section'].includes(t.meta?.level);

// whole-project progress by planned time (done + time spent of what is open), the projected end and the target
export function projectProgress(p) {
  const st = S.state, L = st.tasks.filter(t => t.project_id === p.id && isLeaf(t));
  const am = p.arch?.m || 0, an = p.arch?.n || 0, open = L.filter(t => t.status !== 'done');
  const tot = (L.reduce((a, t) => a + (t.duration || 0), 0) + am) || 1;
  const dn = am + L.filter(t => t.status === 'done').reduce((a, t) => a + (t.duration || 0), 0) + open.reduce((a, t) => a + Math.min(t.spent || 0, t.duration || 0), 0);
  const end = st.plan?.projectEnds?.[p.id] || null, tgt = p.target_date ? fromIso(p.target_date) : null;
  return { n: L.length, pct: L.length ? Math.round(100 * dn / tot) : 0, done: L.length - open.length + an, total: L.length + an, open: open.length,
    left: open.reduce((a, t) => a + (t.sched?.remaining ?? Math.max(0, (t.duration || 0) - (t.spent || 0))), 0),
    late: open.filter(t => t.sched?.late).length, end, tgt, behind: !!(end && tgt && end > tgt + 864e5) };
}

// a check that is seen: the box springs and the title is struck through first, then the row folds away and the change is sent
export function useCheck(done, send, fold = true) {
  const [pend, setPend] = useState(null), [out, setOut] = useState(false), ref = useRef(), alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => { setPend(null); setOut(false); if (ref.current) ref.current.style.height = ''; }, [done]);
  const toggle = async e => {
    e?.stopPropagation(); if (pend != null) return;
    const to = !done, calm = still(); setPend(to);
    if (!calm) { await new Promise(r => setTimeout(r, 420)); const el = ref.current; if (fold && el && alive.current) { el.style.height = el.offsetHeight + 'px'; el.offsetHeight; setOut(true); await new Promise(r => setTimeout(r, 240)); } }
    try { await send(to); } catch (x) { toast(x.message); if (alive.current) { setPend(null); setOut(false); if (ref.current) ref.current.style.height = ''; } }
  };
  return { on: pend ?? done, hit: pend != null, out, ref, toggle };
}

export function TaskRow({ t, showProject = true, i = 0 }) {
  const p = projectById(t.project_id), s = t.sched, done = t.status === 'done';
  const c = useCheck(done, async to => { await post(`/api/tasks/${t.id}/done`, { period: s?.period ?? t.period ?? 0, done: to }); await load(['tasks', 'plan']); });
  const dl = t.deadline ? fromIso(t.deadline) : null, on = c.on;
  return html`<div ref=${c.ref} class=${'trow' + (on ? ' done' : '') + (c.hit ? ' hit' : '') + (c.out ? ' out' : '')} style=${{ '--i': Math.min(i, 14) }} onClick=${() => openTask(t.id)}>
    <input type="checkbox" checked=${on} onClick=${c.toggle} aria-label="Done"/>
    <span class="tt">${!on && !(p && (p.meta?.ordered ?? p.kind === 'outline')) ? html`<span class="flag" style=${{ background: priColor(s?.pri ?? t.priority) }} title=${PRI[Math.round(s?.pri ?? t.priority)]}></span>` : ''}<span class="tx">${t.title}</span>${t.recur ? html`<small title=${recurText(t.recur)}>${I('repeat', 13)}</small>` : ''}</span>
    <span class="tchips">${isAppt(t.meta) ? html`<span class="kind" title="Appointment">${I('flex', 13)}</span>` : ''}
      ${dl && html`<span class=${'chip' + (s?.late ? ' late' : dl < addDays(startOfDay(Date.now()), 2) ? ' warn' : '')}>${s?.late ? 'At risk · ' : ''}Due ${SH(dl)}${t.meta?.due && new Date(+t.meta.due).toLocaleDateString('sv') === t.deadline ? ', ' + hm(+t.meta.due) : ''}</span>`}
      ${(s?.user || t.assignee_id) && html`<${Avatar} id=${s?.user || t.assignee_id}/>`}</span>
    <span class="tproj">${showProject && p && html`<span class="flag" style=${{ background: calColor(t.meta?.calendarId) || p.color }}></span><span>${p.name}</span>`}</span>
    <span class="tdur">${dh(s?.remaining && s.remaining < t.duration ? s.remaining : t.duration)}</span>
    <span class=${'when' + (s?.late ? ' late' : '')}>${done ? (t.done_at ? SH(t.done_at) : '') : !t.auto ? 'To-do' : s?.first ? when(s.first) : '–'}</span>
    ${!done && t.points?.length ? html`<div class="trow-subs" onClick=${e => e.stopPropagation()}><${Checklist} t=${{ ...t, period: s?.period ?? t.period }} open=${(s?.first && s.first < addDays(startOfDay(Date.now()), 1)) || t.points.some(x => x.done)}/></div>` : ''}</div>`;
}

const GROUPS = [['Overdue', 'warn', 'late'], ['Today', 'sun'], ['Tomorrow', 'forward'], ['This Week', 'calendar'], ['Later', 'clock'], ['To-do', 'list'], ['Completed', 'check', 'fin']];

export default function TasksView() {
  const st = S.state;
  const [mine, setMine] = useState(true), [q, setQ] = useState(''), [pid, setPid] = useState(''), [showDone, setShowDone] = useState(false);
  let L = st.tasks.filter(isLeaf);
  if (mine) L = L.filter(t => (t.sched?.user ?? t.assignee_id ?? t.created_by) === st.me.id || (t.recur && t.assign_mode === 'rotate' && t.sched?.user === st.me.id));
  if (pid) L = L.filter(t => t.project_id === +pid);
  if (q) { const r = q.toLowerCase(); L = L.filter(t => t.title.toLowerCase().includes(r) || t.notes.toLowerCase().includes(r)); }
  const t0 = startOfDay(Date.now()), t1 = addDays(t0, 1), t2 = addDays(t0, 2), wEnd = addDays(t0, 7 - ((new Date().getDay() + 6) % 7));
  const G = GROUPS.map(() => []);
  for (const t of L) {
    if (t.status === 'done') { G[6].push(t); continue; }
    const f = t.sched?.first;
    // overdue = its own deadline has passed (or a chore round was missed); planned after a target is only shown red in place,
    // so ordered projects keep their order
    if ((t.deadline && fromIso(t.deadline) < t0) || t.sched?.overdue) G[0].push(t);
    else if (!t.auto || !f) G[5].push(t);
    else if (f < t1) G[1].push(t); else if (f < t2) G[2].push(t); else if (f < wEnd) G[3].push(t); else G[4].push(t);
  }
  G.forEach(g => g.sort((a, b) => (a.sched?.first || Infinity) - (b.sched?.first || Infinity) || a.priority - b.priority));
  G[6].sort((a, b) => (b.done_at || 0) - (a.done_at || 0));
  const left = g => g.reduce((a, t) => a + (t.sched?.remaining ?? t.duration), 0);
  const open = L.filter(t => t.status !== 'done'), doneToday = G[6].filter(t => (t.done_at || 0) >= t0).length;
  const todayN = G[0].length + G[1].length, dayPct = todayN + doneToday ? Math.round(100 * doneToday / (todayN + doneToday)) : 0;
  const jump = i => document.getElementById('tg-' + i)?.scrollIntoView({ behavior: still() ? 'auto' : 'smooth', block: 'start' });
  const stat = (i, label, n) => html`<button class=${'tstat' + (i === 0 && n ? ' late' : '')} disabled=${!n} onClick=${() => jump(i)}><span class="num"><${Count} v=${n}/></span><span class="eyebrow dim">${label}</span></button>`;
  const swh = 38;   // as tall as Mine / Everyone beside it
  return html`<div class="list">
    <aside class="tside">
      <section class="glass tsum">
        <div class="chead"><span class="tile">${I('list', 16)}</span><span class="eyebrow">Open</span><span class="aside">${dh(left(open))}</span></div>
        <div class="tbig"><span class="num"><${Count} v=${open.length}/><small>${open.length === 1 ? 'task' : 'tasks'}</small></span>
          <span class="tday"><span class="mono">${doneToday} / ${todayN + doneToday}</span><span class="bar"><i style=${{ width: dayPct + '%' }}></i></span></span></div>
        <div class="tstats">${stat(0, 'Late', G[0].length)}${stat(1, 'Today', G[1].length)}${stat(3, 'Week', G[2].length + G[3].length)}${stat(5, 'To-do', G[5].length)}</div>
      </section>
      <section class="glass filters">
        <${SwitchN} wide opts=${[[true, 'Mine'], [false, 'Everyone']]} value=${!!mine} set=${setMine}/>
        <${Dial} rows=${1} h=${swh} cls="one" opts=${[['', 'All Projects'], ...st.projects.filter(p => !p.archived).map(p => [String(p.id), p.name, p.color])]} value=${String(pid || '')} set=${setPid}/>
        <input class="tsearch" type="search" placeholder="Search" value=${q} onInput=${e => setQ(e.target.value)}/>
      </section>
    </aside>
    <div class="tmain">
      ${G.map((items, i) => { const [name, ic, cls] = GROUPS[i]; if (!items.length || (i === 6 && !showDone)) return '';
        return html`<section class=${'glass tcard' + (cls ? ' ' + cls : '')} id=${'tg-' + i} key=${name}>
          <div class="chead"><span class="tile">${I(ic, 16)}</span><span class="eyebrow">${name}</span><span class="aside">${i === 6 ? `${items.length} done` : `${items.length} open · ${dh(left(items))}`}</span></div>
          <div class="tgroup">${items.slice(0, i === 4 ? 60 : 300).map((t, k) => html`<${TaskRow} t=${t} i=${k} key=${t.id}/>`)}</div>
          ${i === 4 && items.length > 60 ? html`<div class="tmore mono">+${items.length - 60}</div>` : ''}</section>`; })}
      ${G[6].length > 0 && html`<div class="tfoot"><button class=${showDone ? 'on' : ''} onClick=${() => setShowDone(!showDone)}>${I('check', 15)}${showDone ? 'Hide Completed' : 'Show Completed'}</button></div>`}
      ${!L.length && html`<div class="glass tcard tnone"><div class="empty">No Tasks</div></div>`}
    </div>
  </div>`;
}
