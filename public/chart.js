'use strict';
// Petits graphiques SVG, sans bibliothèque.
const NS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs, ...kids) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  n.append(...kids);
  return n;
}

function sparkline(values) {
  const lo = Math.min(...values), span = Math.max(...values) - lo || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 82 + 1).toFixed(1)},${(24 - ((v - lo) / span) * 22).toFixed(1)}`).join(' ');
  return svg('svg', { viewBox: '0 0 84 26', 'aria-hidden': 'true' }, svg('polyline', { points: pts, fill: 'none', stroke: 'var(--series)', 'stroke-width': 1.5, 'stroke-linejoin': 'round' }));
}

function niceTicks(lo, hi, n = 4) {
  const raw = (hi - lo) / n || 1, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(v);
  return out;
}

// kind : 'line' ou 'bar'. points : [{ y, label (axe), tip (survol) }]
function plot(box, { kind, points, fmt, label }) {
  const W = Math.max(320, box.clientWidth || 800), H = W < 600 ? 220 : 280, L = 70, R = 12, T = 34, B = 28;
  const ys = points.map((p) => p.y);
  let lo = kind === 'bar' ? 0 : Math.min(...ys), hi = Math.max(...ys);
  if (kind === 'line') { const pad = (hi - lo || Math.abs(hi) * 0.01 || 1) * 0.06; lo -= pad; hi += pad; }
  if (hi <= lo) hi = lo + 1;
  const n = points.length, slot = (W - L - R) / n;
  const x = (i) => (kind === 'bar' ? L + slot * (i + 0.5) : L + ((W - L - R) * i) / (n - 1));
  const y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label });
  for (const t of niceTicks(lo, hi)) {
    const s = svg('text', { x: L - 8, y: y(t) + 4, 'text-anchor': 'end' }); s.textContent = fmt(t);
    root.append(svg('line', { x1: L, x2: W - R, y1: y(t), y2: y(t), stroke: 'var(--line)' }), s);
  }
  const ticks = Math.min(n, W < 600 ? 4 : 7);
  for (let k = 0; k < ticks; k++) {
    const i = ticks === 1 ? 0 : Math.round((k * (n - 1)) / (ticks - 1));
    const s = svg('text', { x: x(i), y: H - 6, 'text-anchor': kind === 'bar' ? 'middle' : k === 0 ? 'start' : k === ticks - 1 ? 'end' : 'middle' });
    s.textContent = points[i].label; root.append(s);
  }
  const bars = [];
  if (kind === 'bar') {
    const w = Math.min(24, Math.max(1, slot - 2));
    points.forEach((p, i) => {
      const top = y(p.y), h = y(0) - top, r = Math.min(4, w / 2, h);
      const b = svg('path', { d: `M${x(i) - w / 2},${y(0)}v${-(h - r)}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}v${h - r}z`, fill: 'var(--series)' });
      bars.push(b); root.append(b);
    });
  } else root.append(svg('polyline', { points: points.map((p, i) => `${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join(' '), fill: 'none', stroke: 'var(--series)', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  const cross = svg('line', { y1: T, y2: H - B, stroke: 'var(--muted)', visibility: 'hidden' });
  const dot = svg('circle', { r: 5, fill: 'var(--series)', stroke: 'var(--surface)', 'stroke-width': 2, visibility: 'hidden' });
  if (kind === 'line') root.append(cross, dot);
  const tip = Object.assign(document.createElement('div'), { className: 'tip', hidden: true });
  const wrap = Object.assign(document.createElement('div'), { className: 'plot' });
  wrap.append(root, tip);
  wrap.onpointermove = (e) => {
    const r = root.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(n - 1, kind === 'bar' ? Math.floor((px - L) / slot) : Math.round(((px - L) / (W - L - R)) * (n - 1))));
    tip.hidden = false; tip.textContent = `${points[i].tip} : ${fmt(points[i].y)}`;
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.max(half, Math.min(r.width - half, (x(i) / W) * r.width)) + 'px';
    bars.forEach((b, k) => b.setAttribute('opacity', k === i ? 1 : 0.55));
    for (const [k, v] of [['x1', x(i)], ['x2', x(i)], ['visibility', 'visible']]) cross.setAttribute(k, v);
    for (const [k, v] of [['cx', x(i)], ['cy', y(points[i].y)], ['visibility', 'visible']]) dot.setAttribute(k, v);
  };
  wrap.onpointerleave = () => { tip.hidden = true; bars.forEach((b) => b.removeAttribute('opacity')); cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); };
  box.replaceChildren(wrap);
}
