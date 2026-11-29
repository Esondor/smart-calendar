// Profile picture: choose an image (JPEG, PNG, WebP, GIF, AVIF; HEIC and TIFF where the browser reads them, TIFF also
// here; camera RAW through the full-size JPEG every RAW file carries), place it in the circle (drag, zoom, tilt), and
// the circle is scaled down in steps to a sharp 256 px WebP (about 15–30 KB) for the database and every user list.
import { html, useState, useEffect, useRef, S, patch, load, toast, openModal, Avatar } from './lib.js';
import { I } from './icons.js';

const OUT = 256, VIEW = 300, R = 0.42;   // stage size (CSS px) and the circle's radius as a share of it

// ---------- reading the file ----------
const RAW = /\.(arw|srf|sr2|cr2|cr3|crw|nef|nrw|dng|raf|orf|rw2|pef|srw|raw|rwl|3fr|erf|kdc|mrw|x3f)$/i;
const ext = f => (f.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
async function bitmapOf(blob) {
  if (window.createImageBitmap) { try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { /* below */ } }
  const url = URL.createObjectURL(blob), img = new Image();
  try { await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; }); return img; }
  catch { return null; } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
// a RAW file: the largest JPEG inside it (the camera's full-size preview)
function rawJpeg(buf) {
  const b = new Uint8Array(buf); let best = null;
  for (let i = 0; i < b.length - 3; i++) {
    if (b[i] !== 0xFF || b[i + 1] !== 0xD8 || b[i + 2] !== 0xFF) continue;
    // walk the JPEG's segments to its end (EOI after the scan data)
    let j = i + 2, end = -1;
    while (j < b.length - 1) {
      if (b[j] !== 0xFF) { j++; continue; }
      const m = b[j + 1];
      if (m === 0xD9) { end = j + 2; break; }
      if (m === 0xDA) { j += 2 + ((b[j + 2] << 8) | b[j + 3]); while (j < b.length - 1 && !(b[j] === 0xFF && b[j + 1] !== 0 && !(b[j + 1] >= 0xD0 && b[j + 1] <= 0xD7))) j++; continue; }
      if (m === 0xFF || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { j += 2; continue; }
      j += 2 + ((b[j + 2] << 8) | b[j + 3]);
    }
    if (end > 0) { if (!best || end - i > best[1] - best[0]) best = [i, end]; i = end - 1; }
  }
  return best && best[1] - best[0] > 20000 ? new Blob([b.subarray(best[0], best[1])], { type: 'image/jpeg' }) : null;
}
// a TIFF the browser does not read: the first image, 8-bit grey / RGB / RGBA, uncompressed, LZW or PackBits, in strips
function tiff(buf) {
  const v = new DataView(buf), le = v.getUint16(0) === 0x4949; if (!le && v.getUint16(0) !== 0x4D4D) return null;
  const u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le), ifd = u32(4), n = u16(ifd), tag = {};
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + k * 12, id = u16(e), type = u16(e + 2), cnt = u32(e + 4), size = type === 3 ? 2 : type === 4 ? 4 : 1, at = cnt * size > 4 ? u32(e + 8) : e + 8;
    const vals = []; for (let x = 0; x < Math.min(cnt, 65536); x++) vals.push(size === 2 ? u16(at + x * 2) : size === 4 ? u32(at + x * 4) : v.getUint8(at + x));
    tag[id] = vals;
  }
  const W = tag[256]?.[0], H = tag[257]?.[0], bps = tag[258]?.[0] || 1, comp = tag[259]?.[0] || 1, photo = tag[262]?.[0], spp = tag[277]?.[0] || 1;
  const tiles = !!tag[324], offs = tiles ? tag[324] : tag[273], lens = tiles ? tag[325] : tag[279], pred = tag[317]?.[0] || 1, B = bps / 8;
  if (!W || !H || (bps !== 8 && bps !== 16) || !offs || (tag[284]?.[0] || 1) !== 1 || ![1, 5, 32773].includes(comp)) return null;
  const out = new Uint8Array(W * H * spp * B); let p = 0;
  const lzw = src => { const res = []; let dict, next, w = 9, bit = 0, prev = null; const reset = () => { dict = []; for (let c = 0; c < 256; c++) dict[c] = [c]; next = 258; w = 9; };
    reset(); const read = () => { let x = 0; for (let k = 0; k < w; k++) { const by = src[(bit + k) >> 3]; x = (x << 1) | ((by >> (7 - ((bit + k) & 7))) & 1); } bit += w; return x; };
    while ((bit + w) <= src.length * 8) { const c = read(); if (c === 257) break; if (c === 256) { reset(); prev = null; continue; }
      const e = c < next && dict[c] ? dict[c] : prev ? [...prev, prev[0]] : null; if (!e) break; res.push(...e);
      if (prev) { dict[next++] = [...prev, e[0]]; } prev = e; if (next + 1 >= (1 << w) && w < 12) w++; }
    return res; };
  const packbits = src => { const res = []; for (let i = 0; i < src.length;) { const n8 = (src[i] << 24) >> 24; i++;
    if (n8 >= 0) { for (let k = 0; k <= n8; k++) res.push(src[i++]); } else if (n8 !== -128) { for (let k = 0; k < 1 - n8; k++) res.push(src[i]); i++; } } return res; };
  const unpack = k => { const raw = new Uint8Array(buf, offs[k], lens?.[k] ?? buf.byteLength - offs[k]); return comp === 5 ? lzw(raw) : comp === 32773 ? packbits(raw) : raw; };
  const row = (W * spp * B);
  if (tiles) {   // tiles (common in camera and Photoshop files): each one into its place, the padding at the edges left out
    const tw = tag[322][0], th = tag[323][0], across = Math.ceil(W / tw), trow = tw * spp * B;
    for (let k = 0; k < offs.length; k++) {
      const d = unpack(k), tx = (k % across) * tw, ty = Math.floor(k / across) * th;
      if (pred === 2 && B === 1) for (let y = 0; y < th; y++) for (let x = spp; x < tw * spp; x++) d[y * trow + x] = (d[y * trow + x] + d[y * trow + x - spp]) & 255;
      for (let y = 0; y < th && ty + y < H; y++) { const n = Math.min(tw, W - tx) * spp * B; out.set(d.slice(y * trow, y * trow + n), (ty + y) * row + tx * spp * B); }
    }
  } else {
    for (let k = 0; k < offs.length; k++) { const d = unpack(k); for (let x = 0; x < d.length && p < out.length; x++) out[p++] = d[x]; }
    if (pred === 2 && B === 1) for (let y = 0; y < H; y++) for (let x = spp; x < W * spp; x++) out[y * row + x] = (out[y * row + x] + out[y * row + x - spp]) & 255;
  }
  // 16 bits a sample: its high byte is enough for a picture this small
  const at = i => B === 1 ? out[i] : out[i * 2 + (le ? 1 : 0)];
  const id = new ImageData(W, H), px = id.data;
  for (let i = 0, j = 0; i < W * H; i++, j += spp) {
    const g = photo === 0 ? 255 - at(j) : at(j);
    px[i * 4] = spp >= 3 ? at(j) : g; px[i * 4 + 1] = spp >= 3 ? at(j + 1) : g; px[i * 4 + 2] = spp >= 3 ? at(j + 2) : g; px[i * 4 + 3] = spp === 4 || spp === 2 ? at(j + spp - 1) : 255;
  }
  const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').putImageData(id, 0, 0);
  return c;
}
// very large photos (24–48 MP from a phone's library) are scaled to 4096 px at most right away: iOS limits canvases, and the
// editor stays quick; still far more than the 256 px picture needs
function fit(img) {
  const W = img.width, H = img.height, k = 4096 / Math.max(W, H); if (!(k < 1)) return img;
  const c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k);
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height); img.close?.(); return c;
}
export async function readImage(file) { const im = await readImage0(file); return im && fit(im); }
async function readImage0(file) {
  const e = ext(file);
  if (!RAW.test(e)) { const b = await bitmapOf(file); if (b) return b; }
  const buf = await file.arrayBuffer();
  if (RAW.test(e) || /\.(tif|tiff)$/.test(e)) {
    const j = rawJpeg(buf); if (j) { const b = await bitmapOf(j); if (b) return b; }
    if (/\.(tif|tiff)$/.test(e)) { try { const t = tiff(buf); if (t) return t; } catch { /* below */ } }
  }
  return null;
}

