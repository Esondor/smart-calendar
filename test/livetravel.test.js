// The way there by car for each appointment, with the traffic: measured once a day, from 3× the travel time before
// leaving every 10 min, in the last stretch every 5; by bike never; a time picked with Car in the sheet too (Google faked)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-live-'));
const asks = []; let drive = 50;
globalThis.fetch = async (url, opt = {}) => {
  const u = new URL(url), body = opt.body ? JSON.parse(opt.body) : null;
  if (u.hostname === 'routes.googleapis.com') { asks.push(body); return new Response(JSON.stringify({ routes: [{ duration: drive * 60 + 's' }] }), { status: 200 }); }
  return new Response('{}', { status: 404 });
};
const { run, get, all } = await import('../server/db.js');
const { createUser } = await import('../server/auth.js');
const { settingsOf, saveSettings } = await import('../server/models.js');
const { setServerConf } = await import('../server/serverconf.js');
const { encrypt } = await import('../server/crypto.js');
const { refreshLive, liveDue } = await import('../server/travel.js');
const { calendarEvents } = await import('../server/planner.js');

setServerConf({ mapsKey: 'k' });
const uid = createUser({ username: 'liv', name: 'L', password: 'long password 123' });
const s = settingsOf(uid); s.plan.home = { address: 'Gartenweg 1, 12345 Musterstadt' }; s.plan.eventBuffer = 0; saveSettings(uid, s);
const acc = Number(run(`INSERT INTO accounts(user_id, kind, label, secret, status) VALUES (?, 'google', 'me', ?, 'ok')`, uid, encrypt({ refresh_token: 'r' })).lastInsertRowid);
const cal = Number(run(`INSERT INTO calendars(account_id, user_id, ext_id, name, use_busy, writable) VALUES (?, ?, 'w@x', 'Me', 1, 1)`, acc, uid).lastInsertRowid);
const H = 3600e3, now0 = Math.ceil(Date.now() / H) * H + 30 * H;   // tomorrow-ish, on the hour
const T = now0 + 6 * H;
run(`INSERT INTO events(calendar_id, ext_id, start, end, title, location) VALUES (?, 'far', ?, ?, 'Zahnarzt', 'Hauptstr. 5, 12345 Musterstadt'), (?, 'near', ?, ?, 'Bäcker', 'Am Markt 1, 12345 Musterstadt'), (?, 'pick', ?, ?, 'Oma', 'Dorfstr. 9, 54321 Land')`,
  cal, T, T + H, cal, T + 2 * H, T + 3 * H, cal, T + 4 * H, T + 5 * H);
// usual times from home: far by car (bike 60 > 25), near by bike (10)
run(`INSERT INTO travel_times(user_id, place, car, bike, at) VALUES (?, 'hauptstr. 5, 12345 musterstadt', 40, 60, ?), (?, 'am markt 1, 12345 musterstadt', 6, 10, ?)`, uid, Date.now(), uid, Date.now());
const ev = id => calendarEvents(uid, now0 - H, now0 + 30 * H).find(e => e.ext_id === id);

