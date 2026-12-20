// First-run setup: install the app, connect calendars, choose chore hours, enable reminders.
import { html, useState, useEffect, S, api, post, patch, load, toast, DN, SwitchN } from './lib.js';
import { I } from './icons.js';

const putSettings = async p => { const s = await api('/api/settings', { method: 'PUT', body: { ...S.state.settings, ...p } }); S.set({ settings: s }); };
const ua = navigator.userAgent, isIos = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), isAndroid = /Android/.test(ua);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;

// how to put the web app on the home screen (or the dock): it then opens like an app, full screen, and can send reminders
const HOW = {
  ios: ['iPhone / iPad', html`<ol class="how"><li>Open this page in <b>Safari</b>.</li><li>Tap <b>Share</b> (the square with the arrow) at the bottom.</li><li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open Smart Calendar from the home screen and continue there. Reminders only work in the installed app.</li></ol>`],
  android: ['Android', html`<ol class="how"><li>Open this page in <b>Chrome</b>.</li><li>Tap the menu <b>⋮</b> at the top right.</li><li>Choose <b>Install app</b> (or <b>Add to Home screen</b>), then <b>Install</b>.</li><li>Open Smart Calendar from the home screen.</li></ol>`],
  desktop: ['Computer', html`<ol class="how"><li><b>Chrome or Edge:</b> click the install icon at the right of the address bar, then <b>Install</b>.</li><li><b>Safari on a Mac:</b> File → <b>Add to Dock</b>.</li></ol>`],
};
function Install() {
  const [, tick] = useState(0), [os, setOs] = useState(isIos ? 'ios' : isAndroid ? 'android' : 'desktop');
  useEffect(() => { const f = () => tick(x => x + 1); addEventListener('installable', f); return () => removeEventListener('installable', f); }, []);
  if (standalone) return html`<div class="sp-done">${I('check', 16, { w: 2.4 })}<span>Installed.</span></div>`;
  const prompt = window.installPrompt;
  return html`<div>
    ${prompt && html`<button class="pri big" onClick=${async () => { await prompt.prompt(); window.installPrompt = null; tick(x => x + 1); }}>${I('plus', 16)}Install</button>`}
    <${SwitchN} wide opts=${Object.entries(HOW).map(([k, [label]]) => [k, label])} value=${os} set=${setOs}/>
    ${HOW[os][1]}
  </div>`;
}

