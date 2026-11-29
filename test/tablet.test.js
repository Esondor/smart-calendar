// The tablet (wall display, Home Assistant): everyone of a shared household project even without "Wall display" or places;
// what it shows set in Smart Calendar (projects, people and their order, places and their order, sections), read live
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-tab-'));

const Fastify = (await import('fastify')).default;
const { run, get } = await import('../server/db.js');
const { createUser } = await import('../server/auth.js');
const { saveTablet, tabletView } = await import('../server/tablet.js');
const { default: extRoutes, newToken } = await import('../server/ext.js');

const a = createUser({ username: 'ana', name: 'Ana', password: 'long password 123' });
const b = createUser({ username: 'ben', name: 'Ben', password: 'long password 123' });
const c = createUser({ username: 'cas', name: 'Cas', password: 'long password 123' });
const now = Date.now();
const hh = Number(run(`INSERT INTO projects(name, owner_id, created_at) VALUES ('Haushalt', ?, ?)`, a, now).lastInsertRowid);
[a, b, c].forEach(u => run('INSERT INTO project_members(project_id, user_id) VALUES (?, ?)', hh, u));

const app = Fastify(); await app.register(extRoutes); await app.ready(); test.after(() => app.close());
const api = newToken(a, 'api', 'HA', []), disp = newToken(a, 'display', 'Home Assistant', []);
const call = (tok, url) => app.inject({ method: 'GET', url, headers: { authorization: 'Bearer ' + tok } }).then(r => r.json());

test('a shared household project without Wall display or places: everyone is on the tablet and in Home Assistant', async () => {
  assert.deepEqual((await call(disp, '/api/wall')).users.map(u => u.name), ['Ana', 'Ben', 'Cas']);
  assert.deepEqual((await call(api, '/api/ext/household')).users.map(u => u.name), ['Ana', 'Ben', 'Cas']);
});
test('set in Smart Calendar: the order of people, one hidden, places in order, sections; the tablet gets it at once', async () => {
  saveTablet(a, { people: [c, a, b], hide: [b], places: ['Garten', 'Keller'], hidePlaces: ['Garage'], defPlace: 'Garten', show: { waiting: false }, scale: 1.3, start: c, idle: 5 });
  const w = await call(disp, '/api/wall');
  assert.deepEqual(w.users.map(u => u.name), ['Cas', 'Ana'], 'Cas first, Ben hidden');
  assert.deepEqual(w.places.slice(0, 2), ['Garten', 'Keller']); assert.ok(!w.places.includes('Garage'));
  assert.equal(w.cfg.show.waiting, false); assert.equal(w.cfg.show.today, true); assert.equal(w.cfg.scale, 1.3); assert.equal(w.cfg.start, c); assert.equal(w.cfg.defPlace, 'Garten');
  assert.deepEqual((await call(api, '/api/ext/household')).users.map(u => u.name), ['Cas', 'Ana']);
  const v = tabletView(a);
  assert.deepEqual(v.people.map(p => [p.name, p.hidden]), [['Cas', false], ['Ana', false], ['Ben', true]], 'Settings shows everyone, hidden ones marked');
  assert.ok(v.projects.find(p => p.id === hh).on);
});
test('only chosen projects; nonsense is cleaned', async () => {
  const other = Number(run(`INSERT INTO projects(name, owner_id, created_at) VALUES ('Solo', ?, ?)`, a, now).lastInsertRowid);
  run('INSERT INTO project_members(project_id, user_id) VALUES (?, ?)', other, a);
  saveTablet(a, { projects: [other], scale: 99, idle: -4, show: { add: 'x' } });
  const w = await call(disp, '/api/wall');
  assert.deepEqual(w.users.map(u => u.name), ['Ana'], 'only the people of the chosen project');
  assert.equal(w.cfg.scale, 1); assert.equal(w.cfg.idle, 3); assert.equal(w.cfg.show.add, true);
});

test('a personal project called "Home" never hides the shared household', async () => {
  const d = createUser({ username: 'dan', name: 'Dan', password: 'long password 123' }), e = createUser({ username: 'eve', name: 'Eve', password: 'long password 123' });
  const home = Number(run(`INSERT INTO projects(name, owner_id, created_at) VALUES ('Home', ?, ?)`, d, now).lastInsertRowid);
  run('INSERT INTO project_members(project_id, user_id) VALUES (?, ?)', home, d);
  const fam = Number(run(`INSERT INTO projects(name, owner_id, created_at) VALUES ('Family', ?, ?)`, d, now).lastInsertRowid);
  [d, e].forEach(u => run('INSERT INTO project_members(project_id, user_id) VALUES (?, ?)', fam, u));
  const t = newToken(d, 'display', 'Hall', []);
  assert.deepEqual((await call(t, '/api/wall')).users.map(u => u.name), ['Dan', 'Eve']);
});
