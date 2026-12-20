// Admin panel: server setup, users + roles, access policy, IP bans, audit log, system log, status.
import { html, useState, useEffect, useRef, S, api, post, patch, del, load, toast, confirmDialog, openModal, when, Avatar , copyText, CopyRow, dh, SwitchN } from './lib.js';
import { I } from './icons.js';
import { Count } from './ui.js';

const TABS = [['overview', 'Overview'], ['users', 'Users'], ['displays', 'Displays'], ['access', 'Security'], ['server', 'Server'], ['audit', 'Audit Log'], ['logs', 'System Log']];
const ago = ms => { if (!ms) return '–'; const s = (Date.now() - ms) / 1000; return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };
const bytes = n => n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.round(n / 1e3) + ' kB';
const dur = ms => { const h = Math.floor(ms / 3600e3); return h > 48 ? `${Math.floor(h / 24)} days` : `${h} h ${Math.floor(ms / 60000) % 60} min`; };
const ask = (title, fields) => openModal(close => { const B = () => { const [v, setV] = useState(Object.fromEntries(fields.map(f => [f.k, f.v ?? '']))); return html`<div class="modal sm"><h3>${title}</h3>
  ${fields.map(f => html`<label style="display:block;margin:6px 0"><span class="hint">${f.l}</span><input style="width:100%" type=${f.t || 'text'} autocomplete="off" value=${v[f.k]} onInput=${e => setV({ ...v, [f.k]: e.target.value })}/></label>`)}
  <div class="acts"><button onClick=${() => close(null)}>Cancel</button><button class="pri" onClick=${() => close(v)}>OK</button></div></div>`; }; return html`<${B}/>`; });
// a card: icon tile, mono label, something small on the right, then its rows
const Card = ({ icon, t, aside, cls = '', children }) => html`<section class=${'glass card ' + cls}><div class="chead"><span class="tile">${I(icon, 16)}</span><span class="eyebrow">${t}</span>${aside && html`<span class="aside">${aside}</span>`}</div>${children}</section>`;
// a number field with its unit after it: every one has the same width and right edge
const qty = (input, unit) => html`<span class="qty">${input}${unit ? html`<i>${unit}</i>` : ''}</span>`;
const act = async (fn, msg, reload) => { try { const r = await fn(); if (msg) toast(msg); reload && reload(); return r; } catch (e) { toast(e.message); } };