// the assistant: one step at a time in a card, the steps as dots on a line above (done ones filled), Back and Next below.
// It opens on the first step not done yet (after signing in with Google it comes back here and goes on).
export default function SetupView() {
  const st = S.state, s = st.settings, accs = st.accounts;
  useEffect(() => { load(['accounts']); }, []);
  const g = accs.filter(a => a.kind === 'google'), cals = g.flatMap(a => a.calendars), plan = cals.find(c => c.is_plan);
  const [ics, setIcs] = useState(''), [busy, setBusy] = useState(false), [push, setPush] = useState('');
  useEffect(() => { (async () => { try { const r = await navigator.serviceWorker?.ready; setPush((await r?.pushManager?.getSubscription()) ? 'on' : ''); } catch {} })(); }, []);
  const run = async (fn, msg) => { setBusy(true); try { await fn(); await load(['accounts', 'plan']); if (msg) toast(msg); } catch (e) { toast(e.message); } finally { setBusy(false); } };
  const enablePush = async () => {
    try {
      if (await Notification.requestPermission() !== 'granted') return;
      const reg = await navigator.serviceWorker.ready, key = st.vapid.replace(/-/g, '+').replace(/_/g, '/'), raw = atob(key + '='.repeat((4 - key.length % 4) % 4));
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from([...raw].map(c => c.charCodeAt(0))) });
      await post('/api/push/subscribe', sub.toJSON()); setPush('on');
    } catch (e) { toast(e.message); }
  };
  const ev = [['18:30', '21:30']], we = [['10:00', '19:00']];
  const PRESETS = [['Evenings & Weekends', { 0: we, 1: ev, 2: ev, 3: ev, 4: ev, 5: ev, 6: we }], ['Weekends', { 0: we, 6: we }], ['Evenings', { 1: ev, 2: ev, 3: ev, 4: ev, 5: ev }]];
  const curPreset = PRESETS.find(([, h]) => JSON.stringify(h) === JSON.stringify(Object.fromEntries(Object.entries(s.hours.personal || {}).filter(([, v]) => v))))?.[0];

  const steps = [
    { k: 'install', icon: 'download', title: 'Install the App', done: !!standalone, body: html`<${Install}/>` },
    { k: 'google', icon: 'calendar', title: 'Google Calendar', done: g.length > 0, body:
      !st.google ? html`<p class="hint">${st.me.is_admin ? html`Not configured. <a href="#/admin/server">Set up</a>` : 'Not configured by the administrator yet.'}</p>`
      : g.length ? html`<div class="sp-done">${I('check', 16, { w: 2.4 })}<span>${g.map(a => a.label).join(', ')}</span></div>`
      : html`<button class="pri big" onClick=${() => { location.href = '/api/google/connect'; }}>Sign in with Google</button>
        <p class="hint">If Google shows “unverified app”, choose Advanced, then Continue.</p>` },
    g.length > 0 && { k: 'cals', icon: 'block', title: 'Calendars That Block Time', done: cals.some(c => c.use_busy), body: html`
      <div class="sp-cals">${cals.filter(c => !c.is_plan).map(c => html`<label class="calrow"><input type="checkbox" class="sq" checked=${!!c.use_busy} onChange=${e => run(() => patch('/api/calendars/' + c.id, { use_busy: e.target.checked }))}/><span class="sw" style=${{ background: c.color || '#999' }}></span><span class="nm">${c.name}</span></label>`)}</div>
      ${plan && html`<p class="hint">Planned tasks appear in “${plan.name}”.${isIos || /Mac/.test(navigator.userAgent) ? html` <a href="https://calendar.google.com/calendar/syncselect" target="_blank" rel="noopener">Show in Apple Calendar</a>` : ''}</p>`}
      <div class="formrow"><input type="url" placeholder="Outlook / Exchange ICS link (optional)" value=${ics} onInput=${e => setIcs(e.target.value)}/>
        <button disabled=${!ics || busy} onClick=${() => run(async () => { const r = await post('/api/accounts/ics', { label: 'Work', url: ics }); if (r.status !== 'ok') throw new Error(r.error); setIcs(''); }, 'Added')}>Add</button></div>` },
    { k: 'chores', icon: 'clock', title: 'Time for Chores', done: !!curPreset, body: html`
      <${SwitchN} wide opts=${PRESETS.map(([name]) => [name, name])} value=${curPreset} set=${name => run(() => putSettings({ hours: { ...s.hours, personal: PRESETS.find(p => p[0] === name)[1] } }))}/>
      ${!curPreset && html`<p class="hint">Custom – see Settings.</p>`}` },
    { k: 'push', icon: 'bell', title: 'Reminders', done: push === 'on', body:
      push === 'on' ? html`<div class="sp-done">${I('check', 16, { w: 2.4 })}<span>On</span></div>` : isIos && !standalone ? html`<p class="hint">Install the app first (step 1), then turn reminders on there.</p>`
      : !window.isSecureContext ? html`<p class="hint">Requires HTTPS.</p>`
      : html`<button class="pri big" onClick=${enablePush}>${I('bell', 16)}Turn On</button>` },
  ].filter(Boolean);
  // the step shown is kept by its name: the calendars step comes and goes with a Google account
  const [at, setAt] = useState(() => (steps.find(x => !x.done) || steps[steps.length - 1]).k), [dir, setDir] = useState(1);
  const i = Math.max(0, steps.findIndex(x => x.k === at)), cur = steps[i], last = i === steps.length - 1, nDone = steps.filter(x => x.done).length;
  const goTo = k => { if (k === i) return; setDir(k > i ? 1 : -1); setAt(steps[k].k); };
  const finish = async () => { await putSettings({ onboarded: true }); location.hash = '#/now'; };

  return html`<div class="set setup">
    <div class="sp-prog" style=${{ '--n': steps.length, '--i': i, '--d': nDone }}>
      <i class="sp-line"><b style=${{ transform: `scaleX(${steps.length > 1 ? i / (steps.length - 1) : 1})` }}></b></i>
      ${steps.map((x, k) => html`<button type="button" class=${'sp-dot' + (x.done ? ' done' : '') + (k === i ? ' on' : '')} title=${x.title} aria-label=${x.title} aria-current=${k === i ? 'step' : null} onClick=${() => goTo(k)}>
        ${x.done ? I('check', 13, { w: 2.6 }) : html`<span class="mono">${k + 1}</span>`}</button>`)}
    </div>
    <section class=${'glass sp-card ' + (dir > 0 ? 'fwd' : 'back')} key=${cur.k}>
      <div class="chead"><span class="tile">${I(cur.icon, 16)}</span><span class="eyebrow">Step ${i + 1} of ${steps.length}</span><span class="aside">${cur.done ? 'Done' : ''}</span></div>
      <div class="sp-title">${cur.title}</div>
      <div class="sp-body">${cur.body}</div>
    </section>
    <div class="sp-nav">
      ${i > 0 ? html`<button onClick=${() => goTo(i - 1)}>${I('left', 15)}Back</button>` : html`<span></span>`}
      <span class="sp-count mono">${nDone} / ${steps.length}</span>
      <span class="sp-r">${!last && html`<button class="ghost" onClick=${finish}>${g.length ? 'Done' : 'Skip'}</button>`}
        ${last ? html`<button class="pri" onClick=${finish}>${g.length ? 'Done' : 'Skip'}</button>` : html`<button class="pri" onClick=${() => goTo(i + 1)}>Next${I('right', 15)}</button>`}</span>
    </div>
  </div>`;
}
