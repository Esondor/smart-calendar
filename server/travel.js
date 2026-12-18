// Travel time as the buffer before an appointment: from home (Settings → Planning → Travel) to the event's place, by bike
// when that takes at most "By bike up to" minutes, else by car. Times are kept per place for 30 days; Google is asked
// only for places of the next two weeks it does not know yet.
import { all, run } from './db.js';
import { settingsOf } from './models.js';
import { mapsReady, travel, liveDrive } from './maps.js';
import { markDirty, calendarEvents } from './planner.js';

export const placeKey = loc => String(loc || '').trim().toLowerCase();
// your place rules (Settings → Planning → Travel): a room code like "B03 1-161" in the place or title stands for a place
// ("North Campus"). A rule is a pattern: ## up to two digits (B## matches B3 and B03), * anything, a space or -
// matches either or none; or a /regex/.
const ruleCache = new Map();
export function ruleRegex(m) {
  m = String(m || '').trim(); if (!m) return null;
  if (ruleCache.has(m)) return ruleCache.get(m);
  let re = null;
  try {
    const rx = /^\/(.+)\/$/.exec(m);
    re = rx ? new RegExp(rx[1], 'i') : new RegExp('(^|[^\\p{L}\\p{N}])' + (m.match(/#+|[\s-]+|./g) || []).map(c => c[0] === '#' ? `\\d{1,${c.length}}` : c === '*' ? '.*?' : /^[\s-]+$/.test(c) ? '[\\s-]?' : c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('') + '(?![\\p{L}\\p{N}])', 'iu');
  } catch { re = null; }
  if (ruleCache.size > 200) ruleCache.clear();
  ruleCache.set(m, re); return re;
}
// a real address: a street with a number ("Waldstraße 12", "Am Hafen 3, …") or a postcode
const ADDRESS = /(stra(ß|ss)e|str\.|weg|allee|platz|gasse|ring|damm|ufer|chaussee|street|st\.|road|avenue|lane)\s*\d|\b\d{4,5}\s+\p{L}{3,}|\p{L}{3,}\s+\d+\s?[a-z]?\s*,/iu;
export const isAddress = t => ADDRESS.test(String(t || ''));
// a pin: "53.1468, 8.1650" or a Google Maps link (the exact pin !3d…!4d…, else @lat,lng or ?q=lat,lng)
const okPin = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
export function parsePin(text) {
  const t = String(text || '').trim(); let m;
  if ((m = t.match(/^(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/))) return okPin(+m[1], +m[2]);
  if (!/^https?:\/\//.test(t)) return null;
  let u; try { u = decodeURIComponent(t); } catch { u = t; }
  if ((m = u.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/))) return okPin(+m[1], +m[2]);
  if ((m = u.match(/[?&](?:q|query|ll|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/))) return okPin(+m[1], +m[2]);
  if ((m = u.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/))) return okPin(+m[1], +m[2]);
  return null;
}
// the name in a Google Maps place link (…/maps/place/Carl+von+Ossietzky+Universität/…)
export const pinName = text => { const m = String(text || '').match(/\/maps\/place\/([^/@?]+)/); try { return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : ''; } catch { return ''; } };
// a short link (maps.app.goo.gl/…): followed to the full one
export async function resolvePin(text) {
  let t = String(text || '').trim();
  for (let i = 0; i < 4 && /^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\//.test(t); i++) {
    const r = await fetch(t, { redirect: 'manual', signal: AbortSignal.timeout(8000) }).catch(() => null);
    const loc = r?.headers.get('location'); if (!loc) break; t = new URL(loc, t).href;
  }
  return { pin: parsePin(t), name: pinName(t), url: t };
}
export const pinUrl = p => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
// the rule that applies to an event, if any (see placeOf)
export function ruleOf(e, rules = []) {
  if (isAddress(e.location)) return null;
  for (const r of rules || []) { const re = ruleRegex(r.match); if (re && (r.place || r.lat != null) && (re.test(e.location || '') || re.test(e.title || ''))) return r; }
  return null;
}
// where you actually go for an event: a matching rule's place, else the event's own place. An address in the event's
// place always wins: rules only stand in for room codes and places without one.
// A rule with a pin goes to the pin ("lat,lng").
export function placeOf(e, rules = []) {
  const r = ruleOf(e, rules);
  return r ? (r.lat != null ? `${r.lat},${r.lng}` : r.place) : e.location || null;
}
// a place you go to: not an online meeting, a link or a phone call
const ONLINE = /https?:\/\/|\bwww\.|zoom|teams|webex|skype|meet\.google|jitsi|whereby|bigbluebutton|\bonline\b|virtual|telefon|phone|\bcall\b|anruf/i;
export const physical = loc => { const v = String(loc || '').trim(); return v.length >= 4 && !ONLINE.test(v); };

// the way there: by bike up to the limit, else by car (by bike when there is no car route)
export function travelMode(tv, bikeMax = 25) {
  if (!tv) return null;
  if (tv.bike != null && tv.bike <= bikeMax) return { mode: 'bike', min: tv.bike };
  if (tv.car != null) return { mode: 'car', min: tv.car };
  return tv.bike != null ? { mode: 'bike', min: tv.bike } : null;
}

const busy = new Set();
export async function refreshTravel(uid) {
  const home = settingsOf(uid).plan?.home;
  if (!mapsReady() || !home?.address || busy.has(uid)) return 0;
  busy.add(uid);
  try {
    const now = Date.now();
    const known = new Map(all('SELECT place, at FROM travel_times WHERE user_id = ?', uid).map(r => [r.place, r.at]));
    const places = new Map();
    const rules = settingsOf(uid).plan?.places || [];
    for (const r of all(`SELECT e.location, e.title FROM events e JOIN calendars c ON c.id = e.calendar_id
        WHERE c.user_id = ? AND e.ours = 0 AND e.all_day = 0 AND e.end > ? AND e.start < ?`, uid, now, now + 14 * 864e5)) {
      const p = placeOf(r, rules), k = placeKey(p);
      if (p && physical(p) && !places.has(k) && !(known.get(k) > now - 30 * 864e5)) places.set(k, p.trim());
    }
    let n = 0;
    for (const [k, loc] of [...places].slice(0, 25)) {
      const t = await travel(uid, loc).catch(() => undefined);
      if (t === undefined) break;   // Google is not answering: next round
      run(`INSERT INTO travel_times(user_id, place, car, bike, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id, place) DO UPDATE SET car = excluded.car, bike = excluded.bike, at = excluded.at`,
        uid, k, t?.car?.min ?? null, t?.bike?.min ?? null, now);
      n++;
    }
    if (n) markDirty(uid);
    return n;
  } finally { busy.delete(uid); }
}
// The way there by car for each appointment, with the traffic Google expects when you leave, so the calendar shows when
// to really leave. Measured once a day over the next two weeks; from three times the travel time before you leave
// (1 h away: from 3 h before) every 10 minutes, in the last stretch every 5, until you leave. By bike nothing changes.
// The plan follows when the time changes by 5 minutes or more. At most `cap` questions to Google per round.
export function liveDue(e, rec, now = Date.now()) {
  const min = rec?.min ?? e.travel.min, leave = e.start - min * 60000;
  if (now > leave) return false;                                   // on the way: the last time stays
  if (!rec || rec.start !== e.start) return true;                  // new, or moved
  const age = now - rec.at;
  if (now >= leave - min * 60000) return age >= 5 * 60000;          // the last stretch
  if (now >= e.start - 3 * min * 60000) return age >= 10 * 60000;    // from 3× the travel time before
  return age >= 864e5;                                             // once a day
}
const liveBusy = new Set();
export async function refreshLive(uid, { cap = 12, now = Date.now() } = {}) {
  if (!mapsReady() || !settingsOf(uid).plan?.home?.address || liveBusy.has(uid)) return 0;
  liveBusy.add(uid);
  try {
    const evs = calendarEvents(uid, now, now + 14 * 864e5).filter(e => e.blocks && e.timed && e.travel?.there && e.travel.mode === 'car' && e.start > now && physical(e.place));
    const rec = new Map(all('SELECT calendar_id, ext_id, start, min, at FROM event_travel WHERE user_id = ?', uid).map(x => [x.calendar_id + ':' + x.ext_id, x]));
    // the soonest first: they matter most when Google is asked only a few times
    let n = 0, moved = false;
    for (const e of evs.sort((a, b) => a.start - b.start)) {
      const r = rec.get(e.calendar_id + ':' + e.ext_id);
      if (!liveDue(e, r, now)) continue;
      if (n >= cap) break;
      const leave = e.start - (r?.min ?? e.travel.min) * 60000;
      const min = await liveDrive(uid, e.place, leave).catch(() => undefined);
      if (min === undefined) break;   // Google is not answering: next round
      n++; if (min == null) continue;
      run(`INSERT INTO event_travel(user_id, calendar_id, ext_id, start, min, at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, calendar_id, ext_id) DO UPDATE SET start = excluded.start, min = excluded.min, at = excluded.at`, uid, e.calendar_id, e.ext_id, e.start, min, now);
      if (Math.ceil(min / 5) !== Math.ceil((r?.min ?? e.travel.min) / 5)) moved = true;   // the time blocked before it changes
    }
    run('DELETE FROM event_travel WHERE user_id = ? AND start < ?', uid, now - 864e5);
    if (moved) markDirty(uid, true);
    return n;
  } finally { liveBusy.delete(uid); }
}
export async function liveTick() { for (const u of all('SELECT id FROM users WHERE disabled = 0')) await refreshLive(u.id).catch(e => console.warn('live travel', e.message)); }
// a new home: every time is measured again
export function homeChanged(uid) { run('DELETE FROM travel_times WHERE user_id = ?', uid); run('DELETE FROM event_travel WHERE user_id = ?', uid); refreshTravel(uid).catch(() => {}); }
export async function travelTick() { for (const u of all('SELECT id FROM users')) await refreshTravel(u.id).catch(() => {}); }
