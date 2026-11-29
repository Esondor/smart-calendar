// What the tablet (wall display, Home Assistant) shows, set in Smart Calendar (Settings → Tablet) and read by the display
// every minute: nothing to update or restart in Home Assistant. Saved in the settings of the display's owner.
import { all, get, run, J } from './db.js';
import { membersOf, projectIdsFor, projectPlaces, DEFAULT_PLACES } from './models.js';

export const SHOW = ['clock', 'today', 'waiting', 'done', 'todos', 'places', 'add', 'forWhom', 'placeFilter'];
const DEF = { projects: [], people: [], hide: [], start: 'last', idle: 3, places: [], hidePlaces: [], defPlace: '', show: Object.fromEntries(SHOW.map(k => [k, true])), scale: 1, bg: '' };
const ints = a => (Array.isArray(a) ? a : []).map(Number).filter(x => Number.isInteger(x) && x > 0).slice(0, 200);
const strs = a => [...new Set((Array.isArray(a) ? a : []).map(x => String(x).trim().slice(0, 40)).filter(Boolean))].slice(0, 60);
export function clean(c = {}) {
  return { projects: ints(c.projects), people: ints(c.people), hide: ints(c.hide), start: c.start === 'last' || Number.isInteger(+c.start) && +c.start > 0 ? (c.start === 'last' ? 'last' : +c.start) : 'last',
    idle: [0, 1, 3, 5, 10, 30].includes(+c.idle) ? +c.idle : 3, places: strs(c.places), hidePlaces: strs(c.hidePlaces), defPlace: String(c.defPlace || '').slice(0, 40),
    show: Object.fromEntries(SHOW.map(k => [k, c.show?.[k] !== false])), scale: [0.85, 1, 1.15, 1.3, 1.5].includes(+c.scale) ? +c.scale : 1, bg: String(c.bg || '').slice(0, 30) };
}
const settings = uid => J(get('SELECT settings FROM users WHERE id = ?', uid)?.settings, {});
export const tabletOf = uid => clean({ ...DEF, ...(settings(uid).tablet || {}) });
export function saveTablet(uid, c) { const s = settings(uid); s.tablet = clean(c); run('UPDATE users SET settings = ? WHERE id = ?', JSON.stringify(s), uid); return s.tablet; }

// the tablet's projects: the ones chosen; else those with "Wall display" on; else shared ones with places (a project only you
// are in, e.g. a personal "Home", never hides the household); else every shared project; else those with places; else your own
export function tabletProjects(uid, cfg = tabletOf(uid)) {
  const ps = projectIdsFor(uid).map(id => get('SELECT * FROM projects WHERE id = ? AND archived = 0', id)).filter(Boolean);
  const chosen = ps.filter(p => cfg.projects.includes(p.id));
  if (chosen.length) return chosen.map(p => p.id);
  const wall = ps.filter(p => J(p.meta, {}).wall === true); if (wall.length) return wall.map(p => p.id);
  const shared = ps.filter(p => membersOf(p.id).length > 1 && p.kind !== 'outline');
  const sharedPlaced = shared.filter(p => projectPlaces(p)); if (sharedPlaced.length) return sharedPlaced.map(p => p.id);
  if (shared.length) return shared.map(p => p.id);
  const placed = ps.filter(p => projectPlaces(p)); if (placed.length) return placed.map(p => p.id);
  return ps.map(p => p.id);
}
// the people: everyone in those projects, in the order chosen (people added later at the end), without the hidden ones
export function tabletPeople(uid, pids, cfg = tabletOf(uid)) {
  const ids = [...new Set([uid, ...pids.flatMap(pid => membersOf(pid).map(m => m.id))])].filter(id => get('SELECT 1 FROM users WHERE id = ? AND disabled = 0', id));
  const rank = id => { const i = cfg.people.indexOf(id); return i < 0 ? 1000 + id : i; };
  return ids.filter(id => !cfg.hide.includes(id)).sort((a, b) => rank(a) - rank(b));
}
// the places: those of the projects (or the usual ones), plus any added here, in the order chosen, without the hidden ones
export function tabletPlaces(uid, pids, cfg = tabletOf(uid)) {
  const base = [...new Set(pids.map(pid => get('SELECT name, meta FROM projects WHERE id = ?', pid)).filter(Boolean).flatMap(p => projectPlaces(p) || []))];
  const L = [...new Set([...cfg.places, ...(base.length ? base : DEFAULT_PLACES)])];
  return L.filter(p => !cfg.hidePlaces.includes(p));
}
// for Settings → Tablet: what can be chosen, and what is shown now
export function tabletView(uid) {
  const cfg = tabletOf(uid), pids = tabletProjects(uid, cfg);
  const projects = projectIdsFor(uid).map(id => get('SELECT id, name, color, kind FROM projects WHERE id = ? AND archived = 0', id)).filter(Boolean).map(p => ({ ...p, members: membersOf(p.id).length, on: pids.includes(p.id) }));
  const everyone = [...new Set([uid, ...pids.flatMap(pid => membersOf(pid).map(m => m.id))])];
  const shown = tabletPeople(uid, pids, { ...cfg, hide: [] });
  const people = shown.map(id => get('SELECT id, name, color, avatar FROM users WHERE id = ?', id)).filter(Boolean).map(u => ({ ...u, hidden: cfg.hide.includes(u.id) }));
  const base = [...new Set(pids.map(pid => get('SELECT name, meta FROM projects WHERE id = ?', pid)).filter(Boolean).flatMap(p => projectPlaces(p) || []))];
  const places = [...new Set([...cfg.places, ...(base.length ? base : DEFAULT_PLACES)])].map(p => ({ name: p, hidden: cfg.hidePlaces.includes(p) }));
  return { cfg, projects, people, places, count: everyone.length };
}
