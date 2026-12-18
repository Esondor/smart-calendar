// Sub-tasks (checklist points) on the tablet: ticked one by one, safe against a list changed meanwhile, the last one
// completes the chore; a repeating chore's list starts over each round; done today and the streak per person
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-sub-'));

const Fastify = (await import('fastify')).default;
const { run, get, J } = await import('../server/db.js');
const { createUser } = await import('../server/auth.js');
const { default: extRoutes, newToken, wallStats } = await import('../server/ext.js');
const A = await import('../server/actions.js');

const a = createUser({ username: 'ana', name: 'Ana', password: 'long password 123' });
const now = Date.now();
const hh = Number(run(`INSERT INTO projects(name, owner_id, created_at) VALUES ('Haushalt', ?, ?)`, a, now).lastInsertRowid);
run('INSERT INTO project_members(project_id, user_id) VALUES (?, ?)', hh, a);
const app = Fastify(); await app.register(extRoutes); await app.ready(); test.after(() => app.close());
const disp = newToken(a, 'display', 'Hall', []);
const post = (url, body) => app.inject({ method: 'POST', url, payload: body, headers: { authorization: 'Bearer ' + disp } });
const task = (title, pts, recur = null) => Number(run(`INSERT INTO tasks(project_id, title, duration, assignee_id, created_by, created_at, updated_at, auto, points, recur) VALUES (?, ?, 30, ?, ?, ?, ?, 0, ?, ?)`,
  hh, title, a, a, now, now, JSON.stringify(pts.map(t => ({ t, done: false }))), recur && JSON.stringify(recur)).lastInsertRowid);
const pts = id => J(get('SELECT points FROM tasks WHERE id = ?', id).points, []);

test('ticked one by one on the tablet; the last one completes the task', async () => {
  const id = task('Bad putzen', ['Waschbecken', 'Spiegel']);
  const w = await app.inject({ method: 'GET', url: '/api/wall/' + a, headers: { authorization: 'Bearer ' + disp } }).then(r => r.json());
  assert.deepEqual(w.todos.find(x => x.taskId === id).checklist.map(p => p.t), ['Waschbecken', 'Spiegel'], 'the tablet gets the whole list');
  assert.deepEqual(w.todos.find(x => x.taskId === id).points, { done: 0, all: 2 }, 'Home Assistant keeps its count');
  let r = await post(`/api/wall/${a}/point`, { task: id, i: 0, t: 'Waschbecken', done: true });
  assert.equal(r.statusCode, 200); assert.equal(r.json().completed, undefined);
  assert.deepEqual(pts(id).map(p => p.done), [true, false]);
  r = await post(`/api/wall/${a}/point`, { task: id, i: 1, t: 'Spiegel', done: true });
  assert.equal(r.json().completed, true);
  assert.equal(get('SELECT status FROM tasks WHERE id = ?', id).status, 'done');
});
test('a list changed meanwhile is not overwritten', async () => {
  const id = task('Küche', ['Herd', 'Spüle']);
  run('UPDATE tasks SET points = ? WHERE id = ?', JSON.stringify([{ t: 'Spüle', done: false }, { t: 'Herd', done: false }]), id);   // reordered in the app
  const r = await post(`/api/wall/${a}/point`, { task: id, i: 0, t: 'Herd', done: true });
  assert.equal(r.statusCode, 409);
  assert.deepEqual(pts(id).map(p => p.done), [false, false]);
});
test('only tasks of the wall projects', async () => {
  const solo = Number(run(`INSERT INTO projects(name, owner_id, created_at) VALUES ('Privat', ?, ?)`, a, now).lastInsertRowid);
  saveOnly(solo);
  const id = Number(run(`INSERT INTO tasks(project_id, title, created_by, created_at, updated_at, points) VALUES (?, 'Geheim', ?, ?, ?, '[{"t":"x","done":false}]')`, solo, a, now, now).lastInsertRowid);
  const r = await post(`/api/wall/${a}/point`, { task: id, i: 0, t: 'x', done: true });
  assert.equal(r.statusCode, 404);
});
function saveOnly(pid) { run('INSERT INTO project_members(project_id, user_id) VALUES (?, ?)', pid, a); }
test('a repeating chore: done ticks nothing for the next round, its list starts over', async () => {
  const id = task('Katzenklo', ['Schaufeln', 'Streu'], { freq: 'day', every: 1 });
  run('UPDATE tasks SET points = ? WHERE id = ?', JSON.stringify([{ t: 'Schaufeln', done: true }, { t: 'Streu', done: false }]), id);
  A.setDone(a, id, 3, true);
  assert.deepEqual(pts(id).map(p => p.done), [false, false]);
  assert.equal(get('SELECT status FROM occurrences WHERE task_id = ? AND period = 3', id).status, 'done');
});
test('done today and the streak', () => {
  const day = 864e5, id = task('Alt', []);
  run(`INSERT INTO occurrences(task_id, period, status, at, by) VALUES (?, 90, 'done', ?, ?), (?, 91, 'done', ?, ?)`, id, now - day, a, id, now - 2 * day, a);
  const s = wallStats([a], [hh])[0];
  assert.ok(s.today >= 2, 'today: the bathroom and the litter box');
  assert.equal(s.streak, 3);
  assert.deepEqual(wallStats([a], []), [{ id: a, today: 0, streak: 0 }]);
});
