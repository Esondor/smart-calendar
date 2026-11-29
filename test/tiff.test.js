// Profile pictures from TIFF files the browser can't read: uncompressed, LZW and PackBits, in strips or tiles, 8 or 16 bit.
// The decoder lives in the browser code; small TIFFs are written here byte by byte and must come back pixel for pixel.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../public/js/avatar.js', import.meta.url), 'utf8');
let painted = null;
globalThis.ImageData = class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
globalThis.document = { createElement: () => ({ getContext: () => ({ putImageData: d => { painted = d; } }) }) };
const tiff = new Function(src.slice(src.indexOf('function tiff(buf) {'), src.indexOf('export async function readImage')) + '; return tiff;')();

const W = 37, H = 23, pix = (x, y) => [(x * 7) & 255, (y * 11) & 255, (x * y) & 255];
const rgb8 = () => { const a = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) a.push(...pix(x, y)); return Uint8Array.from(a); };
// TIFF LZW (MSB first, early change), as Photoshop and libtiff write it
function lzw(data) {
  const out = []; let acc = 0, n = 0, w = 9;
  const put = c => { acc = (acc << w) | c; n += w; while (n >= 8) { out.push((acc >> (n - 8)) & 255); n -= 8; } acc &= (1 << n) - 1; };
  let dict = new Map(), next = 258; const reset = () => { dict = new Map(); next = 258; w = 9; };
  put(256); let cur = String.fromCharCode(data[0]);
  for (let i = 1; i < data.length; i++) {
    const c = String.fromCharCode(data[i]), cc = cur + c;
    if (cc.length === 1 || dict.has(cc)) { cur = cc; continue; }
    put(cur.length === 1 ? cur.charCodeAt(0) : dict.get(cur));
    dict.set(cc, next++); if (next === 512) w = 10; else if (next === 1024) w = 11; else if (next === 2048) w = 12;   // as libtiff: the reader adds its entries one code later
    if (next >= 4094) { put(256); reset(); }
    cur = c;
  }
  put(cur.length === 1 ? cur.charCodeAt(0) : dict.get(cur)); put(257); if (n) out.push((acc << (8 - n)) & 255);
  return Uint8Array.from(out);
}
const packbits = data => { const out = []; for (let i = 0; i < data.length;) { let r = 1; while (i + r < data.length && r < 128 && data[i + r] === data[i]) r++;
  if (r > 2) { out.push(257 - r, data[i]); i += r; } else { const n = Math.min(128, data.length - i); out.push(n - 1, ...data.subarray(i, i + n)); i += n; } } return Uint8Array.from(out); };
// a TIFF: one image, strips or tiles; little or big endian
function write({ data, comp = 1, bps = 8, le = true, tile = 0, w = W, h = H }) {
  const parts = tile ? (() => { const across = Math.ceil(w / tile), down = Math.ceil(h / tile), L = [];
      for (let ty = 0; ty < down; ty++) for (let tx = 0; tx < across; tx++) { const t = new Uint8Array(tile * tile * 3 * (bps / 8));
        for (let y = 0; y < tile && ty * tile + y < h; y++) { const s = ((ty * tile + y) * w + tx * tile) * 3 * (bps / 8), n = Math.min(tile, w - tx * tile) * 3 * (bps / 8); t.set(data.subarray(s, s + n), y * tile * 3 * (bps / 8)); }
        L.push(t); } return L; })() : [data];
  const enc = parts.map(p => comp === 5 ? lzw(p) : comp === 32773 ? packbits(p) : p);
  const tags = [[256, 3, [w]], [257, 3, [h]], [258, 3, [bps, bps, bps]], [259, 3, [comp]], [262, 3, [2]], [277, 3, [3]], [284, 3, [1]]];
  if (tile) tags.push([322, 3, [tile]], [323, 3, [tile]], [324, 4, []], [325, 4, enc.map(e => e.length)]); else tags.push([273, 4, []], [278, 3, [h]], [279, 4, [enc[0].length]]);
  tags.sort((a, b) => a[0] - b[0]);
  const ifd = 8, extra0 = ifd + 2 + tags.length * 12 + 4; let extra = extra0; const blobs = [];
  const dataAt = extra0 + 400; let pos = dataAt; const offs = enc.map(e => { const o = pos; pos += e.length; return o; });
  const buf = new ArrayBuffer(pos), v = new DataView(buf), u8 = new Uint8Array(buf);
  v.setUint16(0, le ? 0x4949 : 0x4D4D); v.setUint16(2, 42, le); v.setUint32(4, ifd, le); v.setUint16(ifd, tags.length, le);
  tags.forEach(([id, type, vals], k) => {
    if (id === 324 || id === 273) vals = offs;
    const e = ifd + 2 + k * 12, size = type === 3 ? 2 : 4; v.setUint16(e, id, le); v.setUint16(e + 2, type, le); v.setUint32(e + 4, vals.length, le);
    const wr = (o, x) => size === 2 ? v.setUint16(o, x, le) : v.setUint32(o, x, le);
    if (vals.length * size <= 4) vals.forEach((x, i) => wr(e + 8 + i * size, x)); else { v.setUint32(e + 8, extra, le); vals.forEach((x, i) => wr(extra + i * size, x)); extra += vals.length * size; }
  });
  enc.forEach((e, k) => u8.set(e, offs[k]));
  return buf;
}
const check = (buf, label) => {
  painted = null; const c = tiff(buf); assert.ok(c && painted, label + ': decoded');
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, e = pix(x, y);
    assert.deepEqual([painted.data[i], painted.data[i + 1], painted.data[i + 2], painted.data[i + 3]], [...e, 255], `${label} at ${x},${y}`); }
};

test('TIFF: uncompressed, LZW, PackBits; strips and tiles; both byte orders', () => {
  const d = rgb8();
  check(write({ data: d }), 'plain');
  check(write({ data: d, comp: 5 }), 'LZW');
  check(write({ data: d, comp: 32773 }), 'PackBits');
  check(write({ data: d, le: false, comp: 5 }), 'big endian LZW');
  check(write({ data: d, tile: 16 }), 'tiles');
  check(write({ data: d, tile: 16, comp: 5 }), 'LZW tiles');
});
test('TIFF: 16 bits a sample', () => {
  const d8 = rgb8(), d16 = new Uint8Array(d8.length * 2);
  d8.forEach((x, i) => { d16[i * 2] = x; d16[i * 2 + 1] = 0x7F; });   // big endian: the high byte first
  check(write({ data: d16, bps: 16, le: false }), '16 bit');
});
test('TIFF: a large LZW image (the code width grows to 12 bits and the table is cleared)', () => {
  const w = 300, h = 200, a = new Uint8Array(w * h * 3);
  for (let i = 0; i < a.length; i++) a[i] = (i * 31 + (i >> 7) * 13) & 255;
  painted = null; tiff(write({ data: a, comp: 5, w, h }));
  for (let i = 0, j = 0; i < w * h; i++, j += 3) if (painted.data[i * 4] !== a[j] || painted.data[i * 4 + 2] !== a[j + 2]) assert.fail('pixel ' + i);
});
