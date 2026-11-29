// Notifications you can act on: the task you work on reaches its planned end → Done / +30 min / Pause, once
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-nact-'));

const { run, get } = await import('../server/db.js');
const { createUser } = await import('../server/auth.js');
const { settingsOf, saveSettings } = await import('../server/models.js');
const { planUser, markDirty } = await import('../server/planner.js');
const A = await import('../server/actions.js');
const { notifyTick } = await import('../server/notify.js');

const u = createUser({ username: 'nina', name: 'Nina', password: 'long password 123' });
const s = settingsOf(u), all24 = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, ['00:00', '24:00']]));
s.hours = { work: all24, personal: all24 }; s.fixed = []; saveSettings(u, s);
run(`INSERT INTO push_subs(user_id, endpoint, p256dh, auth, created_at) VALUES (?, 'https://push.invalid/x', 'bad', 'bad', ?)`, u, Date.now());   // reachable (sending fails quietly)
const now = Date.now();
const pid = get('SELECT id FROM projects WHERE owner_id = ?', u).id;
const tid = Number(run(`INSERT INTO tasks(project_id, title, duration, auto, created_by, assignee_id, created_at, updated_at) VALUES (?, 'Essay', 30, 1, ?, ?, ?, ?)`, pid, u, u, now, now).lastInsertRowid);

test('the running task at its planned end: one notification with Done / +30 min / Pause', async () => {
  A.startTimer(u, tid, 0, null, null, { since: now - 29 * 60000, until: now + 30000 });   // planned end in half a minute
  markDirty(u); const b = planUser(u, now).blocks.find(x => x.key === String(tid));
  assert.ok(b && b.e - now <= 60000, 'its block ends within the minute');
  await notifyTick(now);
  assert.ok(get(`SELECT 1 FROM notif_sent WHERE key = ?`, `end:${u}:${tid}:${b.e}`), 'sent');
  await notifyTick(now + 20000);
  assert.equal(get(`SELECT COUNT(*) n FROM notif_sent WHERE key LIKE ?`, `end:${u}:${tid}:%`).n, 1, 'once');
  const src = fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  for (const a of ['done', 'more', 'pause', 'track']) assert.ok(src.includes(`e.action === '${a}'`), `the service worker handles ${a}`);
});