// daily copy of the whole database into the backups folder
function Backups() {
  const [b, setB] = useState(null), [busy, setBusy] = useState(false);
  useEffect(() => { api('/api/admin/backups').then(setB).catch(() => {}); }, []);
  if (!b) return null;
  const set = async (body, e) => { try { setB(await api('/api/admin/backups', { method: 'PUT', body })); toast('Saved'); } catch (x) { toast(x.message); if (e) e.target.value = b.dir; } };
  const last = b.last, kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB';
  return html`<${Card} icon="folder" t="Backups" aside=${b.files.length ? b.files.length + ' files' : ''}><div class="box">
    <div class="cell"><span>Last backup</span>${last?.error ? html`<span class="chip late" title=${last.error}>Failed</span>` : html`<span class="hint mono">${last ? when(last.at) + ' · ' + kb(last.size) : 'None yet'}</span>`}
      <button class="ghost" disabled=${busy} onClick=${async () => { setBusy(true); try { setB(await post('/api/admin/backups', {})); toast('Backup saved'); } catch (e) { toast(e.message); } finally { setBusy(false); } }}>Back Up Now</button></div>
    <div class="cell stack"><span>Folder</span>${b.dir !== b.def && html`<button class="ghost" onClick=${() => set({ folder: 'backups' })}>Default</button>`}<input type="text" class="mono" value=${b.dir} placeholder=${b.def}
      onChange=${e => set({ folder: e.target.value.trim() || 'backups' }, e)}/></div>
    <div class="cell"><span>Time</span><select value=${b.hour} onChange=${e => set({ hour: +e.target.value })}>${Array.from({ length: 24 }, (_, h) => html`<option value=${h}>${String(h).padStart(2, '0')}:00</option>`)}</select></div>
    <div class="cell"><span>Keep</span><select value=${b.keep} onChange=${e => set({ keep: +e.target.value })}>${[7, 14, 30, 60, 90, 180, 365].concat([7, 14, 30, 60, 90, 180, 365].includes(b.keep) ? [] : [b.keep]).map(d => html`<option value=${d}>${d} days</option>`)}</select></div>
    ${b.files.length > 0 && html`<details class="cell files"><summary><span>${b.files.length} backups</span>${I('right', 15)}</summary>
      <div class="kv">${b.files.map(f => html`<span class="mono">${f.file}</span><span class="mono r">${kb(f.size)}</span>`)}</div></details>`}
  </div></${Card}>`;
}
function Overview({ go }) {
  const [s, setS] = useState(null);
  useEffect(() => { api('/api/admin/status').then(setS).catch(e => toast(e.message)); }, []);
  if (!s) return null;
  const proxyOk = s.socketIp !== s.yourIp || !/^(::ffff:)?(127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(s.yourIp) || !s.forwardedFor;
  const K = (icon, l, v, cls = '', to) => html`<${to ? 'button' : 'div'} class=${'glass kpi ' + cls} onClick=${to ? () => go(to) : null}>
    <div class="chead"><span class="tile sm">${I(icon, 14)}</span><span class="eyebrow dim">${l}</span>${to && I('right', 14)}</div><div class="num"><${Count} v=${v}/></div></${to ? 'button' : 'div'}>`;
  return html`
    <div class="kpis">
      ${K('people', 'Users', s.counts.users)}
      ${K('list', 'Tasks', s.counts.tasks)}
      ${K('warn', 'Errors today', s.errors24h, s.errors24h ? 'late' : 'ok', 'logs')}
      ${K('shield', 'Failed sign-ins', s.failedLogins24h, s.failedLogins24h > 5 ? 'late' : '', 'audit')}
      ${K('block', 'Blocked IPs', s.counts.ip_bans, '', 'access')}
      ${K('bell', 'Push devices', s.counts.push_subs)}
    </div>
    <div class="adm-grid">
    <${Card} icon="gear" t="Server" aside=${s.version}><div class="kv">
      <span>Version</span><span><span class="mono">${s.version}</span> · up <span class="mono">${dur(s.uptime)}</span></span>
      <span>Address</span><span><span class="mono">${s.baseUrl || '–'}</span> ${s.https ? '' : html`<span class="chip warn">HTTP</span>`}</span>
      <span>Google</span><span>${s.google ? 'Active' : html`<a href="#" onClick=${e => { e.preventDefault(); go('server'); }}>Set up</a>`}</span>
      <span>Database</span><span><span class="mono">${bytes(s.dbSize)}</span> · ${s.tz}</span>
      <span>Sync</span><span>Google: this week every ${s.sync.nearSec} s, next ${s.sync.farDays} days every ${s.sync.farSec / 60} min · ICS every ${s.sync.icsSec} s · Vikunja every ${s.sync.vikunjaSec} s</span>
      <span>Your IP</span><span><span class="mono">${s.yourIp}</span> ${proxyOk ? '' : html`<span class="chip late">Proxy address – check TRUST_PROXY</span>`}</span>
    </div></${Card}>
    <${Backups}/>
    <${Card} icon="calendar" t="Connections" aside=${s.accounts.length || ''} cls="wide">
      ${s.accounts.length ? html`<div class="tscroll"><table class="tab">${s.accounts.map(a => html`<tr><td>${a.user}</td><td class="mono">${a.kind}</td><td>${a.label}</td>
        <td>${a.status === 'ok' ? '' : html`<span class="chip late" title=${a.error}>${a.status}</span>`}</td><td class="hint mono r">${ago(a.last_sync)}</td></tr>
        ${a.status !== 'ok' && a.error ? html`<tr class="sub"><td></td><td colspan="4" class="hint err">${a.error}</td></tr>` : ''}`)}</table></div>` : html`<p class="hint none">None</p>`}</${Card}>
    </div>`;
}

function Users() {
  const me = S.state.me, [list, setList] = useState([]), [open, setOpen] = useState(null), [sess, setSess] = useState([]);
  const reload = () => api('/api/admin/users').then(setList).then(() => load(['boot']));
  useEffect(() => { reload(); }, []);
  useEffect(() => { if (open) api(`/api/admin/users/${open}/sessions`).then(setSess); }, [open]);
  const add = async () => { const v = await ask('New User', [{ k: 'username', l: 'Username' }, { k: 'name', l: 'Name' }, { k: 'password', l: 'Password', t: 'password' }]);
    if (v) act(() => post('/api/admin/users', v), 'User created', reload); };
  return html`<${Card} icon="people" t="Users" aside=${html`<button class="pri" onClick=${add}>${I('plus', 15)}Add User</button>`}><div class="tscroll">
    <table class="tab users">
      <tr class="th"><td></td><td>Name</td><td>Role</td><td>2FA</td><td class="r">Last Sign-In</td><td class="r">Sessions</td><td>Calendars</td><td></td></tr>
      ${list.map(u => html`<tr class=${u.disabled ? 'off' : ''}>
        <td class="av"><${Avatar} id=${u.id}/></td>
        <td><b>${u.name}</b> <span class="hint">@${u.username}</span>${u.id === me.id ? html` <span class="hint">· You</span>` : ''}${u.disabled ? html` <span class="chip late">Disabled</span>` : ''}</td>
        <td>${u.is_admin ? 'Administrator' : 'User'}</td>
        <td>${u.totp_on ? html`<span class="tag on">On</span>` : ''}</td><td class="hint mono r">${ago(u.last_login)}</td><td class="mono r">${u.sessions}</td>
        <td class="hint">${(u.accounts || '').split(',').filter(Boolean).map(a => a.split(':')).map(([k, s]) => html`<span class=${'chip' + (s === 'ok' ? '' : ' late')}>${k}</span> `)}</td>
        <td class="r"><button class=${'ghost' + (open === u.id ? ' on' : '')} onClick=${() => setOpen(open === u.id ? null : u.id)}>${open === u.id ? 'Done' : 'Edit'}</button></td></tr>
      ${open === u.id && html`<tr class="sub"><td></td><td colspan="7">
        <div class="row uacts">
          ${u.id !== me.id && html`<button onClick=${() => act(() => patch('/api/admin/users/' + u.id, { is_admin: !u.is_admin }), u.is_admin ? 'Role changed' : 'Role changed', reload)}>${u.is_admin ? 'Make regular user' : 'Make admin'}</button>`}
          <button onClick=${async () => { const v = await ask(`New password for ${u.name}`, [{ k: 'password', l: 'Password', t: 'password' }]); if (v) act(() => post(`/api/admin/users/${u.id}/password`, v), 'Password set', reload); }}>Reset password</button>
          ${u.totp_on ? html`<button onClick=${async () => { if (await confirmDialog(`Reset 2FA for ${u.name}?`)) act(() => post(`/api/admin/users/${u.id}/reset-2fa`), '2FA reset', reload); }}>Reset 2FA</button>` : ''}
          <button onClick=${() => act(() => post(`/api/admin/users/${u.id}/revoke-sessions`), 'Signed out everywhere', () => { reload(); api(`/api/admin/users/${u.id}/sessions`).then(setSess); })}>Sign out everywhere</button>
          ${u.id !== me.id && html`<button onClick=${() => act(() => patch('/api/admin/users/' + u.id, { disabled: !u.disabled }), u.disabled ? 'Enabled' : 'Disabled', reload)}>${u.disabled ? 'Enable' : 'Disable'}</button>
            <button class="danger" onClick=${async () => { if (await confirmDialog(`Delete ${u.name}? Shared projects are kept.`, 'Delete', true)) act(() => del('/api/admin/users/' + u.id), 'Deleted', () => { setOpen(null); reload(); }); }}>Delete</button>`}
        </div>
        ${sess.length ? html`<ul class="usess">${sess.map(x => html`<li><time class="mono">${ago(x.last_seen)}</time><span class="grow">${x.ua?.replace(/\(.*?\)/, '').slice(0, 70) || 'Unknown'}</span><span class="hint mono">${x.ip || ''}</span></li>`)}</ul>` : html`<p class="hint">No active sessions.</p>`}
      </td></tr>`}`)}
    </table></div></${Card}>`;
}

function Access() {
  const [p, setP] = useState(null), [bans, setBans] = useState([]), [allow, setAllow] = useState('');
  const reload = () => { api('/api/admin/policy').then(x => { setP(x); setAllow(x.allowlist.join(', ')); }); api('/api/admin/bans').then(setBans); };
  useEffect(() => { reload(); }, []);
  if (!p) return null;
  const save = q => act(() => api('/api/admin/policy', { method: 'PUT', body: q }), null, reload);
  const num = (k, unit) => qty(html`<input type="number" value=${p[k]} onChange=${e => save({ [k]: +e.target.value })}/>`, unit);
  return html`<div class="adm-grid">
    <${Card} icon="people" t="Sign-In"><div class="box">
      <div class="cell"><span>Session length</span>${num('sessionDays', 'days')}</div>
      <div class="cell"><span>Minimum password length</span>${num('minPassword')}</div>
    </div></${Card}>
    <${Card} icon="plus" t="Registration"><div class="box">
      <div class="cell stack"><span>Registration password</span>
        <button class="ghost" onClick=${() => { const A = 'abcdefghjkmnpqrstuvwxyz23456789'; save({ regPassword: Array.from(crypto.getRandomValues(new Uint8Array(12)), x => A[x % A.length]).join('').replace(/(.{4})(?=.)/g, '$1-') }); }}>New</button>
        ${p.regPassword && html`<button class="pri" onClick=${() => copyText(p.regPassword)}>Copy</button>`}<input type="text" class="mono" placeholder="Off" value=${p.regPassword || ''} onChange=${e => save({ regPassword: e.target.value })}/></div>
      ${p.regPassword && html`<${CopyRow} label="Sign-up link" value=${location.origin + '/#/join'}/>`}
    </div></${Card}>
    <${Card} icon="shield" t="Brute-Force Protection"><div class="box">
      <div class="cell"><span>Failed attempts</span>${num('banAfter')}</div>
      <div class="cell"><span>Within</span>${num('banWindowMin', 'min')}</div>
      <div class="cell"><span>Block for <span class="hint">(0 = permanent)</span></span>${num('banHours', 'h')}</div>
      <div class="cell stack"><span>Never block</span><input type="text" class="mono" placeholder="192.168.178." value=${allow} onInput=${e => setAllow(e.target.value)} onChange=${() => save({ allowlist: allow.split(',').map(x => x.trim()).filter(Boolean) })}/></div>
    </div></${Card}>
    <${Card} icon="block" t="Blocked IPs" aside=${html`<button onClick=${async () => { const v = await ask('Block IP', [{ k: 'ip', l: 'IP address' }, { k: 'hours', l: 'Hours (0 = permanent)', v: '0' }, { k: 'reason', l: 'Reason' }]); if (v) act(() => post('/api/admin/bans', { ...v, hours: +v.hours }), 'Blocked', reload); }}>${I('plus', 15)}Block</button>`}>
      ${bans.length ? html`<div class="tscroll"><table class="tab">${bans.map(b => html`<tr><td class="mono">${b.ip}</td><td class="hint">${b.reason}</td>
        <td class="hint mono">${b.until ? 'until ' + when(b.until) : 'permanent'}</td><td class="hint mono r">${b.hits} requests</td>
        <td class="r"><button class="ghost" onClick=${() => act(() => del('/api/admin/bans/' + encodeURIComponent(b.ip)), 'Unblocked', reload)}>Unblock</button></td></tr>`)}</table></div>`
      : html`<p class="hint none">None</p>`}</${Card}>
    </div>`;
}

function LogTable({ kind }) {
  const [rows, setRows] = useState([]), [f, setF] = useState(''), [more, setMore] = useState(true);
  const url = before => kind === 'audit' ? `/api/admin/audit?limit=200${f ? '&kind=' + encodeURIComponent(f) : ''}${before ? '&before=' + before : ''}` : `/api/admin/logs?limit=300${f ? '&level=' + f : ''}${before ? '&before=' + before : ''}`;
  const reload = () => api(url()).then(r => { setRows(r); setMore(r.length >= 200); });
  useEffect(() => { reload(); }, [f]);
  const KINDS = [['', 'All'], ['login', 'Sign-ins'], ['login.fail', 'Failed'], ['user', 'Users'], ['ip', 'Bans'], ['policy', 'Policy'], ['account', 'Calendars']];
  const LV = [['', 'All'], ['error', 'Errors'], ['warn', 'Warnings'], ['info', 'Info']];
  return html`<${Card} icon=${kind === 'audit' ? 'shield' : 'list'} t=${kind === 'audit' ? 'Audit Log' : 'System Log'} aside=${html`<span class="mono">${rows.length}</span><button class="icon" title="Refresh" onClick=${reload}>${I('repeat', 16)}</button>`}>
    <div class="adm-filt"><${SwitchN} opts=${kind === 'audit' ? KINDS : LV} value=${f} set=${setF}/></div>
    <div class="tscroll"><table class="tab log">
      ${rows.map(r => kind === 'audit' ? html`<tr><td class="hint mono at">${when(r.at)}</td>
          <td><span class=${'chip' + (/fail|^ip\.ban|disable|delete|blocked/.test(r.kind) ? ' late' : '')}>${r.kind}</span></td><td>${r.actor || ''}${r.target && r.target !== r.actor ? html` · <b>${r.target}</b>` : ''}</td><td class="hint">${r.detail}</td><td class="hint mono">${r.ip || ''}</td></tr>`
        : html`<tr><td class="hint mono at">${when(r.at)}</td>
          <td><span class=${'chip' + (r.level === 'error' ? ' late' : r.level === 'warn' ? ' warn' : '')}>${r.level}</span></td><td class="hint mono">${r.src}</td><td>${r.msg}</td><td class="hint">${r.user || ''}</td></tr>`)}
    </table></div>
    ${!rows.length && html`<p class="hint none">No entries</p>`}
    ${more && rows.length > 0 && html`<div class="savebar"><button onClick=${() => api(url(rows[rows.length - 1].at)).then(r => { setRows([...rows, ...r]); setMore(r.length >= 200); })}>Load More</button></div>`}
    </${Card}>`;
}

// a real search with the saved key: suggestions, the address of the first hit, travel time from your home
function MapsTest({ save, dirty }) {
  const [q, setQ] = useState('Rathaus'), [r, setR] = useState(null), [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); try { if (dirty) await save(); setR(await post('/api/admin/maps/test', { q })); } catch (e) { setR({ ok: false, error: e.message }); } finally { setBusy(false); } };
  return html`<div class="cell"><span>Test</span><button class="ghost" disabled=${busy} onClick=${run}>Search</button><input type="text" value=${q} onInput=${e => setQ(e.target.value)}/></div>
    ${r && html`<div class="cell res">${r.ok
      ? html`<div>${r.suggestions.length} suggestions${r.suggestions[0] ? ': ' + r.suggestions.slice(0, 3).map(s => s.title).join(', ') : ''}</div>
          ${r.place && html`<div class="hint">${r.place.text}</div>`}
          ${r.travel ? html`<div class="hint">From home: ${r.travel.car ? 'car ' + dh(r.travel.car.min) : ''}${r.travel.bike ? ' · bike ' + dh(r.travel.bike.min) : ''}</div>` : html`<div class="hint">Travel time: set your Home in Settings → Planning</div>`}`
      : html`<div class="err">${r.error}</div>`}</div>`}`;
}
// each group saves only its own fields, so a password manager filling other fields never changes them
const NOFILL = { autocomplete: 'off', 'data-bwignore': 'true', 'data-1p-ignore': 'true', 'data-lpignore': 'true', 'data-form-type': 'other' };
function ServerBox() {
  const st = S.state;
  const [c, setC] = useState(null), [f, setF] = useState(null);
  const init = x => ({ baseUrl: x.baseUrl || location.origin, contact: x.contact || '', googleClientId: x.googleClientId || '', googleClientSecret: '', mapsKey: '' });
  const reload = () => api('/api/admin/server').then(x => { setC(x); setF(init(x)); });
  useEffect(() => { reload(); }, []);
  if (!c || !f) return null;
  const base = init(c), changed = keys => keys.some(k => f[k] !== base[k]);
  const saveOnly = async keys => {
    const body = Object.fromEntries(keys.filter(k => f[k] !== base[k]).map(k => [k, f[k]]));
    try { await api('/api/admin/server', { method: 'PUT', body }); await load(['boot']); await reload(); toast('Saved'); } catch (e) { toast(e.message); }
  };
  const undo = keys => setF({ ...f, ...Object.fromEntries(keys.map(k => [k, base[k]])) });
  const bar = keys => changed(keys) && html`<div class="savebar"><button class="ghost" onClick=${() => undo(keys)}>Undo</button><button class="pri" onClick=${() => saveOnly(keys)}>Save</button></div>`;
  const ADDR = ['contact', 'baseUrl'], MAPS = ['mapsKey'], GOOGLE = ['googleClientId', 'googleClientSecret'];
  const redirect = (f.baseUrl || location.origin).replace(/\/$/, '') + '/api/google/callback';
  const step = (n, link, label, rest) => html`<div class="cell gstep"><span class="sn mono">${n}</span><span><a href=${link} target="_blank" rel="noopener">${label}</a>${rest || ''}</span></div>`;
  const inp = (k, props = {}) => html`<input type="text" ...${NOFILL} ...${props} value=${f[k]} onInput=${e => setF({ ...f, [k]: e.target.value })}/>`;
  return html`<${Card} icon="share" t="Address"><div class="box">
    <div class="cell stack"><span>Contact e-mail</span>${inp('contact', { type: 'text', inputmode: 'email' })}</div>
    <div class="cell"><span>Homepage</span><span class="val mono"><a href="/about" target="_blank">/about</a> · <a href="/privacy" target="_blank">/privacy</a></span></div>
    <div class="cell stack"><span>Public URL</span>${!c.https && html`<span class="chip warn">HTTP</span>`}${inp('baseUrl', { disabled: c.fromEnv.baseUrl })}</div>
    </div>${bar(ADDR)}</${Card}>
  <${Card} icon="pin" t="Google Maps"><div class="box">
    <div class="cell stack"><span>API key</span>${inp('mapsKey', { type: 'password', placeholder: c.hasMapsKey ? 'Saved' : 'Places API and Routes API' })}</div>
    <${MapsTest} save=${() => saveOnly(MAPS)} dirty=${changed(MAPS)}/>
    ${step('', 'https://console.cloud.google.com/google/maps-apis/api-list', 'Enable Places API (New) and Routes API', html` <span class="hint">then Credentials → API key</span>`)}</div>
    ${bar(MAPS)}</${Card}>
  <${Card} icon="calendar" t="Google Sign-In" aside=${st.google ? html`<span class="chip ok">${I('check', 13, { w: 2.4 })}Active</span>` : ''}><div class="box">
    ${step(1, 'https://console.cloud.google.com/projectcreate', 'Create project')}
    ${step(2, 'https://console.cloud.google.com/apis/library/calendar-json.googleapis.com', 'Enable Calendar API')}
    ${step(3, 'https://console.cloud.google.com/auth/branding', 'Consent screen', html` <span class="hint">External · then Audience → Publish</span>`)}
    ${step(4, 'https://console.cloud.google.com/auth/clients/create', 'Create client', html` <span class="hint">Web application</span>`)}
    <${CopyRow} label="Redirect URI" value=${redirect}/>
    <div class="cell stack"><span>Client ID</span>${inp('googleClientId', { placeholder: '….apps.googleusercontent.com', disabled: c.fromEnv.google })}</div>
    <div class="cell stack"><span>Client Secret</span>${inp('googleClientSecret', { type: 'password', placeholder: c.hasSecret ? 'Saved' : '', disabled: c.fromEnv.google })}</div>
    ${(c.fromEnv.google || c.fromEnv.baseUrl) && html`<div class="cell"><span class="hint">Set by environment variables.</span></div>`}
  </div>${bar(GOOGLE)}</${Card}>`;
}