// ---------- placing it in the circle ----------
export function Cropper({ img, close }) {
  const W0 = img.width, H0 = img.height;
  const [z, setZ] = useState(1), [tilt, setTilt] = useState(0), [turn, setTurn] = useState(0), [off, setOff] = useState({ x: 0, y: 0 });
  const cv = useRef(null), ptr = useRef(new Map()), pinch = useRef(null), drag = useRef(null);
  const rot = turn + tilt;
  // at zoom 1 the picture just covers the circle: a circle looks the same however it is turned, so its shorter side is enough
  const cover = d => d / Math.min(W0, H0);
  const draw = (c, size) => {
    const g = c.getContext('2d'), d = size * R * 2, k = cover(d) * z, f = size / VIEW;
    g.clearRect(0, 0, size, size); g.save();
    g.translate(size / 2 + off.x * f, size / 2 + off.y * f); g.rotate(rot * Math.PI / 180);
    g.imageSmoothingQuality = 'high'; g.drawImage(img, -W0 * k / 2, -H0 * k / 2, W0 * k, H0 * k); g.restore();
  };
  useEffect(() => { const c = cv.current; if (c) draw(c, c.width); });
  const down = e => { e.currentTarget.setPointerCapture(e.pointerId); ptr.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptr.current.size === 2) { const [a, b] = [...ptr.current.values()]; pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), z }; drag.current = null; }
    else drag.current = { x: e.clientX - off.x, y: e.clientY - off.y }; };
  const move = e => { if (!ptr.current.has(e.pointerId)) return; ptr.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && ptr.current.size === 2) { const [a, b] = [...ptr.current.values()]; setZ(Math.max(1, Math.min(6, pinch.current.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.d))); return; }
    if (drag.current) setOff({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y }); };
  const up = e => { ptr.current.delete(e.pointerId); if (ptr.current.size < 2) pinch.current = null; if (!ptr.current.size) drag.current = null; };
  const wheel = e => { e.preventDefault(); setZ(v => Math.max(1, Math.min(6, v * (e.deltaY < 0 ? 1.06 : 0.94)))); };
  // the circle at full detail, then halved step by step to 256 px (sharper than one big jump)
  const save = () => {
    // the circle drawn at the picture's own detail (at most 2048 px across), then halved step by step to 256 px
    const cp = Math.max(OUT, Math.min(2048, Math.round(Math.min(W0, H0) / z))), size = Math.round(cp / (R * 2));
    const c0 = document.createElement('canvas'); c0.width = c0.height = size; draw(c0, size);
    let c = document.createElement('canvas'); c.width = c.height = cp; c.getContext('2d').drawImage(c0, (size - cp) / 2, (size - cp) / 2, cp, cp, 0, 0, cp, cp);
    while (c.width / 2 >= OUT) { const h = document.createElement('canvas'); h.width = h.height = Math.round(c.width / 2); const g = h.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, h.width, h.height); c = h; }
    const o = document.createElement('canvas'); o.width = o.height = OUT; const g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, OUT, OUT);
    let data = o.toDataURL('image/webp', 0.86); if (!data.startsWith('data:image/webp')) data = o.toDataURL('image/jpeg', 0.88);
    close(data);
  };
  return html`<div class="modal sm avcrop"><h3>Profile Picture</h3>
    <div class="avstage" style=${{ width: VIEW + 'px', height: VIEW + 'px', '--r': R * 2 * 100 + '%' }}>
      <canvas ref=${cv} width=${VIEW * 2} height=${VIEW * 2} style=${{ width: VIEW + 'px', height: VIEW + 'px' }}
        onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up} onWheel=${wheel}></canvas><i class="avring"></i></div>
    <div class="avtools"><span class="lbl">Zoom</span><input type="range" min="1" max="6" step="0.01" value=${z} aria-label="Zoom" onInput=${e => setZ(+e.target.value)}/></div>
    <div class="avtools"><span class="lbl">Tilt</span><input type="range" min="-45" max="45" step="0.5" value=${tilt} aria-label="Tilt" onInput=${e => setTilt(+e.target.value)} onDblClick=${() => setTilt(0)}/>
      <button type="button" class="icon" title="Turn 90°" onClick=${() => setTurn((turn + 90) % 360)}>${I('repeat', 17)}</button></div>
    <div class="acts"><button onClick=${() => close(null)}>Cancel</button><button class="pri" onClick=${save}>Save</button></div></div>`;
}

