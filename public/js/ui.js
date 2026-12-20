// Shared motion pieces: numbers that count up, the pill that glides to the chosen tab, the light that follows the pointer.
import { html, useState, useEffect, useLayoutEffect, useRef } from './lib.js';

const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches;

// a number that counts up from 0 the first time, then glides to each new value; the final width is reserved so
// nothing beside it moves while it counts
export function Count({ v, f = x => Math.round(x), ms = 700 }) {
  const to = +v || 0, [n, setN] = useState(still() ? to : 0), cur = useRef(still() ? to : 0);
  useEffect(() => {
    if (still()) { cur.current = to; setN(to); return; }
    const from = cur.current, t0 = performance.now(); let raf;
    const step = t => { const k = Math.min(1, (t - t0) / ms), x = from + (to - from) * (1 - Math.pow(1 - k, 3)); cur.current = x; setN(x); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [to]);
  return html`<span class="cnt"><span class="cnt-f" aria-hidden="true">${f(to)}</span><span>${f(n)}</span></span>`;
}

// the pill under the chosen link of its parent (tabs, tab bar): placed from the chosen link's box, follows it on
// every change; appears in place the first time
export function Glide({ item = 'a.on' }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const g = ref.current, box = g?.parentElement; if (!box) return;
    const place = () => {
      const on = box.querySelector(':scope > ' + item) || box.querySelector(item);
      if (!on) { g.style.opacity = '0'; return; }
      const b = box.getBoundingClientRect(), r = on.getBoundingClientRect();
      g.style.opacity = '1';
      g.style.width = r.width + 'px'; g.style.height = r.height + 'px';
      g.style.transform = `translate(${r.left - b.left + box.scrollLeft}px,${r.top - b.top + box.scrollTop}px)`;
      if (!g.classList.contains('ready')) requestAnimationFrame(() => g.classList.add('ready'));
    };
    place();
    const mo = new MutationObserver(place); mo.observe(box, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
    const ro = new ResizeObserver(place); ro.observe(box);
    addEventListener('resize', place); document.fonts?.ready.then(place);
    return () => { mo.disconnect(); ro.disconnect(); removeEventListener('resize', place); };
  }, []);
  return html`<i class="glide" ref=${ref} aria-hidden="true"></i>`;
}

// a soft light under the pointer on cards (mouse and pen only; nothing runs while the pointer rests)
{
  let last = null, raf = 0, ev = null;
  const run = () => { raf = 0; const e = ev; if (!e) return;
    const el = e.target instanceof Element ? e.target.closest('.glass') : null;
    if (last && last !== el) { last.style.removeProperty('--mx'); last.style.removeProperty('--my'); last.classList.remove('lit'); }
    last = el; if (!el) return;
    const r = el.getBoundingClientRect(); el.style.setProperty('--mx', (e.clientX - r.left) + 'px'); el.style.setProperty('--my', (e.clientY - r.top) + 'px'); el.classList.add('lit'); };
  document.addEventListener('pointermove', e => { if (e.pointerType === 'touch' || still()) return; ev = e; if (!raf) raf = requestAnimationFrame(run); }, { passive: true });
}