// outgoing e-mail for notifications
function Smtp() {
  const [f, setF] = useState(null), [pass, setPass] = useState(''), [to, setTo] = useState(S.state.me.email || ''), [res, setRes] = useState(null);
  const [o, setO] = useState(null), got = x => { setF(x); setO(x); };
  useEffect(() => { api('/api/admin/smtp').then(got).catch(() => {}); }, []);
  if (!f) return null;
  const KEYS = ['host', 'port', 'security', 'user', 'from'], dirty = !!pass || KEYS.some(k => (f[k] || '') !== (o[k] || ''));
  const save = async () => { try { got(await api('/api/admin/smtp', { method: 'PUT', body: { ...Object.fromEntries(KEYS.map(k => [k, f[k]])), ...(pass ? { pass } : {}) } })); setPass(''); await load(['boot']); toast('Saved'); } catch (e) { toast(e.message); } };
  const test = async () => { setRes(null); try { if (dirty) { got(await api('/api/admin/smtp', { method: 'PUT', body: { ...Object.fromEntries(KEYS.map(k => [k, f[k]])), ...(pass ? { pass } : {}) } })); setPass(''); } setRes(await post('/api/admin/smtp/test', { to })); } catch (e) { setRes({ ok: false, error: e.message }); } };
  const inp = (k, ph, t = 'text') => html`<input type=${t} value=${f[k] || ''} placeholder=${ph} onInput=${e => setF({ ...f, [k]: e.target.value })}/>`;
  return html`<${Card} icon="bell" t="E-mail" aside=${f.host ? html`<span class="mono">${f.host}</span>` : ''}><div class="box">
    <div class="cell stack"><span>Server</span><span class="pair">${inp('host', 'smtp.example.com')}<input type="number" value=${f.port || ''} placeholder=${f.security === 'ssl' ? '465' : '587'} onInput=${e => setF({ ...f, port: +e.target.value })}/></span></div>
    <div class="cell stack"><span>Provider</span>${(() => { const P = [['iCloud', { host: 'smtp.mail.me.com', port: 587, security: 'starttls' }], ['Gmail', { host: 'smtp.gmail.com', port: 587, security: 'starttls' }], ['Outlook', { host: 'smtp.office365.com', port: 587, security: 'starttls' }]];
      return P.some(([, v]) => v.host === f.host) ? html`<${SwitchN} opts=${P.map(([l, v]) => [v.host, l])} value=${f.host} set=${h => setF({ ...f, ...P.find(([, v]) => v.host === h)[1] })}/>`
        : html`<div class="swn" style=${{ '--n': P.length }}>${P.map(([l, v]) => html`<button type="button" onClick=${() => setF({ ...f, ...v })}>${l}</button>`)}</div>`; })()}</div>
    <div class="cell stack"><span>Security</span><${SwitchN} opts=${[['starttls', 'STARTTLS'], ['ssl', 'SSL/TLS'], ['none', 'None']]} value=${f.security} set=${v => setF({ ...f, security: v })}/></div>
    <div class="cell stack"><span>User</span>${inp('user', '')}</div>
    <div class="cell stack"><span>Password</span><input type="password" autocomplete="new-password" value=${pass} placeholder=${f.hasPass ? 'Saved' : ''} onInput=${e => setPass(e.target.value)}/></div>
    <div class="cell stack"><span>Sender</span>${inp('from', 'Smart Calendar <calendar@example.com>')}</div>
    <div class="cell stack"><span>Test to</span><button class="ghost" disabled=${!f.host || !f.from} onClick=${test}>Send</button><input type="email" value=${to} onInput=${e => setTo(e.target.value)}/></div>
    ${res && html`<div class=${'cell res ' + (res.ok ? 'ok' : 'bad')}>${res.ok ? 'Login works, message sent. Check the inbox.' : res.step === 'login' ? 'Login refused: ' + res.error : res.step === 'send' ? 'Login works, but sending was refused: ' + res.error : res.error}</div>`}
    </div>
    ${dirty && html`<div class="savebar"><button class="ghost" onClick=${() => { setF(o); setPass(''); }}>Undo</button><button class="pri" onClick=${save}>Save</button></div>`}
    ${f.host && !dirty && html`<div class="savebar"><button class="ghost danger" onClick=${async () => { if (await confirmDialog('Remove the e-mail setup?', 'Remove', true)) { got(await api('/api/admin/smtp', { method: 'PUT', body: { clear: true } })); load(['boot']); } }}>Remove</button></div>`}
  </${Card}>`;
}

