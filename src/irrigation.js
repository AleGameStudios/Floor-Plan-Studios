// Irrigation: what lies under each patch of the plot (lawn, bed, hedge, paving, building, water), sprinkler arcs
// and coverage, pipe routing from the well to the valves and from each valve to its heads and drip lines, zone
// flows against what the well gives, and the materials list.
// Pipes are never stored. They are routed from the design whenever it changes, and the results are cached.
window.FP = window.FP || {};

(function () {
  const G = FP.geom, M = FP.model, C = FP.catalog;
  const CI = () => C.irrigation;
  const KINDS = new Set(['sprinkler', 'drip', 'zone']);

  // Ground codes of the site map
  const OUT = 0, LAWN = 1, BED = 2, HEDGE = 3, HARD = 4, BUILDING = 5, WATER = 6;
  const SITE_CODE = { pool: WATER, 'pool-oval': WATER, 'pool-kidney': WATER, plunge: WATER, spa: WATER, quincho: BUILDING, parrilla: BUILDING, soccer: LAWN, basketball: HARD, 'basketball-half': HARD, well: HARD };
  const materialCode = (m) => (m === 'lawn' ? LAWN : m === 'mulch' ? BED : m === 'hedge' ? HEDGE : m === 'water' ? WATER : HARD);
  const r2 = (v) => Math.round(v * 100) / 100;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const RAD = Math.PI / 180;

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36) + ':' + str.length;
  }
  // Small caches keyed by content, so the current design and a previewed suggestion do not evict each other.
  function cache(limit) {
    const m = new Map();
    return (key, fn) => {
      if (m.has(key)) { const v = m.get(key); m.delete(key); m.set(key, v); return v; }
      const v = fn();
      m.set(key, v);
      if (m.size > limit) m.delete(m.keys().next().value);
      return v;
    };
  }

  /* ---------- the well ---------- */
  const isWell = (it) => !!it && it.kind === 'well';
  // The well that feeds the system: the one chosen in settings, else the first one.
  function well(p) {
    const id = p.settings && p.settings.wellId;
    return p.items.find((it) => isWell(it) && it.id === id) || p.items.find(isWell) || null;
  }
  // Litres per minute one zone may draw.
  function capacity(p) { const w = well(p); return w ? w.flow * CI().use : 0; }

  /* ---------- flows ---------- */
  function headFlow(h) { const d = CI().heads[h.kind] || CI().heads.spray; return (d.pr * h.r * h.r * (h.arc / 360)) / 60; }
  function polyLen(pts, closed) {
    let L = 0;
    for (let i = 1; i < pts.length; i++) L += G.len(pts[i - 1], pts[i]);
    if (closed && pts.length > 2) L += G.len(pts[pts.length - 1], pts[0]);
    return L;
  }
  function dripFlow(d) { return (CI().drip.lph * polyLen(d.pts, d.closed)) / 60; }
  function zoneInfo(p, z) {
    const heads = p.sprinklers.filter((h) => h.zone === z.id), drips = p.drips.filter((d) => d.zone === z.id);
    const sprays = heads.filter((h) => h.kind === 'spray').length, rotors = heads.length - sprays;
    const dripLen = drips.reduce((a, d) => a + polyLen(d.pts, d.closed), 0);
    const flow = heads.reduce((a, h) => a + headFlow(h), 0) + (CI().drip.lph * dripLen) / 60;
    // water put down in one run: heads at their precipitation rate; drip as litres over the planted strip (about 0.6 m wide)
    const pr = z.kind === 'drip' ? CI().drip.lph / 0.6 : (CI().heads[z.kind] || CI().heads.spray).pr;
    return { heads, drips, sprays, rotors, dripLen, flow, mixed: (sprays > 0) + (rotors > 0) + (drips.length > 0) > 1, mm: (pr * z.minutes) / 60 };
  }

  /* ---------- the site map ---------- */
  function itemCorners(it) {
    const a = (it.rot || 0) * RAD, c = Math.cos(a), s = Math.sin(a), hw = it.w / 2, hh = it.h / 2;
    return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({ x: it.x + x * c - y * s, y: it.y + x * s + y * c }));
  }
  function wallPoly(w) {
    const v = M.wallVec(w), h = w.t / 2;
    const Q = (d, k) => ({ x: v.a.x + v.ux * d + v.nx * k, y: v.a.y + v.uy * d + v.ny * k });
    return [Q(-h, -h), Q(v.L + h, -h), Q(v.L + h, h), Q(-h, h)];
  }
  // Everything that decides what a point of the plot is, the one that wins first.
  function features(p) {
    const out = [];
    const add = (code, pts) => { if (pts && pts.length >= 3) out.push({ code, pts, b: G.bbox(pts) }); };
    for (const r of p.rooms) if (r.use !== 'outdoor') add(BUILDING, r.pts);
    for (const w of p.walls) add(BUILDING, wallPoly(w));
    for (let i = p.items.length - 1; i >= 0; i--) { const it = p.items[i]; if (SITE_CODE[it.kind] !== undefined) add(SITE_CODE[it.kind], itemCorners(it)); }
    for (const r of p.rooms) if (r.use === 'outdoor') add(HARD, r.pts);
    for (let i = p.areas.length - 1; i >= 0; i--) add(materialCode(p.areas[i].material), p.areas[i].pts);
    return out;
  }
  function classify(fs, lot, x, y) {
    if (x < 0 || y < 0 || x > lot.w || y > lot.h) return OUT;
    for (const f of fs) {
      const b = f.b;
      if (x < b.x || y < b.y || x > b.x + b.w || y > b.y + b.h) continue;
      if (G.pointInPoly({ x, y }, f.pts)) return f.code;
    }
    return LAWN; // undrawn ground is lawn
  }
  function siteKey(p) {
    return JSON.stringify([p.lot.w, p.lot.h, p.rooms.map((r) => [r.use, r.pts]), p.walls.map((w) => [w.x1, w.y1, w.x2, w.y2, w.t]),
      p.areas.map((a) => [a.material, a.pts]), p.items.filter((it) => SITE_CODE[it.kind] !== undefined).map((it) => [it.kind, it.x, it.y, it.w, it.h, it.rot || 0])]);
  }
  function cellSize(lot) {
    for (const c of [0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 8]) if ((lot.w * lot.h) / (c * c) <= 22000) return c;
    return 10;
  }
  const maps = cache(4);
  // The plot as a grid of ground codes. Returns { key, hash, fs, lot, cell, cols, rows, code }.
  function siteMap(p) {
    const key = siteKey(p);
    return maps(key, () => {
      const fs = features(p), lot = { w: p.lot.w, h: p.lot.h }, cell = cellSize(lot);
      const cols = Math.max(1, Math.ceil(lot.w / cell - 1e-9)), rows = Math.max(1, Math.ceil(lot.h / cell - 1e-9));
      const code = new Uint8Array(cols * rows);
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) code[j * cols + i] = classify(fs, lot, (i + 0.5) * cell, (j + 0.5) * cell);
      return { key, hash: hash(key), fs, lot, cell, cols, rows, code };
    });
  }
  const classifyPoint = (p, x, y) => { const m = siteMap(p); return classify(m.fs, m.lot, x, y); };
  const cellOf = (m, x, y) => clamp(Math.floor(y / m.cell), 0, m.rows - 1) * m.cols + clamp(Math.floor(x / m.cell), 0, m.cols - 1);
  const centre = (m, c) => ({ x: ((c % m.cols) + 0.5) * m.cell, y: (((c / m.cols) | 0) + 0.5) * m.cell });

  // Nearest spot at or close to (x, y) where a head can stand: lawn or a bed. null if none within 1.5 m.
  function findSpot(p, x, y) {
    const m = siteMap(p), ok = (q) => { const c = classify(m.fs, m.lot, q.x, q.y); return c === LAWN || c === BED; };
    const q0 = { x: clamp(x, 0.05, m.lot.w - 0.05), y: clamp(y, 0.05, m.lot.h - 0.05) };
    if (ok(q0)) return q0;
    for (let r = 0.15; r <= 1.5 + 1e-9; r += 0.15) {
      for (let k = 0; k < 16; k++) {
        const q = { x: G.round(q0.x + Math.cos((k * Math.PI) / 8) * r, 2), y: G.round(q0.y + Math.sin((k * Math.PI) / 8) * r, 2) };
        if (ok(q)) return q;
      }
    }
    return null;
  }

  /* ---------- arcs and coverage ---------- */
  const WET_OK = [false, true, true, true, false, false, false];
  // The arc that waters lawn and beds but not the house, the pool, paving or the neighbours: the longest run of
  // directions whose throw lands on planting. Angles in degrees clockwise from east (y grows south).
  function fitArc(p, h) {
    const m = siteMap(p), N = 72, ok = new Array(N);
    let any = false, all = true;
    for (let i = 0; i < N; i++) {
      const a = i * 5 * RAD, cx = Math.cos(a), cy = Math.sin(a);
      let good = 0, near = true;
      for (const t of [0.2, 0.45, 0.7, 0.95]) {
        if (WET_OK[classify(m.fs, m.lot, h.x + cx * h.r * t, h.y + cy * h.r * t)]) good++;
        else if (t < 0.5) near = false;
      }
      ok[i] = near && good >= 3;
      any = any || ok[i];
      all = all && ok[i];
    }
    if (all) return { dir: 0, arc: 360 };
    if (!any) return { dir: h.dir || 0, arc: h.arc || 360 };
    let best = 0, start = 0;
    for (let i = 0; i < N; i++) {
      if (!ok[i] || ok[(i + N - 1) % N]) continue; // only where a run begins
      let L = 0;
      while (L < N && ok[(i + L) % N]) L++;
      if (L > best) { best = L; start = i; }
    }
    return { dir: Math.round((((start * 5 - 2.5) % 360) + 360) % 360), arc: Math.round(clamp(best * 5, 20, 360)) };
  }
  function refit(p, heads) {
    for (const h of heads || p.sprinklers) if (h.fit !== false) Object.assign(h, fitArc(p, h));
  }
  const covers = cache(4);
  // How many heads reach each cell, and how much lawn is watered or missed and how much spray falls on hard ground.
  function coverage(p) {
    const m = siteMap(p);
    const key = m.hash + '|' + JSON.stringify(p.sprinklers.map((h) => [h.x, h.y, h.r, h.arc, h.dir]));
    return covers(key, () => {
      const hits = new Uint8Array(m.cols * m.rows), c = m.cell;
      for (const h of p.sprinklers) {
        const i0 = clamp(Math.floor((h.x - h.r) / c), 0, m.cols - 1), i1 = clamp(Math.floor((h.x + h.r) / c), 0, m.cols - 1);
        const j0 = clamp(Math.floor((h.y - h.r) / c), 0, m.rows - 1), j1 = clamp(Math.floor((h.y + h.r) / c), 0, m.rows - 1);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const dx = (i + 0.5) * c - h.x, dy = (j + 0.5) * c - h.y;
          if (dx * dx + dy * dy > h.r * h.r) continue;
          if (h.arc < 360 && (dx || dy)) {
            const rel = ((Math.atan2(dy, dx) / RAD - h.dir) % 360 + 720) % 360;
            if (rel > h.arc) continue;
          }
          const k = j * m.cols + i;
          if (hits[k] < 255) hits[k]++;
        }
      }
      let lawn = 0, covered = 0, twice = 0, sprayed = 0, over = 0;
      for (let k = 0; k < hits.length; k++) {
        const code = m.code[k];
        if (code === LAWN) { lawn++; if (hits[k]) covered++; if (hits[k] > 1) twice++; }
        if (hits[k]) { sprayed++; if (code >= HARD || code === OUT) over++; }
      }
      const a = c * c;
      return { hits, lawn: lawn * a, covered: covered * a, twice: twice * a, sprayed: sprayed * a, over: over * a };
    });
  }

  /* ---------- pipe routing ---------- */
  // Cost of laying pipe through a cell: lawn and beds are easy, paving needs a sleeve, buildings and pools only if
  // there is no other way. A turn costs extra so trenches run straight.
  const COST = [3, 1, 1, 1.5, 4, 60, 60], TURN = 0.8;
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
  let buf = null;
  // Cheapest path over the grid from any cell of the network to a target cell. Returns the cells, network first.
  function search(m, net, isTarget) {
    const S = m.cols * m.rows * 5;
    if (!buf || buf.S < S) buf = { S, dist: new Float64Array(S), prev: new Int32Array(S), seen: new Uint32Array(S), done: new Uint32Array(S), run: 0, hk: new Float64Array(1024), hv: new Int32Array(1024) };
    const B = buf, run = ++B.run;
    let n = 0;
    const up = (i) => { const k = B.hk[i], v = B.hv[i]; while (i > 0) { const pa = (i - 1) >> 1; if (B.hk[pa] <= k) break; B.hk[i] = B.hk[pa]; B.hv[i] = B.hv[pa]; i = pa; } B.hk[i] = k; B.hv[i] = v; };
    const push = (st, d, pv) => {
      if (B.seen[st] === run && B.dist[st] <= d) return;
      B.seen[st] = run; B.dist[st] = d; B.prev[st] = pv;
      if (n === B.hk.length) { const k = new Float64Array(n * 2), v = new Int32Array(n * 2); k.set(B.hk); v.set(B.hv); B.hk = k; B.hv = v; }
      B.hk[n] = d; B.hv[n] = st; up(n++);
    };
    const pop = () => {
      const v = B.hv[0], k = B.hk[0];
      n--;
      if (n > 0) {
        const lk = B.hk[n], lv = B.hv[n];
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= n) break;
          if (c + 1 < n && B.hk[c + 1] < B.hk[c]) c++;
          if (B.hk[c] >= lk) break;
          B.hk[i] = B.hk[c]; B.hv[i] = B.hv[c]; i = c;
        }
        B.hk[i] = lk; B.hv[i] = lv;
      }
      return [k, v];
    };
    for (const c of net) push(c * 5 + 4, 0, -1);
    while (n > 0) {
      const [d, st] = pop();
      if (B.done[st] === run || d > B.dist[st]) continue;
      B.done[st] = run;
      const c = (st / 5) | 0, dir = st % 5;
      if (isTarget(c)) {
        const cells = [];
        for (let s = st; s >= 0; s = B.prev[s]) cells.push((s / 5) | 0);
        return cells.reverse();
      }
      const ci = c % m.cols, cj = (c / m.cols) | 0;
      for (let k = 0; k < 4; k++) {
        const ni = ci + DX[k], nj = cj + DY[k];
        if (ni < 0 || nj < 0 || ni >= m.cols || nj >= m.rows) continue;
        const nc = nj * m.cols + ni;
        push(nc * 5 + k, d + COST[m.code[nc]] + (dir !== 4 && dir !== k ? TURN : 0), st);
      }
    }
    return null;
  }
  // Drop points in the middle of straight runs.
  function straighten(pts) {
    const out = [];
    for (const q of pts) {
      if (out.length && Math.abs(out[out.length - 1].x - q.x) < 1e-6 && Math.abs(out[out.length - 1].y - q.y) < 1e-6) continue;
      if (out.length >= 2) {
        const a = out[out.length - 2], b = out[out.length - 1];
        if (Math.abs((b.x - a.x) * (q.y - b.y) - (b.y - a.y) * (q.x - b.x)) < 1e-6) { out[out.length - 1] = q; continue; }
      }
      out.push(q);
    }
    return out;
  }
  // Short square connection from a cell centre to the exact spot.
  const stub = (a, b) => (Math.abs(a.x - b.x) < 0.02 || Math.abs(a.y - b.y) < 0.02 ? [a, b] : [a, { x: b.x, y: a.y }, b]);
  function nearestOn(pts, closed, q) {
    let best = null;
    const n = pts.length, segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const pr = G.project(q, pts[i], pts[(i + 1) % n]);
      if (!best || pr.d < best.d) best = pr;
    }
    return best ? { x: best.x, y: best.y } : pts[0];
  }
  function lineCells(m, pts, closed) {
    const out = new Set(), n = pts.length, segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = pts[i], b = pts[(i + 1) % n], L = G.len(a, b), steps = Math.max(1, Math.ceil(L / (m.cell / 2)));
      for (let k = 0; k <= steps; k++) out.add(cellOf(m, a.x + ((b.x - a.x) * k) / steps, a.y + ((b.y - a.y) * k) / steps));
    }
    return [...out];
  }
  // Grow a pipe network from root, each time out to the cheapest target still unreached (a T-junction can sit anywhere
  // on the pipe laid so far). targets: points { x, y } or drip lines { pts, closed }. Returns [{ pts, bad }].
  function steiner(m, root, targets) {
    const paths = [], rc = cellOf(m, root.x, root.y), net = new Set([rc]);
    const c0 = centre(m, rc);
    if (G.len(root, c0) > 0.02) paths.push({ pts: stub(root, c0), bad: false });
    const byCell = new Map();
    targets.forEach((t, i) => {
      for (const c of t.pts ? lineCells(m, t.pts, t.closed) : [cellOf(m, t.x, t.y)]) { if (!byCell.has(c)) byCell.set(c, []); byCell.get(c).push(i); }
    });
    const reached = targets.map(() => false);
    let left = targets.length;
    while (left > 0) {
      const cells = search(m, net, (c) => { const l = byCell.get(c); return !!l && l.some((i) => !reached[i]); });
      if (!cells) break;
      if (cells.length > 1) {
        let bad = false;
        for (let k = 1; k < cells.length - 1; k++) { const cd = m.code[cells[k]]; if (cd === BUILDING || cd === WATER) bad = true; }
        paths.push({ pts: straighten(cells.map((c) => centre(m, c))), bad });
      }
      for (const c of cells) net.add(c);
      const end = cells[cells.length - 1], ec = centre(m, end);
      for (const i of byCell.get(end)) {
        if (reached[i]) continue;
        reached[i] = true;
        left--;
        const t = targets[i], tp = t.pts ? nearestOn(t.pts, t.closed, ec) : t;
        if (G.len(tp, ec) > 0.02) paths.push({ pts: t.pts ? [ec, tp] : stub(ec, tp), bad: false });
      }
    }
    return paths;
  }
  const routes = cache(300);
  // Main line from the well to every valve, and each zone's laterals from its valve to its heads and drip lines.
  function layout(p) {
    const m = siteMap(p), w = well(p), res = { main: [], zones: {}, len: { main: 0, zones: {} } };
    const length = (paths) => paths.reduce((a, s) => a + polyLen(s.pts, false), 0);
    if (w && p.zones.length) {
      const valves = [];
      for (const z of p.zones) if (!valves.some((v) => Math.abs(v.x - z.valve.x) < 0.01 && Math.abs(v.y - z.valve.y) < 0.01)) valves.push({ x: z.valve.x, y: z.valve.y });
      res.main = routes(m.hash + '|m|' + JSON.stringify([w.x, w.y, valves]), () => steiner(m, { x: w.x, y: w.y }, valves));
      res.len.main = length(res.main);
    }
    for (const z of p.zones) {
      const heads = p.sprinklers.filter((h) => h.zone === z.id).map((h) => ({ x: h.x, y: h.y }));
      const drips = p.drips.filter((d) => d.zone === z.id).map((d) => ({ pts: d.pts, closed: d.closed }));
      if (!heads.length && !drips.length) { res.zones[z.id] = []; res.len.zones[z.id] = 0; continue; }
      const paths = routes(m.hash + '|z|' + JSON.stringify([z.valve, heads, drips]), () => steiner(m, z.valve, heads.concat(drips)));
      res.zones[z.id] = paths;
      res.len.zones[z.id] = length(paths);
    }
    return res;
  }

  /* ---------- zones ---------- */
  // Where the next valve goes: in a row with the others (one valve box), else beside the well.
  function valveSlot(p) {
    const m = siteMap(p), w = well(p), last = p.zones[p.zones.length - 1];
    const ok = (q) => { const c = classify(m.fs, m.lot, q.x, q.y); return c !== BUILDING && c !== WATER && c !== OUT; };
    const base = last ? { x: last.valve.x + 0.45, y: last.valve.y } : w ? { x: w.x + 1, y: w.y + 0.7 } : { x: Math.min(2, m.lot.w / 2), y: Math.min(2, m.lot.h / 2) };
    const fit = (q) => ({ x: G.round(clamp(q.x, 0.2, m.lot.w - 0.2), 2), y: G.round(clamp(q.y, 0.2, m.lot.h - 0.2), 2) });
    for (let k = 0; k <= 8; k++) {
      for (const [dx, dy] of k ? [[0, 0.45 * k], [0, -0.45 * k], [-0.45 * k, 0], [0.45 * k, 0]] : [[0, 0]]) {
        const q = fit({ x: base.x + dx, y: base.y + dy });
        if (ok(q)) return q;
      }
    }
    return fit(base);
  }
  function nextColor(p) {
    const used = new Set(p.zones.map((z) => z.color)), list = CI().zoneColors;
    return list.find((c) => !used.has(c)) || list[p.zones.length % list.length];
  }
  function addZone(p, kind, name) {
    kind = CI().zoneKinds[kind] ? kind : 'spray';
    const names = new Set(p.zones.map((z) => z.name));
    let n = p.zones.length + 1;
    while (names.has('Zone ' + n)) n++;
    const z = { id: M.uid('z'), name: name || 'Zone ' + n, kind, color: nextColor(p), valve: valveSlot(p), minutes: (kind === 'drip' ? CI().drip : CI().heads[kind]).minutes };
    p.zones.push(z);
    return z;
  }
  // Neighbouring groups of parts ({ x, y, f }) whose flows each stay within cap: k-means from k groups up, so each
  // group covers one patch of garden and its pipe stays short. Falls back to strips along the longer side.
  function clusters(parts, cap, k0) {
    const d2 = (a, b) => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
    for (let k = Math.max(2, k0); k <= Math.min(parts.length, k0 + 8); k++) {
      // spread the starting centres: each next one is the part farthest from those chosen
      const cs = [parts[0]];
      while (cs.length < k) cs.push(parts.reduce((best, q) => (Math.min(...cs.map((c) => d2(c, q))) > Math.min(...cs.map((c) => d2(c, best))) ? q : best), parts[0]));
      let centres = cs.map((c) => ({ x: c.x, y: c.y })), of = parts.map(() => 0);
      for (let it = 0; it < 20; it++) {
        of = parts.map((q) => centres.reduce((bi, c, i) => (d2(c, q) < d2(centres[bi], q) ? i : bi), 0));
        centres = centres.map((c, i) => {
          const mine = parts.filter((_, j) => of[j] === i);
          return mine.length ? { x: mine.reduce((a, q) => a + q.x, 0) / mine.length, y: mine.reduce((a, q) => a + q.y, 0) / mine.length } : c;
        });
      }
      // balance: move parts out of an overloaded group into the nearest group that has room
      const load = centres.map((_, i) => parts.reduce((a, q, j) => a + (of[j] === i ? q.f : 0), 0));
      for (let pass = 0; pass < parts.length * 2; pass++) {
        const o = load.findIndex((l) => l > cap + 1e-6);
        if (o < 0) break;
        let best = null;
        parts.forEach((q, j) => {
          if (of[j] !== o) return;
          centres.forEach((c, g) => {
            if (g === o || load[g] + q.f > cap + 1e-6) return;
            const cost = d2(c, q) - d2(centres[o], q);
            if (!best || cost < best.cost) best = { j, g, cost };
          });
        });
        if (!best) break;
        load[o] -= parts[best.j].f; load[best.g] += parts[best.j].f; of[best.j] = best.g;
      }
      const groups = centres.map((_, i) => parts.filter((_, j) => of[j] === i)).filter((g) => g.length);
      if (groups.every((g) => g.reduce((a, q) => a + q.f, 0) <= cap + 1e-6)) return groups;
    }
    const b = G.bbox(parts), key = b.w >= b.h ? 'x' : 'y', other = key === 'x' ? 'y' : 'x';
    const sorted = parts.slice().sort((u, v) => u[key] - v[key] || u[other] - v[other]);
    const total = parts.reduce((a, q) => a + q.f, 0), target = total / Math.ceil(total / cap), groups = [];
    let cur = [], f = 0;
    for (const q of sorted) {
      if (cur.length && (f + q.f > cap || f >= target - 1e-6)) { groups.push(cur); cur = []; f = 0; }
      cur.push(q); f += q.f;
    }
    if (cur.length) groups.push(cur);
    return groups;
  }
  // Split every zone that needs more water than the well gives into neighbouring groups that fit. Returns how many zones it added.
  function splitZones(p) {
    const cap = capacity(p);
    if (!cap) return 0;
    let made = 0;
    for (const z of p.zones.slice()) {
      const parts = p.sprinklers.filter((h) => h.zone === z.id).map((h) => ({ e: h, x: h.x, y: h.y, f: headFlow(h) }))
        .concat(p.drips.filter((d) => d.zone === z.id).map((d) => { const b = G.bbox(d.pts); return { e: d, x: b.x + b.w / 2, y: b.y + b.h / 2, f: dripFlow(d) }; }));
      const total = parts.reduce((a, q) => a + q.f, 0);
      if (total <= cap + 1e-6 || parts.length < 2) continue;
      const groups = clusters(parts, cap, Math.ceil(total / cap));
      for (let g = 1; g < groups.length; g++) {
        const nz = addZone(p, z.kind, z.name + ' ' + String.fromCharCode(65 + g));
        nz.minutes = z.minutes;
        for (const q of groups[g]) q.e.zone = nz.id;
        made++;
      }
      if (groups.length > 1 && !/ A$/.test(z.name)) z.name += ' A';
    }
    return made;
  }

  /* ---------- drip lines for hedges and beds ---------- */
  // Polygon moved inward by d (mitred corners).
  function inset(pts, d) {
    let s = 0;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a.x * b.y - b.x * a.y; }
    const sg = s >= 0 ? 1 : -1, n = pts.length;
    return pts.map((b, i) => {
      const a = pts[(i - 1 + n) % n], c = pts[(i + 1) % n];
      const l1 = G.len(a, b) || 1, l2 = G.len(b, c) || 1;
      const n1 = { x: (-(b.y - a.y) / l1) * sg, y: ((b.x - a.x) / l1) * sg }, n2 = { x: (-(c.y - b.y) / l2) * sg, y: ((c.x - b.x) / l2) * sg };
      let mx = n1.x + n2.x, my = n1.y + n2.y;
      const ml = Math.hypot(mx, my) || 1;
      mx /= ml; my /= ml;
      const k = d / Math.max(0.35, mx * n1.x + my * n1.y);
      return { x: G.round(b.x + mx * k, 2), y: G.round(b.y + my * k, 2) };
    });
  }
  // A drip line laid in a hedge or bed: one line down a narrow hedge, a zig-zag 0.5 m apart in wider rectangles,
  // a loop just inside the edge of other shapes.
  function dripFor(a) {
    const pts = G.simplify(a.pts);
    if (G.isAxisRect(pts)) {
      const b = G.bbox(pts), horiz = b.w >= b.h, long = horiz ? b.w : b.h, short = horiz ? b.h : b.w;
      const end = Math.min(0.2, long / 4), n = short <= 0.8 ? 1 : Math.max(2, Math.round(short / 0.5));
      const out = [];
      for (let k = 0; k < n; k++) {
        const off = (short * (k + 0.5)) / n;
        let u0 = end, u1 = long - end;
        if (k % 2) [u0, u1] = [u1, u0];
        for (const u of [u0, u1]) out.push(horiz ? { x: G.round(b.x + u, 2), y: G.round(b.y + off, 2) } : { x: G.round(b.x + off, 2), y: G.round(b.y + u, 2) });
      }
      return { pts: out, closed: false };
    }
    const per = polyLen(pts, true), t = per > 0 ? (2 * G.area(pts)) / per : 0.5;
    return { pts: inset(pts, clamp(t / 4, 0.08, 0.3)), closed: true };
  }
  // Does a drip line already run in this area?
  const hasDrip = (p, a) => p.drips.some((d) => d.pts.filter((q) => G.pointInPoly(q, a.pts)).length >= Math.max(1, d.pts.length / 2));
  // Lay drip lines in every hedge (and bed) that has none yet, in a drip zone. Returns the new drip lines.
  function dripAreas(p, o) {
    o = o || {};
    const want = p.areas.filter((a) => (a.material === 'hedge' || (o.beds && a.material === 'mulch')) && !hasDrip(p, a));
    if (!want.length) return [];
    let z = p.zones.find((q) => q.id === o.zone && q.kind === 'drip') || p.zones.find((q) => q.kind === 'drip');
    if (!z) z = addZone(p, 'drip', o.beds ? 'Hedges & beds' : 'Hedges');
    const made = want.map((a) => Object.assign({ id: M.uid('d'), zone: z.id }, dripFor(a)));
    p.drips.push(...made);
    return made;
  }

  /* ---------- materials and checks ---------- */
  // PE pipe size that keeps water under about 1.5 m/s.
  const pipeSize = (f) => (f <= 19 ? 20 : f <= 31 ? 25 : f <= 52 ? 32 : f <= 82 ? 40 : f <= 128 ? 50 : 63);
  function materials(p) {
    const lay = layout(p), rows = [], pipes = new Map();
    const addPipe = (d, len) => { if (len > 0.01) pipes.set(d, (pipes.get(d) || 0) + len); };
    const infos = p.zones.map((z) => ({ z, i: zoneInfo(p, z) }));
    const maxFlow = infos.reduce((a, q) => Math.max(a, q.i.flow), 0);
    addPipe(Math.max(25, pipeSize(maxFlow)), lay.len.main);
    for (const { z, i } of infos) addPipe(pipeSize(i.flow), lay.len.zones[z.id] || 0);
    for (const [d, len] of [...pipes.entries()].sort((a, b) => b[0] - a[0])) rows.push(['PE pipe ' + d + ' mm', len.toFixed(1) + ' m']);
    const drip = p.drips.reduce((a, d) => a + polyLen(d.pts, d.closed), 0);
    if (drip) rows.push(['Drip line 16 mm', drip.toFixed(1) + ' m']);
    const sprays = p.sprinklers.filter((h) => h.kind === 'spray').length, rotors = p.sprinklers.length - sprays;
    if (sprays) rows.push(['Pop-up spray heads', String(sprays)]);
    if (rotors) rows.push(['Rotors', String(rotors)]);
    if (p.zones.length) {
      rows.push(['Solenoid valves', String(p.zones.length)]);
      rows.push(['Valve boxes', String(Math.ceil(p.zones.length / 4))]);
      rows.push(['Controller', p.zones.length + '+ stations']);
    }
    const dz = p.zones.filter((z) => z.kind === 'drip').length;
    if (dz) rows.push(['Drip filter + pressure regulator', String(dz)]);
    return rows;
  }
  function checks(p) {
    const out = [], w = well(p), cap = capacity(p), lay = layout(p);
    if (!w) out.push('Place the water well: the main pipe starts there.');
    for (const z of p.zones) {
      const i = zoneInfo(p, z);
      if (!i.heads.length && !i.drips.length) out.push(z.name + ' has no sprinklers or drip lines yet.');
      if (cap && i.flow > cap + 0.05) out.push(z.name + ' needs ' + i.flow.toFixed(1) + ' L/min; the well gives ' + cap.toFixed(1) + ' L/min to one zone. Split it or use smaller nozzles.');
      if (i.mixed) out.push(z.name + ' mixes ' + [i.sprays && 'sprays', i.rotors && 'rotors', i.drips.length && 'drip'].filter(Boolean).join(' and ') + ': they water at different rates, so give each its own zone.');
      if ((lay.zones[z.id] || []).some((s) => s.bad)) out.push('A pipe of ' + z.name + ' has to pass under a building or the pool. Move its valve or heads.');
    }
    if (lay.main.some((s) => s.bad)) out.push('The main line has to pass under a building or the pool. Move the well or the valves.');
    const loose = p.sprinklers.filter((h) => !h.zone).length + p.drips.filter((d) => !d.zone).length;
    if (loose) out.push(loose + ' part' + (loose === 1 ? ' has' : 's have') + ' no zone. Select ' + (loose === 1 ? 'it' : 'them') + ' and choose a zone.');
    const misplaced = p.sprinklers.filter((h) => { const c = classifyPoint(p, h.x, h.y); return c !== LAWN && c !== BED; }).length;
    if (misplaced) out.push(misplaced + ' sprinkler' + (misplaced === 1 ? ' stands' : 's stand') + ' on paving, in a hedge or inside a building.');
    if (w) {
      const usesRotors = p.sprinklers.some((h) => h.kind === 'rotor'), usesSprays = p.sprinklers.some((h) => h.kind === 'spray');
      if (usesRotors && w.pressure < 2.5) out.push('Rotors need about 2.5 bar; the well gives ' + w.pressure + ' bar.');
      else if (usesSprays && w.pressure < 2) out.push('Spray heads need about 2 bar; the well gives ' + w.pressure + ' bar.');
    }
    if (p.sprinklers.length) {
      const c = coverage(p);
      if (c.lawn > 1 && c.covered / c.lawn < 0.85) out.push('Only ' + Math.round((c.covered / c.lawn) * 100) + '% of the lawn gets water. Turn on Dry spots to see where.');
    }
    return out;
  }

  /* ---------- for Claude: the plot as text ---------- */
  // A character map of the plot, row 0 at the north edge.
  function asciiMap(p) {
    const m = siteMap(p), lot = m.lot, big = Math.max(lot.w, lot.h);
    const cell = big <= 40 ? 0.5 : big <= 80 ? 1 : big <= 160 ? 2 : Math.ceil(big / 80);
    const cols = Math.ceil(lot.w / cell - 1e-9), rows = Math.ceil(lot.h / cell - 1e-9), CH = ['?', '.', 'b', 'h', '#', 'H', '~'];
    const grid = [];
    for (let j = 0; j < rows; j++) { const row = []; for (let i = 0; i < cols; i++) row.push(CH[classify(m.fs, lot, (i + 0.5) * cell, (j + 0.5) * cell)]); grid.push(row); }
    const mark = (x, y, ch, over) => { const i = Math.floor(x / cell), j = Math.floor(y / cell); if (i >= 0 && j >= 0 && i < cols && j < rows && over.includes(grid[j][i])) grid[j][i] = ch; };
    for (const pl of p.plants) mark(pl.x, pl.y, pl.kind === 'shrub' || pl.kind === 'flowers' ? 's' : 'T', '.bh');
    const w = well(p);
    if (w) mark(w.x, w.y, 'W', '.bh#');
    let tens = '    ', ones = '    ';
    for (let i = 0; i < cols; i++) { tens += i % 10 === 0 ? String(Math.floor(i / 10) % 10) : ' '; ones += String(i % 10); }
    const lines = [tens, ones].concat(grid.map((row, j) => String(j).padStart(3) + ' ' + row.join('')));
    return { cell, cols, rows, text: lines.join('\n') };
  }
  // Connected patches of lawn, largest first: { area, bbox }.
  function lawnRegions(p) {
    const m = siteMap(p), seen = new Uint8Array(m.cols * m.rows), out = [];
    for (let k0 = 0; k0 < seen.length; k0++) {
      if (seen[k0] || m.code[k0] !== LAWN) continue;
      const stack = [k0];
      seen[k0] = 1;
      let n = 0, i0 = Infinity, i1 = -1, j0 = Infinity, j1 = -1;
      while (stack.length) {
        const k = stack.pop(), i = k % m.cols, j = (k / m.cols) | 0;
        n++; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
        for (let d = 0; d < 4; d++) {
          const ni = i + DX[d], nj = j + DY[d];
          if (ni < 0 || nj < 0 || ni >= m.cols || nj >= m.rows) continue;
          const nk = nj * m.cols + ni;
          if (!seen[nk] && m.code[nk] === LAWN) { seen[nk] = 1; stack.push(nk); }
        }
      }
      const area = n * m.cell * m.cell;
      if (area >= 1) out.push({ area, bbox: { x: r2(i0 * m.cell), y: r2(j0 * m.cell), w: r2((i1 - i0 + 1) * m.cell), h: r2((j1 - j0 + 1) * m.cell) } });
    }
    return out.sort((a, b) => b.area - a.area);
  }

  FP.irrigation = {
    KINDS, OUT, LAWN, BED, HEDGE, HARD, BUILDING, WATER, SITE_CODE,
    isWell, well, capacity, headFlow, dripFlow, polyLen, zoneInfo,
    siteMap, classifyPoint, findSpot, fitArc, refit, coverage, layout,
    addZone, valveSlot, nextColor, splitZones, dripFor, dripAreas, hasDrip,
    pipeSize, materials, checks, asciiMap, lawnRegions, itemCorners
  };
})();
