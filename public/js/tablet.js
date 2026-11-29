// Settings → Tablet: what the wall display (and Home Assistant) shows. Saved on the server; the tablet picks it up within a
// minute, nothing to update or restart in Home Assistant.
import { html, useState, useEffect, api, toast, Avatar, SwitchN, Wheel } from './lib.js';
import { I } from './icons.js';
import { BACKGROUNDS } from './backgrounds.js';

const SECTIONS = [['clock', 'Clock'], ['today', 'Today'], ['todos', 'To-do'], ['places', 'Chores by place'], ['placeFilter', 'Place filter'], ['waiting', 'Waiting'], ['done', 'Done today'], ['add', 'Add button'], ['forWhom', 'Hand over to someone']];
const move = (L, i, d) => { const a = [...L], j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; };

export function TabletSettings() {
  const [v, setV] = useState(null), [place, setPlace] = useState('');
  useEffect(() => { api('/api/tablet').then(setV).catch(e => toast(e.message)); }, []);
  if (!v) return html`<div class="box"><p class="hint" style="margin:8px">Loading…</p></div>`;
  const c = v.cfg;
  const save = async p => { const next = { ...c, ...p }; setV({ ...v, cfg: next }); try { setV(await api('/api/tablet', { method: 'PUT', body: next })); } catch (e) { toast(e.message); } };
  const projOn = v.projects.filter(p => p.on).map(p => p.id);
  const toggleProj = id => { const on = projOn.includes(id) ? projOn.filter(x => x !== id) : [...projOn, id]; save({ projects: on }); };
  const people = v.people, order = people.map(p => p.id);
  const places = v.places, pOrder = places.map(p => p.name), visPlaces = places.filter(p => !p.hidden).map(p => p.name);
  return html`
    <div class="box tset">
      <div class="cell ncell"><span>Projects</span><div class="chips">${v.projects.map(p => html`<button type="button" class=${'chipb' + (p.on ? ' on' : '')} onClick=${() => toggleProj(p.id)}>${p.name}</button>`)}</div></div>
      ${!c.projects.length && html`<div class="cell"><span class="hint">Chosen automatically: the household projects</span></div>`}
    </div>
    <div class="sect">People</div>
    <div class="box tset">${people.map((u, i) => html`<div class="cell"><span class="row" style="gap:10px;min-width:0"><${Avatar} u=${u} size=${28}/><span style=${{ opacity: u.hidden ? .45 : 1 }}>${u.name}</span></span>
        <span class="row" style="gap:2px;flex:none"><button class="icon" title="Up" disabled=${i === 0} onClick=${() => save({ people: move(order, i, -1) })}>${I('up', 15)}</button>
          <button class="icon flip" title="Down" disabled=${i === people.length - 1} onClick=${() => save({ people: move(order, i, 1) })}>${I('up', 15)}</button>
          <input type="checkbox" checked=${!u.hidden} title="Shown" onChange=${e => save({ people: order, hide: e.target.checked ? c.hide.filter(x => x !== u.id) : [...c.hide, u.id] })}/></span></div>`)}
      <div class="cell ncell"><span>Starts with</span><${Wheel} w=${110} opts=${[['last', 'Last used'], ...people.filter(u => !u.hidden).map(u => [u.id, u.name])]} value=${c.start} set=${x => save({ start: x })}/></div>
      <div class="cell ncell"><span>Back to it after</span><${SwitchN} opts=${[[1, '1 min'], [3, '3'], [5, '5'], [10, '10'], [30, '30'], [0, 'Never']]} value=${c.idle} set=${x => save({ idle: x })}/></div>
    </div>
    <div class="sect">Places</div>
    <div class="box tset">${places.map((p, i) => html`<div class="cell"><span style=${{ opacity: p.hidden ? .45 : 1 }}>${p.name}</span>
        <span class="row" style="gap:2px;flex:none"><button class="icon" title="Up" disabled=${i === 0} onClick=${() => save({ places: move(pOrder, i, -1) })}>${I('up', 15)}</button>
          <button class="icon flip" title="Down" disabled=${i === places.length - 1} onClick=${() => save({ places: move(pOrder, i, 1) })}>${I('up', 15)}</button>
          <input type="checkbox" checked=${!p.hidden} title="Shown" onChange=${e => save({ places: pOrder, hidePlaces: e.target.checked ? c.hidePlaces.filter(x => x !== p.name) : [...c.hidePlaces, p.name] })}/></span></div>`)}
      <div class="cell"><input type="text" placeholder="New place" value=${place} onInput=${e => setPlace(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter' && place.trim()) { save({ places: [...pOrder, place.trim()] }); setPlace(''); } }} style="flex:1"/>
        <button class="ghost" disabled=${!place.trim()} onClick=${() => { save({ places: [...pOrder, place.trim()] }); setPlace(''); }}>Add</button></div>
      <div class="cell ncell"><span>Default for new chores</span><${Wheel} w=${110} opts=${[['', 'None'], ...visPlaces.map(p => [p, p])]} value=${visPlaces.includes(c.defPlace) ? c.defPlace : ''} set=${x => save({ defPlace: x })}/></div>
    </div>
    <div class="sect">Shown</div>
    <div class="box tset">${SECTIONS.map(([k, l]) => html`<label class="cell"><span>${l}</span><input type="checkbox" checked=${c.show[k] !== false} onChange=${e => save({ show: { ...c.show, [k]: e.target.checked } })}/></label>`)}</div>
    <div class="sect">Look</div>
    <div class="box tset">
      <div class="cell ncell"><span>Text size</span><${SwitchN} wide opts=${[[0.85, 'S'], [1, 'M'], [1.15, 'L'], [1.3, 'XL'], [1.5, 'XXL']]} value=${c.scale} set=${x => save({ scale: x })}/></div>
      <div class="cell ncell"><span>Background</span><div class="swatches">
        <button class=${!c.bg ? 'on' : ''} title="Like the app" aria-label="Like the app" onClick=${() => save({ bg: '' })}>A</button>
        ${Object.entries(BACKGROUNDS).map(([k, b]) => html`<button class=${c.bg === k ? 'on' : ''} title=${b[0]} aria-label=${b[0]} style=${{ background: `linear-gradient(160deg,${b[1]},${b[2]} 55%,${b[3]})` }} onClick=${() => save({ bg: k })}></button>`)}</div></div>
    </div>`;
}