function Displays() {
  const [L, setL] = useState([]), [users, setUsers] = useState([]), [made, setMade] = useState(null), [conf, setConf] = useState(null);
  const reload = () => { api('/api/admin/displays').then(setL); api('/api/admin/server').then(setConf); };
  useEffect(() => { reload(); api('/api/admin/users').then(u => setUsers(u.filter(x => !x.disabled))); }, []);
  const base = (conf?.baseUrl || location.origin).replace(/\/$/, '');
  const create = async () => {
    const v = await openModal(close => { const B = () => { const [n, setN] = useState('Hallway'); return html`<div class="modal sm"><h3>New Display</h3>
      <input type="text" class="full" placeholder="Name" value=${n} onInput=${e => setN(e.target.value)}/>
      <div class="acts"><button onClick=${() => close(null)}>Cancel</button><button class="pri" onClick=${() => close({ name: n })}>Create</button></div></div>`; }; return html`<${B}/>`; });
    if (v) { const r = await act(() => post('/api/admin/displays', v)); if (r) { setMade(`${base}/wall#key=${r.token}`); reload(); } }
  };
  const copy = t => navigator.clipboard?.writeText(t).then(() => toast('Copied'));
  return html`<div class="adm-grid">
    ${made && html`<${Card} icon="share" t="Link" cls="wide made"><div class="box"><div class="cell secret"><code>${made}</code><button class="ghost" onClick=${() => copy(made)}>Copy</button></div>
      <div class="cell"><span class="hint">Shown once. Open on the tablet, or use it in Home Assistant.</span></div></div></${Card}>`}
    <${Card} icon="board" t="Displays" aside=${L.length || ''}><div class="box">${L.map(d => html`<div class="cell"><span>${d.name} <span class="hint">${d.owner}</span></span>
        <span class="hint mono">${d.last_used ? ago(d.last_used) : 'Never used'}</span>
        <button class="icon" title="Remove" onClick=${async () => { if (await confirmDialog(`Remove “${d.name}”? The tablet stops working.`, 'Remove', true)) act(() => del('/api/admin/displays/' + d.id), null, reload); }}>${I('trash', 15)}</button></div>`)}
      ${!L.length && html`<div class="cell"><span class="hint">No displays</span></div>`}
      <button class="addrow" onClick=${create}>${I('plus', 15)}New Display</button></div></${Card}>
    ${conf && html`<${Card} icon="flex" t="Home Assistant"><div class="box">
      <div class="cell stack"><span>Home Assistant address</span><input type="text" class="mono" placeholder="http://homeassistant.local:8123" value=${(conf.embedOrigins || []).join(', ')}
        onChange=${e => act(() => api('/api/admin/server', { method: 'PUT', body: { embedOrigins: e.target.value.split(',').map(x => x.trim()).filter(Boolean) } }), 'Saved', reload)}/></div></div></${Card}>`}
  </div>`;
}

