// An appointment booked "with" someone into a calendar both of you have (e.g. one for the two of you) is not copied
// into the other person's calendar; booked copies go to your own calendar (not the plan / thesis calendar), once.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-test-'));
process.env.GOOGLE_CLIENT_ID = 'x'; process.env.GOOGLE_CLIENT_SECRET = 'y';

const store = new Map(); let nextId = 1;
const lists = { 'a@x': ['a@x', 'thesis@x', 'shared@x'], 'b@x': ['b@x', 'shared@x'] };
globalThis.fetch = async (url, opt = {}) => {
  const u = new URL(url), m = opt.method || 'GET', json = (o, s = 200) => new Response(s === 204 ? null : JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } });
  if (u.hostname === 'oauth2.googleapis.com') return json({ access_token: 'at', expires_in: 3600 });
  const p = u.pathname.replace('/calendar/v3', ''), who = opt.headers?.authorization ? 'x' : 'x';
  if (p === '/users/me/calendarList') return json({ items: (lists[cur] || []).map(id => ({ id, summary: id, accessRole: 'owner', primary: id === cur })) });
  let mm = p.match(/^\/calendars\/([^/]+)\/events$/);
  if (mm && m === 'GET') { const cal = decodeURIComponent(mm[1]); return json({ items: [...store.values()].filter(e => e.cal === cal) }); }
  if (mm && m === 'POST') { await new Promise(r => setTimeout(r, 5)); const e = { ...JSON.parse(opt.body), id: 'e' + nextId++, status: 'confirmed', cal: decodeURIComponent(mm[1]) }; store.set(e.id, e); return json(e); }
  mm = p.match(/^\/calendars\/([^/]+)\/events\/([^/]+)$/);
  if (mm && m === 'DELETE') { const id = decodeURIComponent(mm[2]); if (!store.has(id)) return json({}, 404); store.delete(id); return json(null, 204); }
  return json({ error: { message: 'unexpected ' + m + ' ' + p + who } }, 400);
};
let cur = '';

const { run, get, all } = await import('../server/db.js');
const { encrypt } = await import('../server/crypto.js');
const { createUser } = await import('../server/auth.js');
const { settingsOf, saveSettings } = await import('../server/models.js');
const google = await import('../server/sync/google.js');
const { bookWith } = await import('../server/booking.js');

const a = createUser({ username: 'anna', name: 'Anna', password: 'long password 123' }), b = createUser({ username: 'ben', name: 'Ben', password: 'long password 123' });
const accOf = async (uid, mail) => {
  const id = Number(run(`INSERT INTO accounts(user_id, kind, label, secret) VALUES (?, 'google', ?, ?)`, uid, mail, encrypt({ refresh_token: 'r' })).lastInsertRowid);
  const acc = get('SELECT * FROM accounts WHERE id = ?', id); cur = mail; await google.syncCalendarList(acc); return acc;
};
const accA = await accOf(a, 'a@x'), accB = await accOf(b, 'b@x');
const calOf = (uid, ext) => get('SELECT * FROM calendars WHERE user_id = ? AND ext_id = ?', uid, ext);
// A plans into the thesis calendar
const all24 = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, ['00:00', '24:00']]));
for (const u of [a, b]) { const s = settingsOf(u); s.hours = { work: all24, personal: all24 }; s.fixed = []; if (u === a) s.plan.calendarId = calOf(a, 'thesis@x').id; saveSettings(u, s); }
const sync = async (acc, uid) => { for (const c of all('SELECT * FROM calendars WHERE account_id = ?', acc.id)) await google.syncEvents(acc, c, Date.now() - 864e5, Date.now() + 9 * 864e5); };
const t0 = Math.ceil(Date.now() / 3600e3) * 3600e3 + 864e5;

test('booked with someone who has the shared calendar: nothing is copied for them', async () => {
  await bookWith(b, { title: 'Aufräumen', members: [a], start: t0, end: t0 + 3600e3, calendarId: calOf(b, 'shared@x').id });
  assert.equal([...store.values()].filter(e => e.summary === 'Aufräumen').length, 1, 'only the one in the shared calendar');
  assert.equal(get(`SELECT COUNT(*) n FROM appts WHERE user_id = ?`, a).n, 0);
  assert.equal(get(`SELECT COUNT(*) n FROM inbox WHERE user_id = ? AND kind = 'hold'`, a).n, 0);
});

test('a copy goes to your own calendar once, even when two syncs write at the same time', async () => {
  await bookWith(b, { title: 'Kino', members: [a], start: t0 + 4 * 3600e3, end: t0 + 6 * 3600e3 });   // B has no calendar chosen: in the app only
  await Promise.all([google.writeLog(a), google.writeLog(a)]);
  const copies = [...store.values()].filter(e => e.summary === 'Kino' && e.cal !== 'b@x');
  assert.equal(copies.filter(e => e.cal === 'a@x').length, 1, 'once, in A’s own calendar');
  assert.equal(copies.filter(e => e.cal === 'thesis@x').length, 0, 'not in the plan calendar');
});

test('older double copies, and copies of what you already see in a shared calendar, are removed', async () => {
  const t1 = t0 + 8 * 3600e3, ev = (cal, summary, descr) => { const e = { id: 'e' + nextId++, cal, summary, description: descr, status: 'confirmed', start: { dateTime: new Date(t1).toISOString() }, end: { dateTime: new Date(t1 + 3600e3).toISOString() } }; store.set(e.id, e); };
  ev('shared@x', 'Weihnachtsdeko', ''); ev('thesis@x', 'Weihnachtsdeko', 'Blocked via Smart Calendar\n/block'); ev('thesis@x', 'Weihnachtsdeko', 'Blocked via Smart Calendar\n/block');
  ev('thesis@x', 'Zahnarzt', 'Blocked via Smart Calendar\n/block'); ev('thesis@x', 'Zahnarzt', 'Blocked via Smart Calendar\n/block');
  run(`INSERT INTO appts(user_id, start, end, title, kind) VALUES (?, ?, ?, 'Weihnachtsdeko', 'appt')`, a, t1, t1 + 3600e3);
  await sync(accA, a);
  await google.tidyHolds(a);
  const left = t => [...store.values()].filter(e => e.summary === t).map(e => e.cal).sort();
  assert.deepEqual(left('Weihnachtsdeko'), ['shared@x']);
  assert.deepEqual(left('Zahnarzt'), ['thesis@x'], 'one copy kept');
  assert.equal(get(`SELECT COUNT(*) n FROM appts WHERE user_id = ? AND title = 'Weihnachtsdeko'`, a).n, 0);
});
