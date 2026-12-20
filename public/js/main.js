import { html, render, useState, useEffect, useRef, S, useStore, api, post, load, connectStream, toast, Avatar, openModal, go } from './lib.js';
import NowView, { NowStats } from './now.js';
import CalendarView, { newMenu } from './calendar.js';
import { InboxButton } from './inbox.js';
import TasksView from './tasks.js';
import ProjectView, { projectSettings } from './board.js';
import SettingsView from './settings.js';
import SetupView from './setup.js';
import AdminView from './admin.js';
import ProjectsView from './projects.js';
import { Force2fa } from './settings.js';
import { openTask } from './taskedit.js';
import { I } from './icons.js';
import { FilesButton } from './files.js';
import { passkeysSupported, getPasskey } from './passkey.js';
import { Glide } from './ui.js';

document.documentElement.dataset.theme = 'dark';   // dark only for now (wall display, consistency)
// Chrome (Android, desktop) offers installing the web app: kept for the Install button in the setup assistant
addEventListener('beforeinstallprompt', e => { e.preventDefault(); window.installPrompt = e; dispatchEvent(new Event('installable')); });
addEventListener('appinstalled', () => { window.installPrompt = null; dispatchEvent(new Event('installable')); });
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});

// create an account with an invite (link or code) or the registration password
// + : a task, an appointment (at a time, or planned by Smart Calendar) or a break
function Register({ back }) {
  const code0 = decodeURIComponent((location.hash.match(/^#\/join\/?([^?]*)/) || [])[1] || '');
  const [f, setF] = useState({ code: code0, name: '', username: '', password: '' }), [inv, setInv] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { if (code0) api('/api/auth/invite/' + encodeURIComponent(code0), { noAuth: true }).then(setInv).catch(() => {}); }, []);
  const set = p => setF(x => ({ ...x, ...p }));
  const submit = async e => { e.preventDefault(); setErr(''); setBusy(true);
    try { await api('/api/auth/register', { method: 'POST', body: f, noAuth: true }); history.replaceState(null, '', '#/setup'); start(); } catch (x) { setErr(x.message); setBusy(false); } };
  return html`<div class="login"><form onSubmit=${submit}>
    <h1><img src="/icon.svg" alt=""/>Create Account</h1>
    ${inv?.valid && html`<p class="hint" style="text-align:center;margin:0">${inv.by ? `${inv.by} invited you` : 'Invitation'}${inv.project ? ` to “${inv.project}”` : ''}</p>`}
    ${!(inv?.valid) && html`<input placeholder="Invite code or registration password" value=${f.code} onInput=${e => set({ code: e.target.value })} autocomplete="off" autocapitalize="off"/>`}
    <input placeholder="Name" value=${f.name} onInput=${e => set({ name: e.target.value })} autocomplete="name"/>
    <input placeholder="Username" value=${f.username} onInput=${e => set({ username: e.target.value.toLowerCase() })} autocomplete="username" autocapitalize="off"/>
    <input type="password" placeholder="Password" value=${f.password} onInput=${e => set({ password: e.target.value })} autocomplete="new-password"/>
    <button class="pri" type="submit" disabled=${busy || !f.code || !f.username || !f.password}>Create Account</button>
    <button class="ghost" type="button" style="margin:0" onClick=${back}>Sign In</button>
    ${err && html`<div class="err" style="text-align:center;font-size:14px">${err}</div>`}
  </form></div>`;
}

function Login() {
  const [reg, setReg] = useState(() => /^#\/join/.test(location.hash));
  const [setup, setSetup] = useState(null), [f, setF] = useState({ username: '', password: '', code: '', token: '', name: '' }), [needCode, setNeedCode] = useState(false), [err, setErr] = useState('');
  const [pw, setPw] = useState(!passkeysSupported());
  useEffect(() => { api('/api/setup', { noAuth: true }).then(r => setSetup(r.needed)).catch(() => setSetup(false)); }, []);
  const set = p => setF(x => ({ ...x, ...p }));
  const submit = async e => {
    e.preventDefault(); setErr('');
    try {
      if (setup) await api('/api/setup', { method: 'POST', body: { token: f.token, username: f.username, name: f.name, password: f.password }, noAuth: true });
      else { const r = await api('/api/auth/login', { method: 'POST', body: { username: f.username, password: f.password, code: f.code || undefined }, noAuth: true }); if (r.needCode) return setNeedCode(true); }
      start();
    } catch (x) { setErr(x.message); }
  };
  const passkey = async () => {
    setErr('');
    try {
      const opts = await api('/api/auth/passkey/options', { method: 'POST', body: {}, noAuth: true });
      const credential = await getPasskey(opts);
      await api('/api/auth/passkey/verify', { method: 'POST', body: { flow: opts.flow, credential }, noAuth: true });
      start();
    } catch (x) { if (x.name !== 'NotAllowedError' && x.name !== 'AbortError') setErr(x.message); }
  };
  if (setup === null) return html`<div class="boot"></div>`;
  if (reg && !setup) return html`<${Register} back=${() => { setReg(false); history.replaceState(null, '', '#/now'); }}/>`;
  return html`<div class="login"><form onSubmit=${submit}>
    <h1><img src="/icon.svg" alt=""/>Smart Calendar</h1>
    ${setup ? html`
      <input placeholder="Setup token" value=${f.token} onInput=${e => set({ token: e.target.value })} autocomplete="off"/>
      <input placeholder="Name" value=${f.name} onInput=${e => set({ name: e.target.value })}/>` : ''}
    ${!setup && !pw ? html`
      <button class="pri" type="button" onClick=${passkey}>Sign In with Passkey</button>
      <button class="ghost" type="button" style="margin:0" onClick=${() => setPw(true)}>Use Password</button>` : html`
      <input placeholder="Username" value=${f.username} onInput=${e => set({ username: e.target.value })} autocomplete="username webauthn" autocapitalize="off"/>
      <input type="password" placeholder="Password" value=${f.password} onInput=${e => set({ password: e.target.value })} autocomplete=${setup ? 'new-password' : 'current-password'}/>
      ${needCode && html`<input inputmode="numeric" placeholder="Verification code" value=${f.code} onInput=${e => set({ code: e.target.value })} autocomplete="one-time-code"/>`}
      <button class="pri" type="submit">${setup ? 'Create Account' : 'Sign In'}</button>
      ${!setup && passkeysSupported() && html`<button class="ghost" type="button" style="margin:0" onClick=${() => setPw(false)}>Use Passkey</button>`}`}
    ${!setup && html`<button class="ghost" type="button" style="margin:0" onClick=${() => setReg(true)}>Create Account</button>`}
    ${err && html`<div class="err" style="text-align:center;font-size:14px">${err}</div>`}
  </form></div>`;
}

const NAV = [['now', 'now', 'Now'], ['calendar', 'calendar', 'Calendar'], ['tasks', 'list', 'Tasks']];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// Projects in the top bar: a pill that opens the list (each with its color and open count), New Project, All Projects
function ProjMenu({ page, cur, open: openCount }) {
  const st = S.state, [open, setOpen] = useState(false), ref = useRef();
  const projects = st.projects.filter(p => !p.archived), p = page === 'project' ? projects.find(x => x.id === cur) || st.projects.find(x => x.id === cur) : null;
  useEffect(() => { if (!open) return;
    const out = e => { if (!ref.current?.contains(e.target)) setOpen(false); }, key = e => { if (e.key === 'Escape') setOpen(false); };
    addEventListener('pointerdown', out); addEventListener('keydown', key); addEventListener('hashchange', () => setOpen(false), { once: true });
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', key); }; }, [open]);
  return html`<div class="pmenu" ref=${ref}>
    <a href="#/projects" class=${'tab' + (page === 'project' || page === 'projects' ? ' on' : '') + (open ? ' open' : '')} aria-haspopup="menu" aria-expanded=${open}
      onClick=${e => { e.preventDefault(); setOpen(!open); }}>${p ? html`<span class="dot" style=${{ background: p.color }}></span>` : I('folder', 17)}<span class="lbl">${p ? p.name : 'Projects'}</span>${I('down', 14)}</a>
    ${open && html`<div class="pop glass" role="menu">
      <div class="chead"><span class="eyebrow">Projects</span><span class="aside">${projects.length}</span></div>
      <div class="plist">${projects.map(x => html`<a role="menuitem" href=${'#/project/' + x.id} class=${p && p.id === x.id ? 'on' : ''} onClick=${() => setOpen(false)}>
        <span class="dot" style=${{ background: x.color }}></span><span class="lbl">${x.name}</span>${x.members.length > 1 ? I('people', 14) : ''}<span class="ct">${openCount(x.id) || ''}</span></a>`)}</div>
      <div class="pfoot"><button class="ghost" onClick=${() => { setOpen(false); projectSettings(null); }}>${I('plus', 16)}New Project</button><a href="#/projects" class="all" onClick=${() => setOpen(false)}>All Projects</a></div>
    </div>`}
  </div>`;
}
function Shell() {
  const st = useStore(), r = st.route.replace(/^#\/?/, '').split(/[/?]/);
  const page = r[0] || 'now';
  let view, title;
  if (page === 'calendar') { view = html`<${CalendarView}/>`; title = 'Calendar'; }
  else if (page === 'tasks') { view = html`<${TasksView}/>`; title = 'Tasks'; }
  else if (page === 'project') { const p = st.projects.find(x => x.id === +r[1]); view = html`<${ProjectView} id=${r[1]} key=${r[1]}/>`; title = p ? p.name : 'Project'; }
  else if (page === 'settings') { view = html`<${SettingsView}/>`; title = 'Settings'; }
  else if (page === 'projects') { view = html`<${ProjectsView}/>`; title = 'Projects'; }
  else if (page === 'setup') { view = html`<${SetupView}/>`; title = 'Welcome'; }
  else if (page === 'admin' && st.me.is_admin) { view = html`<${AdminView} key=${st.route}/>`; title = 'Administration'; }
  else { view = html`<${NowView}/>`; title = 'Now'; }
  // a new page: its cards rise one after another (only while this class is on)
  const ck = page + '/' + (r[1] || ''), [enter, setEnter] = useState(true);
  useEffect(() => { document.documentElement.dataset.page = page; setEnter(true); const t = setTimeout(() => setEnter(false), 1200); return () => clearTimeout(t); }, [ck]);
  const open = st.tasks.filter(t => t.status !== 'done' && !['chapter', 'section'].includes(t.meta?.level));
  const openOf = id => open.filter(t => t.project_id === id).length;
  const late = st.tasks.filter(t => t.sched?.late && t.status !== 'done').length;
  const errs = st.accounts.filter(a => a.status !== 'ok').length;
  const d = new Date(), eyebrow = page === 'project' ? 'Project' : page === 'admin' ? 'Server' : `${WD[d.getDay()]} · ${d.getDate()} ${MON[d.getMonth()]}`;
  const project = page === 'project' ? st.projects.find(x => x.id === +r[1]) : null;
  return html`<div class="shell">
    <header class="nav">
      <a class="brand" href="#/now" title="Smart Calendar"><img src="/icon.svg" alt=""/></a>
      <nav class="tabs"><${Glide} item=".tab.on"/>
        ${NAV.map(([k, ic, l]) => html`<a href=${'#/' + k} class=${'tab' + (page === k ? ' on' : '')}>${I(ic, 17)}<span class="lbl">${l}</span>${k === 'tasks' && late ? html`<span class="ct late">${late}</span>` : ''}</a>`)}
        <${ProjMenu} page=${page} cur=${+r[1]} open=${openOf}/>
      </nav>
      <div class="nav-r">
        ${st.me.is_admin && html`<a href="#/admin" class=${'icon' + (page === 'admin' ? ' on' : '')} title="Administration">${I('shield', 19)}</a>`}
        <a href="#/settings" class=${'icon' + (page === 'settings' ? ' on' : '')} title="Settings">${I('gear', 19)}${errs ? html`<i class="badge warn"></i>` : ''}</a>
        <span class="me" title=${st.me.name + (st.sync === 'live' ? '' : ' · Reconnecting')}><${Avatar} id=${st.me.id} size=${30}/><span class=${'sync' + (st.sync !== 'live' ? ' bad' : '')}></span></span>
      </div>
    </header>
    <div class="main">
      <div class="top">
        <div class="ttl"><span class="eyebrow">${eyebrow}</span><h1>${project ? html`<span class="dot" style=${{ background: project.color }}></span>` : ''}${title}</h1></div>
        ${page === 'now' && html`<${NowStats}/>`}
        <div class="r">${page === 'project' && html`<${FilesButton} project=${project}/>`}<${InboxButton}/>${!['settings', 'admin', 'setup'].includes(page) && html`<button class="pri newtask" title="New Task (N)" onClick=${() => newMenu(page === 'project' ? { project_id: +r[1] } : {})}>${I('plus', 20, { w: 2 })}<span class="lbl">New</span></button>`}</div></div>
      <${Pull}/>
      <div class=${'content' + (page === 'calendar' ? ' fixed' : '') + (enter ? ' enter' : '')} data-page=${page}>${view}</div>
    </div>
    <nav class="tabbar"><${Glide}/>${NAV.map(([k, ic, l]) => html`<a href=${'#/' + k} class=${page === k ? 'on' : ''}>${I(ic, 22)}<span>${l}</span></a>`)}
      <a href="#/projects" class=${page === 'project' || page === 'projects' ? 'on' : ''}>${I('folder', 22)}<span>Projects</span></a>
      <a href="#/settings" class=${page === 'settings' || page === 'admin' ? 'on' : ''}>${I('gear', 22)}<span>Settings</span></a></nav>
  </div>`;
}

// pull down at the top of a page: sync calendars and reload
function Pull() {
  const ind = useRef();
  useEffect(() => {
    const main = ind.current.parentElement, el = () => main.querySelector('.content'), MAX = 70;
    let y0 = null, x0 = 0, d = 0, busy = false;
    const show = v => { const n = ind.current; n.style.top = el().offsetTop + 'px'; n.style.opacity = Math.min(1, v / MAX); n.style.transform = `translate(-50%, ${Math.min(v, MAX) - 34}px)`; n.firstChild.style.transform = busy ? '' : `rotate(${v * 5}deg)`; };
    // the calendar itself doesn't move (no rubber band there): only the spinner comes down
    const scrollerOf = t => t.closest('.cscroll, .mscroll, .calbody, .now>section, .ol>section') || el();
    const start = e => {
      if (busy || e.touches.length !== 1 || e.target.closest('.ev, .modalbg, .nav, .tabbar, input, textarea, select')) { y0 = null; return; }
      y0 = scrollerOf(e.target).scrollTop <= 0 ? e.touches[0].clientY : null; x0 = e.touches[0].clientX; d = 0;
    };
    const move = e => { if (y0 == null) return; d = e.touches[0].clientY - y0;
      if (Math.abs(e.touches[0].clientX - x0) > Math.max(12, d)) { y0 = null; show(0); return; }   /* a sideways swipe, not a pull */
      if (d <= 0 || scrollerOf(e.target).scrollTop > 0) { if (d < 0) y0 = null; show(0); return; } show(d * .5); };
    const end = async () => {
      if (y0 == null) return; y0 = null;
      if (d * .5 < MAX) return show(0);
      busy = true; ind.current.classList.add('spin'); show(MAX);
      const t0 = Date.now();
      try { await post('/api/sync'); await load(['projects', 'tasks', 'plan', 'accounts']); } catch (x) { toast(x.message); }
      await new Promise(r => setTimeout(r, Math.max(0, 700 - (Date.now() - t0))));   // long enough to see it spin
      busy = false; ind.current.classList.remove('spin'); ind.current.style.transition = 'opacity .2s, transform .2s'; show(0);
      setTimeout(() => { if (!busy) ind.current.style.transition = ''; }, 250);
    };
    main.addEventListener('touchstart', start, { passive: true }); main.addEventListener('touchmove', move, { passive: true });
    main.addEventListener('touchend', end); main.addEventListener('touchcancel', end);
    return () => { main.removeEventListener('touchstart', start); main.removeEventListener('touchmove', move); main.removeEventListener('touchend', end); main.removeEventListener('touchcancel', end); };
  }, []);
  return html`<div class="ptr" ref=${ind} aria-hidden="true"><i></i></div>`;
}

function App() {
  const st = useStore();
  if (st.me === undefined) return html`<div class="boot">Loading…</div>`;
  if (!st.me) return html`<${Login}/>`;
  if (st.must2fa) return html`<${Force2fa}/>`;
  return html`<${Shell}/>`;
}

// connecting Claude while signed out: back to its consent page once signed in
{ const n = new URLSearchParams(location.search).get('next'); if (n && n.startsWith('/oauth/authorize?')) { sessionStorage.setItem('next', n); history.replaceState(null, '', '/' + location.hash); } }
async function start() {
  try { await load(['boot']); } catch {}
  if (!S.state.me) { S.set({ me: null }); return; }
  if (S.state.must2fa) return;
  const next = sessionStorage.getItem('next'); if (next) { sessionStorage.removeItem('next'); location.replace(next); return; }
  await load(['projects', 'tasks', 'plan', 'accounts', 'requests', 'inbox']);
  connectStream();
  const m = location.hash.match(/^#\/task\/(\d+)/); if (m) { location.hash = '#/tasks'; openTask(+m[1]); }
  // first login: go through the setup assistant
  if (!S.state.settings?.onboarded && !S.state.hasAccounts && !/^#\/setup/.test(location.hash)) location.hash = '#/setup';
  const g = location.hash.match(/google=([^&]+)/);
  if (g) { toast(g[1] === 'ok' ? 'Google Calendar connected' : 'Google: ' + decodeURIComponent(g[1]), 6000); history.replaceState(null, '', '#/setup'); load(['accounts', 'plan']); }
}
const toTop = () => { window.scrollTo(0, 0); document.querySelectorAll('.content, .now>section, .ol>section').forEach(x => x.scrollTo(0, 0)); };
window.addEventListener('hashchange', () => { setTimeout(toTop, 0); const m = location.hash.match(/^#\/task\/(\d+)/); if (m) { location.hash = '#/tasks'; return openTask(+m[1]); } S.set({ route: location.hash }); });
document.addEventListener('keydown', e => {
  if (!S.state.me || e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.querySelector('.modalbg')) return;
  if (e.key === 'n' || e.key === 'q') { e.preventDefault(); openTask('new'); }
  if (e.key === '1') location.hash = '#/now'; if (e.key === '2') location.hash = '#/calendar'; if (e.key === '3') location.hash = '#/tasks';
});
// swipe in from the left edge = back (closes an open sheet first). Browsers with their own back gesture keep theirs.
{
  const own = !(navigator.standalone || matchMedia('(display-mode: standalone)').matches);
  let g = null;
  document.addEventListener('touchstart', e => { g = !own && e.touches.length === 1 && e.touches[0].clientX < 22 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, dy: 0 } : null; }, { passive: true });
  document.addEventListener('touchmove', e => { if (!g) return; g.dx = e.touches[0].clientX - g.x; g.dy = e.touches[0].clientY - g.y;
    const c = document.querySelector('.modalbg .modal') || document.querySelector('.content'); if (c && g.dx > 0 && g.dx > Math.abs(g.dy)) { c.style.transition = 'none'; c.style.transform = `translateX(${g.dx * .4}px)`; } }, { passive: true });
  document.addEventListener('touchend', () => { if (!g) return; const x = g; g = null;
    const m = [...document.querySelectorAll('.modalbg')].pop(), c = m?.querySelector('.modal') || document.querySelector('.content');
    if (c) { c.style.transition = 'transform .18s ease-out'; c.style.transform = ''; }
    if (!(x.dx > 70 && x.dx > 2 * Math.abs(x.dy))) return;
    if (m) m.parentElement.dispatchEvent(new Event('sc-close')); else if (history.length > 1) history.back(); });
}
// the server says when the plan changes (live connection); this only catches a connection that went quiet
let lastPoll = Date.now();
setInterval(() => { if (S.state.me && document.visibilityState === 'visible' && (S.state.sync !== 'live' || Date.now() - lastPoll > 10 * 60000)) { lastPoll = Date.now(); load(['plan']); } }, 60000);
render(html`<${App}/>`, document.getElementById('app'));
start();