export default function AdminView() {
  const r = (location.hash.split('/')[2] || 'overview').split('?')[0];
  const [tab, setTab] = useState(TABS.some(t => t[0] === r) ? r : 'overview');
  const go = t => { setTab(t); history.replaceState(null, '', '#/admin/' + t); };
  // password managers (Bitwarden, 1Password, LastPass) leave every field of the admin area alone
  const root = useRef();
  useEffect(() => {
    const el = root.current; if (!el) return;
    const mark = () => el.querySelectorAll('input:not([data-bwignore])').forEach(i => { for (const [k, v] of Object.entries(NOFILL)) i.setAttribute(k, v); });
    mark(); const mo = new MutationObserver(mark); mo.observe(el, { childList: true, subtree: true }); return () => mo.disconnect();
  }, []);
  if (!S.state.me.is_admin) return html`<div class="empty">Admins only.</div>`;
  return html`<div class="set adm" ref=${root}>
    <div class="adm-bar"><div class="hscroll"><${SwitchN} cls="adm-tabs" opts=${TABS} value=${tab} set=${go}/></div>
      <select class="adm-pick" value=${tab} onChange=${e => go(e.target.value)}>${TABS.map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></div>
    <div class="adm-body" key=${tab}>
    ${tab === 'overview' ? html`<${Overview} go=${go}/>` : tab === 'users' ? html`<${Users}/>` : tab === 'access' ? html`<${Access}/>` : tab === 'server' ? html`<div class="adm-grid"><div class="adm-col"><${ServerBox}/></div><div class="adm-col"><${Smtp}/></div></div>` : tab === 'displays' ? html`<${Displays}/>` : html`<${LogTable} kind=${tab === 'audit' ? 'audit' : 'logs'} key=${tab}/>`}
    </div></div>`;
}