export async function choosePicture() {
  // the picker stays in the page until a file comes: iOS drops a detached one while it converts a photo from the library
  // (taking a photo is quick enough, picking one is not), and then nothing would happen
  const file = await new Promise(res => { const i = document.createElement('input'); i.type = 'file';
    i.accept = 'image/*,.heic,.heif,.tif,.tiff,.dng,.arw,.cr2,.cr3,.nef,.raf,.orf,.rw2,.pef,.srw';
    i.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0'; document.body.appendChild(i);
    const done = f => { res(f); setTimeout(() => i.remove(), 0); };
    i.addEventListener('change', () => done(i.files?.[0] || null)); i.addEventListener('cancel', () => done(null)); i.click(); });
  if (!file) return;
  if (file.size > 120e6) return toast('Image too large');
  const slow = setTimeout(() => toast('Opening…', 8000), 400);
  let img = null; try { img = await readImage(file); } catch { img = null; } finally { clearTimeout(slow); document.querySelectorAll('.toast').forEach(t => t.textContent === 'Opening…' && t.remove()); }
  if (!img) return toast(/\.(heic|heif)$/i.test(file.name) ? 'This browser cannot open HEIC: choose it in Safari, or as JPEG' : 'This image cannot be opened');
  const data = await openModal(close => html`<${Cropper} img=${img} close=${close}/>`);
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
