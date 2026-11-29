// Profile picture: choose an image, drag to place it in the circle, zoom and turn it; saved as a small square
// WebP (192 px, about 10–20 KB) so the database stays small and the picture can travel with every user list.
import { html, useState, useEffect, useRef, S, patch, load, toast, openModal, Avatar } from './lib.js';
import { I } from './icons.js';

const OUT = 192, VIEW = 260;

export function Cropper({ img, close }) {
  const [z, setZ] = useState(1), [rot, setRot] = useState(0), [off, setOff] = useState({ x: 0, y: 0 }), cv = useRef(null), drag = useRef(null);
  // the image covers the circle at zoom 1 (its shorter side fits), whatever way it is turned
  const side = r => (r % 180 ? [img.height, img.width] : [img.width, img.height]);
  const draw = (c, size) => {
    const g = c.getContext('2d'), [w, h] = side(rot), k = size / Math.min(w, h) * z, f = size / VIEW;
    g.clearRect(0, 0, size, size); g.save(); g.translate(size / 2 + off.x * f, size / 2 + off.y * f); g.rotate(rot * Math.PI / 180);
    g.drawImage(img, -img.width * k / 2, -img.height * k / 2, img.width * k, img.height * k); g.restore();
  };
  useEffect(() => { const c = cv.current; if (c) draw(c, c.width); });
  const down = e => { drag.current = { x: e.clientX - off.x, y: e.clientY - off.y }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = e => { if (drag.current) setOff({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y }); };
  const wheel = e => { e.preventDefault(); setZ(v => Math.max(1, Math.min(5, v * (e.deltaY < 0 ? 1.06 : 0.94)))); };
  const save = () => {
    const c = document.createElement('canvas'); c.width = c.height = OUT; draw(c, OUT);
    let data = c.toDataURL('image/webp', 0.82); if (!data.startsWith('data:image/webp')) data = c.toDataURL('image/jpeg', 0.85);
    close(data);
  };
  return html`<div class="modal sm avcrop"><h3>Profile Picture</h3>
    <div class="avstage"><canvas ref=${cv} width=${VIEW * 2} height=${VIEW * 2} style=${{ width: VIEW + 'px', height: VIEW + 'px' }}
      onPointerDown=${down} onPointerMove=${move} onPointerUp=${() => { drag.current = null; }} onWheel=${wheel}></canvas></div>
    <div class="avtools"><button type="button" class="icon" title="Turn left" onClick=${() => setRot((rot + 270) % 360)}>${I('repeat', 17)}</button>
      <input type="range" min="1" max="5" step="0.01" value=${z} aria-label="Zoom" onInput=${e => setZ(+e.target.value)}/>
      <button type="button" class="icon" title="Turn right" onClick=${() => setRot((rot + 90) % 360)}>${I('repeat', 17)}</button></div>
    <div class="acts"><button onClick=${() => close(null)}>Cancel</button><button class="pri" onClick=${save}>Save</button></div></div>`;
}

export async function choosePicture() {
  const file = await new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => res(i.files[0] || null); i.click(); });
  if (!file) return;
  if (file.size > 25e6) return toast('Image too large');
  const url = URL.createObjectURL(file), img = new Image();
  try { await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; }); } catch { URL.revokeObjectURL(url); return toast('Not an image'); }
  const data = await openModal(close => html`<${Cropper} img=${img} close=${close}/>`);
  URL.revokeObjectURL(url);
  if (data) await setPicture(data);
}
async function setPicture(data) {
  try { S.set({ me: await patch('/api/me', { avatar: data }) }); await load(['boot']); } catch (e) { toast(e.message); }
}
export function PictureCell() {
  const me = S.state.me;
  return html`<div class="cell"><span>Picture</span><span class="row" style="gap:10px;flex:none">
    <button type="button" class="avbtn" title="Change picture" onClick=${choosePicture}><${Avatar} u=${me} size=${40}/></button>
    ${me.avatar && html`<button type="button" class="ghost" onClick=${() => setPicture(null)}>Remove</button>`}
    <button type="button" class="ghost" onClick=${choosePicture}>${me.avatar ? 'Change' : 'Choose'}</button></span></div>`;
}