test('by car: measured with the traffic when you leave; by bike not at all', async () => {
  assert.equal(ev('far').travel.mode, 'car'); assert.equal(ev('far').before, 40);
  assert.equal(await refreshLive(uid, { now: now0 }), 1, 'only the one by car');
  assert.equal(asks[0].travelMode, 'DRIVE'); assert.equal(asks[0].routingPreference, 'TRAFFIC_AWARE');
  assert.equal(Date.parse(asks[0].departureTime), T - 40 * 60000, 'leaving when the usual way says');
  assert.equal(ev('far').before, 50, 'the buffer is the time with the traffic'); assert.equal(ev('far').travel.live, now0);
  assert.equal(ev('near').travel.mode, 'bike'); assert.equal(ev('near').travel.live, undefined);
});
test('once a day, every 10 min from 3× the travel time before, every 5 in the last stretch, none on the way', async () => {
  const e = ev('far'), r = get(`SELECT * FROM event_travel WHERE ext_id = 'far'`);
  assert.equal(liveDue(e, r, now0 + 2 * H), false, 'measured today');
  assert.equal(liveDue(e, { ...r, at: now0 - 864e5 }, now0 + 60000), true, 'measured a day ago');
  const r2 = { ...r, at: T - 140 * 60000 };          // 50 min away: from 150 min before
  assert.equal(liveDue(e, r2, T - 151 * 60000), false);
  assert.equal(liveDue(e, r2, T - 129 * 60000), true, 'in the window, 11 min later');
  assert.equal(liveDue(e, { ...r, at: T - 97 * 60000 }, T - 93 * 60000), false, 'last stretch: 4 min later');
  assert.equal(liveDue(e, { ...r, at: T - 97 * 60000 }, T - 91 * 60000), true, 'last stretch: 6 min later');
  assert.equal(liveDue(e, r, T - 30 * 60000), false, 'on the way');
  assert.equal(liveDue(e, { ...r, start: T - H }, now0 + H), true, 'the appointment moved');
});
test('a time picked with Car in the sheet is kept up to date too, before and after', async () => {
  const ser = get(`SELECT COALESCE(series, ext_id) AS s FROM events WHERE ext_id = 'pick'`).s;
  run(`INSERT INTO event_buffers(user_id, calendar_id, series, before, after, mode) VALUES (?, ?, ?, 30, 30, 'car')`, uid, cal, ser);
  assert.equal(ev('pick').before, 30); assert.equal(ev('pick').after, 30);
  drive = 37; asks.length = 0;
  await refreshLive(uid, { now: now0 });
  assert.equal(asks.length, 1);
  assert.equal(ev('pick').before, 40); assert.equal(ev('pick').after, 40); assert.ok(ev('pick').travel.set);
  // a number picked by hand stays as it is
  run(`UPDATE event_buffers SET mode = NULL WHERE series = ?`, ser);
  assert.equal(ev('pick').before, 30);
});
test('Google not answering: nothing breaks, asked again next round', async () => {
  run('DELETE FROM event_travel'); const f = globalThis.fetch;
  globalThis.fetch = async () => new Response('{"error":{"message":"down"}}', { status: 503 });
  assert.equal(await refreshLive(uid, { now: now0 }), 0);
  globalThis.fetch = f;
  assert.equal(await refreshLive(uid, { now: now0 }), 1);
});
test('the way home after each appointment, unless the next one that day is at the same place; close ones share the gap', () => {
  const d0 = (() => { const d = new Date(now0 + 3 * 864e5); d.setHours(0, 0, 0, 0); return +d; })(), at = h => d0 + h * H;
  run(`INSERT INTO events(calendar_id, ext_id, start, end, title, location) VALUES (?, 'a1', ?, ?, 'A', 'Hauptstr. 5, 12345 Musterstadt'), (?, 'b1', ?, ?, 'B', 'Am Markt 1, 12345 Musterstadt')`,
    cal, at(10), at(11), cal, at(16), at(17));
  const day = () => calendarEvents(uid, d0, d0 + 864e5);
  let A = day().find(e => e.ext_id === 'a1'), B = day().find(e => e.ext_id === 'b1');
  assert.equal(A.before, 40); assert.equal(A.after, 40, 'home after A by car'); assert.ok(A.travel.home);
  assert.equal(B.before, 10); assert.equal(B.after, 10, 'home after B by bike');
  run(`UPDATE events SET start = ?, end = ? WHERE ext_id = 'b1'`, at(11.5), at(12.5));
  A = day().find(e => e.ext_id === 'a1'); B = day().find(e => e.ext_id === 'b1');
  assert.equal(A.after, 0, 'no time to go home in between'); assert.ok(B.before <= 30, 'the way to B takes the gap');
  run(`UPDATE events SET location = 'Hauptstr. 5, 12345 Musterstadt' WHERE ext_id = 'b1'`);
  A = day().find(e => e.ext_id === 'a1'); B = day().find(e => e.ext_id === 'b1');
  assert.equal(B.before, 0, 'staying: no way there again'); assert.equal(B.after, 40, 'home after the last one there');
});
