// Plane geometry in metres. Points are {x, y}; polygons are arrays of points.
window.FP = window.FP || {};

FP.geom = {
  EPS: 1e-6,

  len(a, b) { return Math.hypot(b.x - a.x, b.y - a.y); },

  snap(v, step) { return step > 0 ? Math.round(v / step) * step : v; },

  round(v, d) { const k = Math.pow(10, d == null ? 3 : d); return Math.round(v * k) / k; },

  area(pts) {
    let s = 0;
    for (let i = 0, n = pts.length; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      s += a.x * b.y - b.x * a.y;
    }
    return Math.abs(s) / 2;
  },

  centroid(pts) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0, n = pts.length; i < n; i++) {
      const p = pts[i], q = pts[(i + 1) % n];
      const f = p.x * q.y - q.x * p.y;
      a += f; cx += (p.x + q.x) * f; cy += (p.y + q.y) * f;
    }
    if (Math.abs(a) < 1e-9) {
      const b = FP.geom.bbox(pts);
      return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    }
    return { x: cx / (3 * a), y: cy / (3 * a) };
  },

  // A label anchor that stays inside L-shaped rooms: centroid if inside, else the
  // centre of the largest horizontal span through the polygon.
  labelPoint(pts) {
    const c = FP.geom.centroid(pts);
    if (FP.geom.pointInPoly(c, pts)) return c;
    const b = FP.geom.bbox(pts);
    let best = null;
    for (let k = 1; k < 10; k++) {
      const y = b.y + (b.h * k) / 10;
      const xs = [];
      for (let i = 0, n = pts.length; i < n; i++) {
        const p = pts[i], q = pts[(i + 1) % n];
        if ((p.y <= y && q.y > y) || (q.y <= y && p.y > y)) xs.push(p.x + ((y - p.y) / (q.y - p.y)) * (q.x - p.x));
      }
      xs.sort((u, v) => u - v);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const w = xs[i + 1] - xs[i];
        if (!best || w > best.w) best = { w, x: (xs[i] + xs[i + 1]) / 2, y };
      }
    }
    return best ? { x: best.x, y: best.y } : c;
  },

  bbox(pts) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) {
      if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y;
      if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y;
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  },

  pointInPoly(p, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  },

  // Closest point on segment ab to p, with t in [0, 1] and distance d.
  project(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const L2 = dx * dx + dy * dy;
    let t = L2 > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    const x = a.x + dx * t, y = a.y + dy * t;
    return { t, x, y, d: Math.hypot(p.x - x, p.y - y) };
  },

  isAxisRect(pts) {
    if (pts.length !== 4) return false;
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) % 4];
      if (Math.abs(a.x - b.x) > 1e-3 && Math.abs(a.y - b.y) > 1e-3) return false;
    }
    return true;
  },

  // Every edge horizontal or vertical (rectangles, L- and T-shapes).
  isOrtho(pts) {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (Math.abs(a.x - b.x) > 1e-3 && Math.abs(a.y - b.y) > 1e-3) return false;
    }
    return true;
  },

  // Drop repeated corners and corners in the middle of a straight edge.
  simplify(pts) {
    const n = pts.length, out = [];
    for (let i = 0; i < n; i++) {
      const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n];
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) continue;
      if (Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) < 1e-6) continue;
      out.push(b);
    }
    return out.length >= 3 ? out : pts.slice();
  },

  rectPts(x, y, w, h) {
    return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  },

  rotate(p, deg) {
    const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
  },

  // Axis-aligned extents of a w×h box rotated by deg around its centre.
  rotatedExtents(w, h, deg) {
    const r = (deg * Math.PI) / 180, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r));
    return { w: w * c + h * s, h: w * s + h * c };
  },

  // The part of a convex polygon where a·x + b·y + c <= 0 (Sutherland–Hodgman against one line).
  clipHalf(pts, a, b, c) {
    const out = [], e = 1e-9;
    for (let i = 0, n = pts.length; i < n; i++) {
      const p = pts[i], q = pts[(i + 1) % n];
      const fp = a * p.x + b * p.y + c, fq = a * q.x + b * q.y + c;
      if (fp <= e) out.push(p);
      if ((fp < -e && fq > e) || (fp > e && fq < -e)) {
        const t = fp / (fp - fq);
        out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      }
    }
    return out.filter((p, i) => { const q = out[(i + 1) % out.length]; return out.length < 2 || Math.hypot(q.x - p.x, q.y - p.y) > 1e-7; });
  },
  // A convex polygon cut to the axis-aligned rectangle t = { x0, y0, x1, y1 }.
  clipRect(pts, t) {
    const G = FP.geom;
    let p = G.clipHalf(pts, -1, 0, t.x0);
    if (p.length >= 3) p = G.clipHalf(p, 1, 0, -t.x1);
    if (p.length >= 3) p = G.clipHalf(p, 0, -1, t.y0);
    if (p.length >= 3) p = G.clipHalf(p, 0, 1, -t.y1);
    return p.length >= 3 ? p : [];
  },
  // The part of segment ab inside a convex polygon (edges included) as [a', b'], or null.
  clipSeg(a, b, poly) {
    let s = 0;
    for (let i = 0, n = poly.length; i < n; i++) { const p = poly[i], q = poly[(i + 1) % n]; s += p.x * q.y - q.x * p.y; }
    const o = s >= 0 ? 1 : -1, e = 1e-9;
    let t0 = 0, t1 = 1;
    for (let i = 0, n = poly.length; i < n; i++) {
      const p = poly[i], q = poly[(i + 1) % n], ex = q.x - p.x, ey = q.y - p.y;
      const fa = o * (ex * (a.y - p.y) - ey * (a.x - p.x)), fb = o * (ex * (b.y - p.y) - ey * (b.x - p.x));
      if (fa < -e && fb < -e) return null;
      if (fa < -e) t0 = Math.max(t0, fa / (fa - fb));
      else if (fb < -e) t1 = Math.min(t1, fa / (fa - fb));
    }
    if (t1 - t0 < 1e-9) return null;
    const at = (t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    return [at(t0), at(t1)];
  },
  // A union of axis-aligned rectangles [{ x0, y0, x1, y1 }]: row strips that tile it, and its outer edges as
  // [{ a, b, nx, ny }] with n pointing out, collinear pieces joined. fill(i, j, cell, on) may cover a gap cell too.
  rectUnion(rects, inside, fill) {
    const r6 = (v) => Math.round(v * 1e6) / 1e6, uniq = (vs) => [...new Set(vs.map(r6))].sort((a, b) => a - b);
    const xs = uniq(rects.flatMap((r) => [r.x0, r.x1])), ys = uniq(rects.flatMap((r) => [r.y0, r.y1]));
    const nx = xs.length - 1, ny = ys.length - 1, cov = [];
    const isIn = inside || ((x, y) => rects.some((r) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1));
    for (let i = 0; i < nx; i++) { cov.push([]); for (let j = 0; j < ny; j++) cov[i].push(isIn((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)); }
    const on = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny && cov[i][j];
    if (fill) for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) if (!cov[i][j] && fill(xs[i + 1] - xs[i], ys[j + 1] - ys[j], on, i, j)) cov[i][j] = true;
    const tiles = [], segs = new Map();
    const add = (key, lo, hi) => { if (!segs.has(key)) segs.set(key, []); segs.get(key).push([lo, hi]); };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (!on(i, j)) continue;
      if (!on(i - 1, j)) { let k = i; while (on(k + 1, j)) k++; tiles.push({ x0: xs[i], y0: ys[j], x1: xs[k + 1], y1: ys[j + 1] }); }
      if (!on(i, j - 1)) add('n|' + ys[j], xs[i], xs[i + 1]);
      if (!on(i, j + 1)) add('s|' + ys[j + 1], xs[i], xs[i + 1]);
      if (!on(i - 1, j)) add('w|' + xs[i], ys[j], ys[j + 1]);
      if (!on(i + 1, j)) add('e|' + xs[i + 1], ys[j], ys[j + 1]);
    }
    const edges = [];
    for (const [key, list] of segs) {
      const [d, c] = key.split('|'), v = +c, merged = [];
      list.sort((a, b) => a[0] - b[0]);
      for (const s of list) { const m = merged[merged.length - 1]; if (m && s[0] <= m[1] + 1e-9) m[1] = Math.max(m[1], s[1]); else merged.push(s.slice()); }
      for (const [lo, hi] of merged) {
        if (d === 'n' || d === 's') edges.push({ a: { x: lo, y: v }, b: { x: hi, y: v }, nx: 0, ny: d === 'n' ? -1 : 1 });
        else edges.push({ a: { x: v, y: lo }, b: { x: v, y: hi }, nx: d === 'w' ? -1 : 1, ny: 0 });
      }
    }
    return { tiles, edges };
  },

  // Remove interval [a, b] from a sorted list of intervals.
  subtract(intervals, a, b) {
    const out = [];
    for (const [s, e] of intervals) {
      if (b <= s || a >= e) { out.push([s, e]); continue; }
      if (a > s) out.push([s, a]);
      if (b < e) out.push([b, e]);
    }
    return out;
  }
};
