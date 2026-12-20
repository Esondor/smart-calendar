// Projects overview (main entry on the phone): a card per project with its progress, what is open and when it ends
import { html, S, Avatar, SH, DN, dh } from './lib.js';
import { I } from './icons.js';
import { Count } from './ui.js';
import { projectSettings } from './board.js';
import { projectProgress } from './tasks.js';

const day = ms => `${DN[new Date(ms).getDay()]} ${SH(ms)}`;

function PCard({ p }) {
  const g = projectProgress(p);
  return html`<a class=${'glass pcard' + (p.archived ? ' arch' : '')} href=${'#/project/' + p.id} style=${{ '--c': p.color }}>
    <div class="chead"><span class="tile pt">${I(p.kind === 'outline' ? 'book' : 'board', 16)}</span><span class="pname">${p.name}</span>
      <span class="aside">${p.ext_source === 'vikunja' ? 'Vikunja' : p.kind === 'outline' ? 'Outline' : 'Board'}</span></div>
    <div class="pnums"><span class="num"><${Count} v=${g.open}/><small>open</small></span>
      ${g.late ? html`<span class="chip late">${g.late} late</span>` : ''}
      <span class="grow"></span><span class="num pp"><${Count} v=${g.pct}/><small>%</small></span></div>
    <div class="bar"><i style=${{ width: g.pct + '%' }}></i></div>
    <div class="pfoot2"><span class="mono">${g.done} / ${g.total}</span>${g.left ? html`<span class="mono">${dh(g.left)}</span>` : ''}
      <span class="grow"></span>
      ${g.end ? html`<span class=${'mono' + (g.behind ? ' late' : '')}>${day(g.end)}</span>` : ''}
      ${p.members.length > 1 ? html`<span class="avs">${p.members.slice(0, 3).map(m => html`<${Avatar} key=${m.id} id=${m.id}/>`)}</span>` : ''}</div>
  </a>`;
}

export default function ProjectsView() {
  const st = S.state, P = st.projects.filter(p => !p.archived), A = st.projects.filter(p => p.archived);
  return html`<div class="plist2">
    <div class="pgrid">${P.map(p => html`<${PCard} key=${p.id} p=${p}/>`)}
      <button class="glass pcard pnew" onClick=${() => projectSettings(null)}><span class="tile">${I('plus', 18)}</span><span>New Project</span></button></div>
    ${A.length > 0 && html`<div class="psec"><span class="eyebrow dim">Archived</span><span class="aside mono">${A.length}</span></div>
      <div class="pgrid">${A.map(p => html`<${PCard} key=${p.id} p=${p}/>`)}</div>`}
  </div>`;
}
