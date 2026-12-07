// Structure: the frame of the house in wood or light-gauge steel, worked out from its walls, openings and roof.
// Nothing here is stored except the settings (settings.frame) and the pieces added by hand (members): the frame is
// rebuilt from the design whenever it is shown.
//
// A wall gets a bottom plate (cut at doors), one or two top plates, studs at the chosen spacing, a king and a jack
// stud each side of every opening, a header over it, a sill under a window, cripple studs above and below, and rows
// of noggins between the studs. The roof gets rafters down every slope, boards along the ridges, hips and valleys,
// and joists across the top of the walls (a flat roof gets joists only).
//
// Every piece is { type, a, b, n, dn, du, wall?, id? }: a and b are the ends of its centre line as { x, y, h } (plan
// metres and height), n is a level unit vector across it, dn its size along n and du its size the other way.
window.FP = window.FP || {};

(function () {
  const G = FP.geom, M = FP.model;
  const MATERIALS = { wood: { label: 'Wood' }, steel: { label: 'Steel' } };
  // t: thickness along the wall, d: depth across it
  const SECTIONS = {
    wood: { '2x4': { label: '2 × 4 (38 × 89 mm)', t: 0.038, d: 0.089 }, '2x6': { label: '2 × 6 (38 × 140 mm)', t: 0.038, d: 0.14 } },
    steel: { c90: { label: 'C 90 (90 × 40 mm)', t: 0.04, d: 0.09 }, c140: { label: 'C 140 (140 × 40 mm)', t: 0.04, d: 0.14 } }
  };
  const SPACINGS = [0.3, 0.4, 0.6];
  const DEFAULTS = { material: 'wood', section: '2x4', spacing: 0.4, noggins: 1, doubleTop: true, roof: true, roofSpacing: 0.6 };
  const TYPES = {
    stud: 'Studs', king: 'King studs (beside openings)', jack: 'Jack studs (under headers)', cripple: 'Cripple studs', plate: 'Plates',
    noggin: 'Noggins', header: 'Headers', sill: 'Window sills', rafter: 'Rafters', ridge: 'Ridge, hip and valley boards', joist: 'Joists', custom: 'Added by hand'
  };
  const FLOOR = 0.04;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const fin = (v) => typeof v === 'number' && isFinite(v);

  function normalize(p) {
    const F = p.settings.frame = Object.assign({}, DEFAULTS, p.settings.frame || {});
    if (!MATERIALS[F.material]) F.material = 'wood';
    if (!SECTIONS[F.material][F.section]) F.section = Object.keys(SECTIONS[F.material])[0];
    F.spacing = clamp(+F.spacing || 0.4, 0.2, 1.2);
    F.roofSpacing = clamp(+F.roofSpacing || 0.6, 0.3, 1.2);
    F.noggins = clamp(Math.round(+F.noggins || 0), 0, 4);
    F.doubleTop = F.doubleTop !== false;
    F.roof = F.roof !== false;
    const walls = new Set(p.walls.map((w) => w.id));
    p.members = (p.members || []).filter((m) => m && typeof m.id === 'string' && walls.has(m.wall) && (m.kind === 'v' || m.kind === 'h'));
    for (const m of p.members) {
      if (m.kind === 'v') { m.pos = fin(m.pos) ? m.pos : 0; m.y0 = fin(m.y0) ? Math.max(0, m.y0) : 0; m.y1 = fin(m.y1) ? m.y1 : 99; }
      else { m.y = fin(m.y) ? Math.max(0, m.y) : 1.2; m.from = fin(m.from) ? Math.max(0, m.from) : 0; m.to = fin(m.to) ? m.to : 999; }
    }
  }
  const section = (p) => { const F = p.settings.frame; return SECTIONS[F.material][F.section] || Object.values(SECTIONS[F.material])[0]; };
  const topPlates = (p) => (p.settings.frame.material === 'wood' && p.settings.frame.doubleTop ? 2 : 1);

  function wallFrame(p, w, base, top, out) {
    const F = p.settings.frame, sec = section(p), v = M.wallVec(w), L = v.L;
    if (L < 0.15) return;
    const ts = sec.t, d = Math.min(sec.d, Math.max(0.05, w.t)), n = { x: v.nx, y: v.ny }, nTop = topPlates(p);
    const yb = base + ts, yt = top - nTop * ts;
    const P = (s, h) => ({ x: v.a.x + v.ux * s, y: v.a.y + v.uy * s, h });
    const inL = (s) => clamp(s, ts / 2, L - ts / 2);
    const H = (type, s0, s1, h, du, extra) => { s0 = clamp(s0, 0, L); s1 = clamp(s1, 0, L); if (s1 - s0 > 0.02) out.push(Object.assign({ type, a: P(s0, h), b: P(s1, h), n, dn: d, du: du || ts, wall: w.id }, extra)); };
    const V = (type, s, h0, h1, extra) => { if (h1 - h0 > 0.02) out.push(Object.assign({ type, a: P(inL(s), h0), b: P(inL(s), h1), n, dn: d, du: ts, wall: w.id }, extra)); };

    const ops = p.openings.filter((o) => o.wall === w.id).map((o) => {
      const g = M.openingGeo(p, o);
      if (!g) return null;
      const sill = base + Math.max(0, o.sill || 0), head = Math.min(yt, sill + (o.h || 2.1)), wd = g.to - g.from;
      const hd = Math.max(0, Math.min(wd <= 1.2 ? 0.14 : wd <= 2.4 ? 0.19 : 0.24, yt - head));
      return { from: g.from, to: g.to, sill, head, hd, door: (o.sill || 0) < 0.05 };
    }).filter(Boolean).sort((a, b) => a.from - b.from);

    // plates: the bottom one stops at doors
    let solid = [[0, L]];
    for (const op of ops) if (op.door) solid = G.subtract(solid, op.from, op.to);
    // (role: which plate it is, for the build guide; with two top plates the upper one, the cap, goes on last)
    for (const [a, b] of solid) H('plate', a, b, base + ts / 2, ts, { role: 'bottom' });
    for (let k = 0; k < nTop; k++) H('plate', 0, L, top - ts / 2 - k * ts, ts, { role: k === nTop - 1 ? 'top' : 'cap' });

    // full-height studs: beside each opening first, then the regular spacing
    const full = [];
    const stud = (s, type) => { s = inL(s); if (full.some((q) => Math.abs(q - s) < ts * 0.9)) return; full.push(s); V(type, s, yb, yt); };
    for (const op of ops) {
      stud(op.from - ts * 1.5, 'king'); stud(op.to + ts * 1.5, 'king');
      V('jack', op.from - ts / 2, op.door ? base : yb, op.head); V('jack', op.to + ts / 2, op.door ? base : yb, op.head);
      if (op.hd > 0.03) H('header', op.from - ts, op.to + ts, op.head + op.hd / 2, op.hd);
      if (!op.door) H('sill', op.from, op.to, op.sill - ts / 2);
    }
    const near = (s) => ops.find((op) => s > op.from - ts * 2 - 1e-6 && s < op.to + ts * 2 + 1e-6);
    const grid = [];
    for (let s = ts / 2; s < L - ts / 2 - 0.05; s += F.spacing) grid.push(s);
    grid.push(L - ts / 2);
    for (const s of grid) {
      const op = near(s);
      if (!op) { stud(s, 'stud'); continue; }
      if (s > op.from + ts && s < op.to - ts) { // inside the opening: short studs above the header and below the sill
        if (yt - op.head - op.hd > 0.06) V('cripple', s, op.head + op.hd, yt); // not a sliver over a header that nearly reaches the plate
        if (!op.door) V('cripple', s, yb, op.sill - ts);
      }
    }
    // noggins between neighbouring studs, each row staggered so both ends can be nailed
    full.sort((a, b) => a - b);
    for (let k = 1; k <= F.noggins; k++) {
      const h = yb + ((yt - yb) * k) / (F.noggins + 1);
      for (let i = 0; i + 1 < full.length; i++) {
        const s0 = full[i] + ts / 2, s1 = full[i + 1] - ts / 2;
        if (s1 - s0 < 0.08 || near((s0 + s1) / 2)) continue;
        H('noggin', s0, s1, h + (i % 2 ? ts : 0));
      }
    }
    // pieces added by hand
    for (const m of p.members) {
      if (m.wall !== w.id) continue;
      if (m.kind === 'v') V('custom', m.pos, base + clamp(m.y0, 0, top - base), Math.min(top, base + m.y1), { id: m.id });
      else H('custom', m.from, m.to, clamp(base + m.y, base + ts / 2, top - ts / 2), ts, { id: m.id });
    }
  }

  // Joists across the top of the walls, over rectangles that tile the building.
  function joists(tiles, alongX, sp, h, ts, du, out) {
    for (const t of tiles) {
      const lo = alongX ? t.y0 : t.x0, hi = alongX ? t.y1 : t.x1;
      for (let c = Math.ceil((lo + 0.02) / sp) * sp; c < hi - 0.02; c += sp) {
        out.push(alongX
          ? { type: 'joist', a: { x: t.x0, y: c, h }, b: { x: t.x1, y: c, h }, n: { x: 0, y: 1 }, dn: ts, du }
          : { type: 'joist', a: { x: c, y: t.y0, h }, b: { x: c, y: t.y1, h }, n: { x: 1, y: 0 }, dn: ts, du });
      }
    }
  }
  // Joists and rafters are laid out over the rectangles and roof pieces that tile the building, which cuts each one
  // where two of those meet. A board does not stop there: lengths that carry straight on from one another become one.
  function joinRuns(list) {
    const e = 0.004, near = (a, b) => Math.abs(a.x - b.x) < e && Math.abs(a.y - b.y) < e && Math.abs(a.h - b.h) < e;
    const dir = (m) => { const L = length(m) || 1; return { x: (m.b.x - m.a.x) / L, y: (m.b.y - m.a.y) / L, h: (m.b.h - m.a.h) / L }; };
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < list.length && !again; i++) {
        for (let j = 0; j < list.length; j++) {
          const m = list[i], q = list[j];
          if (i === j || m.type !== q.type || !near(m.b, q.a)) continue;
          const d0 = dir(m), d1 = dir(q);
          if (d0.x * d1.x + d0.y * d1.y + d0.h * d1.h < 0.9999) continue; // a bend (two slopes meeting), not one board
          m.b = q.b; list.splice(j, 1); again = true;
          break;
        }
      }
    }
    return list;
  }
  function roofFrame(p, top, all) {
    const out = [];
    const F = p.settings.frame, R = p.settings.roof, sec = section(p), ts = sec.t, du = Math.max(0.14, sec.d), sp = F.roofSpacing;
    const flat = R.type === 'flat' || R.type === 'parapet';
    for (const grp of M.roofGroups(p)) {
      if (flat) {
        const b = grp.bounds;
        joists(M.roofArea(grp, 'walls', 0).base, b.w <= b.h, sp, top + du / 2, ts, du, out); // across the shorter side
        continue;
      }
      const plan = M.roofPlan(p, grp);
      for (const f of M.roofPieces(plan)) {
        const q = f.plane, gl = Math.hypot(q.a, q.b);
        if (gl < 1e-6) continue;
        const g = { x: q.a / gl, y: q.b / gl }, pr = { x: -g.y, y: g.x }, drop = (du / 2 + 0.012) * Math.sqrt(1 + gl * gl);
        let c0 = Infinity, c1 = -Infinity, t0 = Infinity, t1 = -Infinity;
        for (const v of f.pts) {
          const c = v.x * pr.x + v.y * pr.y, t = v.x * g.x + v.y * g.y;
          c0 = Math.min(c0, c); c1 = Math.max(c1, c); t0 = Math.min(t0, t); t1 = Math.max(t1, t);
        }
        const at = (v) => ({ x: v.x, y: v.y, h: top + q.a * v.x + q.b * v.y + q.c - drop });
        // rafters keep one spacing across the whole roof, whichever piece of it they fall in
        for (let c = Math.ceil((c0 + 1e-6) / sp) * sp; c < c1 - 1e-6; c += sp) {
          const s = G.clipSeg({ x: pr.x * c + g.x * (t0 - 1), y: pr.y * c + g.y * (t0 - 1) }, { x: pr.x * c + g.x * (t1 + 1), y: pr.y * c + g.y * (t1 + 1) }, f.pts);
          if (s && G.len(s[0], s[1]) > 0.1) out.push({ type: 'rafter', a: at(s[0]), b: at(s[1]), n: pr, dn: ts, du });
        }
      }
      for (const [a, b] of M.roofRidges(plan)) {
        const L = G.len(a, b);
        if (L < 0.1) continue;
        const at = (v) => ({ x: v.x, y: v.y, h: top + M.roofZ(plan, v.x, v.y) - 0.11 });
        out.push({ type: 'ridge', a: at(a), b: at(b), n: { x: -(b.y - a.y) / L, y: (b.x - a.x) / L }, dn: ts, du: 0.19 });
      }
      joists(plan.base, !plan.alongX, sp, top + du / 2, ts, du, out); // ceiling joists run with the rafters
    }
    for (const m of joinRuns(out)) all.push(m);
  }

  // The whole frame. o.floor is the finished floor level the walls stand on.
  function build(p, o) {
    const base = (o && o.floor) != null ? o.floor : FLOOR, top = base + p.settings.wallH, out = [];
    for (const w of p.walls) if (!(o && o.only) || w.id === o.only) wallFrame(p, w, base, top, out);
    if (p.settings.frame.roof && !(o && o.noRoof)) roofFrame(p, top, out);
    return out;
  }
  const length = (m) => Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y, m.b.h - m.a.h);
  // Materials list: pieces and metres per type, and the total.
  function takeoff(members) {
    const rows = new Map();
    let total = 0;
    for (const m of members) {
      const r = rows.get(m.type) || { type: m.type, label: TYPES[m.type] || m.type, count: 0, length: 0 };
      r.count++; r.length += length(m); total += length(m);
      rows.set(m.type, r);
    }
    return { rows: Object.keys(TYPES).map((t) => rows.get(t)).filter(Boolean), count: members.length, length: total };
  }
  // Where a piece added by hand meets existing wood instead of running through it: an upright runs from the top of
  // whatever is below it to the underside of whatever is above it (the bottom plate to the top plates, or a header
  // to a sill, or two things added by hand); a level piece runs between the faces of whichever studs flank it, at
  // the height it sits — the same rule noggins already follow. All of this reads the wall's own pieces fresh each
  // time (wallFaces), so it adapts as the design changes and sees pieces already added by hand too.
  const along = (v, q) => (q.x - v.a.x) * v.ux + (q.y - v.a.y) * v.uy;
  function wallPieces(p, wall) { return build(p, { floor: FLOOR, only: wall.id, noRoof: true }).filter((m) => m.wall === wall.id); }
  // flats: the wall's horizontal pieces (plates, headers, sills, noggins, a level piece added by hand), as the
  // along-wall span they cover and the top/bottom faces they present. posts: its vertical pieces (studs, king,
  // jack, cripple, an upright added by hand), as the height range they cover and the faces on either side of them.
  function wallFaces(p, wall) {
    const v = M.wallVec(wall), flats = [], posts = [];
    for (const m of wallPieces(p, wall)) {
      if (Math.abs(m.a.h - m.b.h) < 1e-4) {
        const s0 = along(v, m.a), s1 = along(v, m.b);
        flats.push({ s0: Math.min(s0, s1), s1: Math.max(s0, s1), f0: m.a.h - m.du / 2, f1: m.a.h + m.du / 2 });
      } else {
        const h0 = Math.min(m.a.h, m.b.h), h1 = Math.max(m.a.h, m.b.h), sp = along(v, m.a);
        posts.push({ h0, h1, f0: sp - m.du / 2, f1: sp + m.du / 2 });
      }
    }
    return { v, flats, posts };
  }
  // Where along a wall something screwed to the frame can go at a height: the centres of the vertical pieces (studs,
  // king, jack and cripple studs, uprights added by hand) that reach that height, clear of door and window openings.
  // Returns the one nearest to s, or s itself (kept on the wall) when nothing reaches. faces: wallFaces(p, wall),
  // when the caller has it already.
  function nearestStud(p, wall, s, hRel, faces) {
    const f = faces || wallFaces(p, wall), y = FLOOR + hRel, e = 1e-3;
    const spans = p.openings.filter((o) => o.wall === wall.id).map((o) => M.openingGeo(p, o)).filter(Boolean).map((g) => [g.from, g.to]);
    let best = null;
    for (const q of f.posts) {
      if (y < q.h0 - e || y > q.h1 + e) continue;
      const c = (q.f0 + q.f1) / 2;
      if (c < 0.08 || c > f.v.L - 0.08) continue;
      if (spans.some(([a, b]) => c > a - 0.045 && c < b + 0.045)) continue;
      if (best == null || Math.abs(c - s) < Math.abs(best - s)) best = c;
    }
    return best == null ? clamp(s, 0.08, Math.max(0.08, f.v.L - 0.08)) : Math.round(best * 1000) / 1000;
  }
  // Nudge a point that landed inside a piece (between lo and hi) out to whichever face is nearer, so it never ends
  // up straddling existing wood.
  const dodge = (at, lo, hi, e) => (at > lo + e && at < hi - e ? (at - lo < hi - at ? lo - e : hi + e) : at);

  function uprightSpan(p, wall, s, yRel) {
    const { flats } = wallFaces(p, wall), base = FLOOR, top = base + p.settings.wallH, e = 1e-3;
    const hs = flats.filter((f) => s > f.s0 - e && s < f.s1 + e);
    let yAbs = base + clamp(yRel, 0, p.settings.wallH);
    for (const f of hs) yAbs = dodge(yAbs, f.f0, f.f1, e);
    let lo = base, hi = top;
    for (const f of hs) { if (f.f1 <= yAbs + e) lo = Math.max(lo, f.f1); if (f.f0 >= yAbs - e) hi = Math.min(hi, f.f0); }
    hi = Math.max(hi, lo + 0.05);
    return { y0: lo - base, y1: hi - base };
  }
  function levelSpan(p, wall, s, yRel) {
    const { v, posts } = wallFaces(p, wall), base = FLOOR, yAbs = base + clamp(yRel, 0.05, p.settings.wallH - 0.05), e = 1e-3;
    const vs = posts.filter((f) => yAbs > f.h0 - e && yAbs < f.h1 + e);
    let sPos = clamp(s, 0, v.L);
    for (const f of vs) sPos = dodge(sPos, f.f0, f.f1, e);
    let lo = 0, hi = v.L;
    for (const f of vs) { if (f.f1 <= sPos + e) lo = Math.max(lo, f.f1); if (f.f0 >= sPos - e) hi = Math.min(hi, f.f0); }
    hi = Math.max(hi, lo + 0.05);
    return { from: lo, to: hi };
  }
  // A piece added by hand on a wall: an upright at pos, or a level piece at height y (above the floor). Its ends
  // snap to whatever framing is already there (uprightSpan, levelSpan), the way a real stud or noggin would be cut.
  // This is the one-click default; drawUpright/drawLevel take over once the piece is dragged out by hand.
  function newMember(p, wall, kind, s, y) {
    const v = M.wallVec(wall), r = (x) => Math.round(x * 100) / 100, pos = clamp(s, 0, v.L);
    if (kind === 'v') { const sp = uprightSpan(p, wall, pos, y); return { id: M.uid('m'), wall: wall.id, kind: 'v', pos: r(pos), y0: r(sp.y0), y1: r(sp.y1) }; }
    const sp = levelSpan(p, wall, pos, y);
    return { id: M.uid('m'), wall: wall.id, kind: 'h', y: r(clamp(y, 0.05, p.settings.wallH - 0.05)), from: r(sp.from), to: r(sp.to) };
  }
  // Drawing a piece by hand, from where the press began (yStartRel / sStartRel) to wherever the pointer now is
  // (yNowRel / sNowRel): the anchor end is nudged clear of whatever it started inside, and the moving end stops at
  // the next piece of wood in that direction — unless passThrough (the pointer's Alt key) lets it run on past, to
  // make a longer piece that crosses other framing.
  function drawUpright(p, wall, s, yStartRel, yNowRel, passThrough) {
    const { flats } = wallFaces(p, wall), base = FLOOR, top = base + p.settings.wallH, e = 1e-3;
    const hs = flats.filter((f) => s > f.s0 - e && s < f.s1 + e);
    let y0 = base + clamp(yStartRel, 0, p.settings.wallH);
    if (!passThrough) for (const f of hs) y0 = dodge(y0, f.f0, f.f1, e);
    let y1 = base + clamp(yNowRel, 0, p.settings.wallH);
    const up = y1 >= y0;
    if (!passThrough) {
      let stop = up ? top : base;
      for (const f of hs) { if (up && f.f0 > y0 + e) stop = Math.min(stop, f.f0); if (!up && f.f1 < y0 - e) stop = Math.max(stop, f.f1); }
      y1 = up ? Math.min(y1, stop) : Math.max(y1, stop);
    }
    const lo = Math.min(y0, y1), hi = Math.max(y0, y1);
    return { y0: lo - base, y1: Math.max(hi, lo + 0.05) - base };
  }
  function drawLevel(p, wall, sStartRel, sNowRel, yRel, passThrough) {
    const { v, posts } = wallFaces(p, wall), base = FLOOR, yAbs = base + clamp(yRel, 0.05, p.settings.wallH - 0.05), e = 1e-3;
    const vs = posts.filter((f) => yAbs > f.h0 - e && yAbs < f.h1 + e);
    let s0 = clamp(sStartRel, 0, v.L);
    if (!passThrough) for (const f of vs) s0 = dodge(s0, f.f0, f.f1, e);
    let s1 = clamp(sNowRel, 0, v.L);
    const right = s1 >= s0;
    if (!passThrough) {
      let stop = right ? v.L : 0;
      for (const f of vs) { if (right && f.f0 > s0 + e) stop = Math.min(stop, f.f0); if (!right && f.f1 < s0 - e) stop = Math.max(stop, f.f1); }
      s1 = right ? Math.min(s1, stop) : Math.max(s1, stop);
    }
    const lo = Math.min(s0, s1), hi = Math.max(s0, s1);
    return { from: lo, to: Math.max(hi, lo + 0.05) };
  }
  // How far the bottom and top of a piece (at along-wall position s, height y0 to y1 above the floor) are from the
  // floor or the nearest wood below, and the ceiling or the nearest wood above — the readout shown while it is
  // drawn or moved.
  function gaps(p, wall, s, y0, y1) {
    const { flats } = wallFaces(p, wall), base = FLOOR, top = base + p.settings.wallH, e = 1e-3;
    const hs = flats.filter((f) => s > f.s0 - e && s < f.s1 + e);
    let lo = base, hi = top;
    for (const f of hs) { if (f.f1 <= base + y0 + e) lo = Math.max(lo, f.f1); if (f.f0 >= base + y1 - e) hi = Math.min(hi, f.f0); }
    return { below: base + y0 - lo, belowWood: lo > base + e, above: hi - (base + y1), aboveWood: hi < top - e };
  }

  /* ---------- build guide ---------- */
  // The frame as a sequence of steps, in the order it goes up, with the screws that hold each joint.
  //   steps[i]  { n, key, title, sub, text: [paragraphs], pieces: [index into pieces], screws: [{ key, a, b }] (head at
  //             a, tip at b, both { x, y, h }), fix: [{ key, n, label, spec, color, how }], cuts: [{ label, n, len }],
  //             marks: [{ a, b }] and pin (stud positions pencilled on a bottom plate, and the end they are measured
  //             from), studs: [metres from that end], box: { x0, y0, x1, y1 }, az (camera bearing that faces it) }
  //   pieces    FP.framing.build(), each with .step
  //   groups    [{ label, sub, from, to }] the steps of one wall, or one stage of the roof
  //   totals    { key: count } fasteners for the whole frame; spec: what each key is
  // A joint's screws belong to whichever of its two pieces goes up later. Walls are stick-built in place: plate, studs,
  // top plate, openings, noggins; then the walls are tied together, then joists, ridge and rafters.
  const FIX = {
    wood: {
      anchor: { label: 'Floor anchors', spec: '10 × 100 mm anchor bolts or concrete screws (6 × 120 mm structural screws into a timber floor)', color: '#111827' },
      frame: { label: 'Frame screws', spec: '5 × 90 mm structural wood screws (or 90 mm framing nails)', color: '#e11d48' },
      lap: { label: 'Face screws', spec: '5 × 70 mm structural wood screws', color: '#7c3aed' },
      roof: { label: 'Roof screws', spec: '6 × 120 mm structural screws, plus a metal tie at every rafter foot', color: '#0f766e' }
    },
    steel: {
      anchor: { label: 'Floor anchors', spec: '8 × 60 mm concrete anchors through the track', color: '#111827' },
      frame: { label: 'Frame screws', spec: '4.8 × 16 mm self-drilling wafer-head screws', color: '#e11d48' },
      lap: { label: 'Face screws', spec: '4.8 × 19 mm self-drilling hex-head screws', color: '#7c3aed' },
      roof: { label: 'Roof screws', spec: '5.5 × 25 mm self-drilling hex-head screws, plus a cleat at every rafter foot', color: '#0f766e' }
    }
  };
  const PIECE = { stud: 'Stud', king: 'King stud', jack: 'Jack stud', cripple: 'Cripple stud', plate: 'Plate', noggin: 'Noggin', header: 'Header', sill: 'Sill', rafter: 'Rafter', ridge: 'Ridge, hip or valley board', joist: 'Joist', custom: 'Added by hand' };
  let guideMemo = null;
  function guide(p, o) {
    const base = (o && o.floor) != null ? o.floor : FLOOR;
    const sig = JSON.stringify([base, p.walls, p.openings, p.members, p.rooms, p.settings]);
    if (guideMemo && guideMemo.sig === sig) return guideMemo.out;
    const F = p.settings.frame, steel = F.material === 'steel', ts = section(p).t, top = base + p.settings.wallH, nTop = topPlates(p);
    const flat = p.settings.roof.type === 'flat' || p.settings.roof.type === 'parapet';
    const pieces = build(p, { floor: base }), steps = [], spec = FIX[F.material], plate = steel ? 'track' : 'plate';
    const add = (st) => { Object.assign(st, { n: steps.length, pieces: [], screws: [], marks: [], text: [] }); steps.push(st); return st; };
    const put = (st, i) => { pieces[i].step = st.n; st.pieces.push(i); };
    const screw = (st, key, a, b) => st.screws.push({ key, a, b });
    const frames = new Map(); // wall id -> its pieces
    pieces.forEach((m, i) => { if (m.wall) { if (!frames.has(m.wall)) frames.set(m.wall, []); frames.get(m.wall).push(i); } });
    const walls = p.walls.filter((w) => frames.has(w.id)).sort((a, b) => (a.kind === 'exterior' ? 0 : 1) - (b.kind === 'exterior' ? 0 : 1)); // the outside walls first
    const groups = [];

    /* the order */
    const STAGES = [
      ['bottom', (m) => m.role === 'bottom'], ['studs', (m) => m.type === 'stud' || m.type === 'king'], ['top', (m) => m.role === 'top'],
      ['openings', (m) => m.type === 'jack' || m.type === 'header' || m.type === 'sill' || m.type === 'cripple'], ['noggins', (m) => m.type === 'noggin'], ['custom', (m) => m.type === 'custom']
    ];
    walls.forEach((w, wi) => {
      const ids = frames.get(w.id), L = M.wallVec(w).L, from = steps.length;
      const sub = (w.kind === 'exterior' ? 'Outside wall' : 'Inside wall') + ', ' + L.toFixed(2) + ' m';
      for (const [key, test] of STAGES) {
        const mine = ids.filter((i) => test(pieces[i]));
        if (!mine.length) continue;
        const st = add({ key, wall: w.id, wallNo: wi + 1, sub });
        mine.forEach((i) => put(st, i));
      }
      if (steps.length > from) groups.push({ label: 'Wall ' + (wi + 1), sub, from, to: steps.length - 1 });
    });
    const single = (key, label, test) => {
      const mine = pieces.map((m, i) => i).filter((i) => test(pieces[i]));
      if (!mine.length && key !== 'tie') return null;
      const st = add({ key, sub: 'The whole house' });
      mine.forEach((i) => put(st, i));
      groups.push({ label, sub: '', from: st.n, to: st.n });
      return st;
    };
    const tie = walls.length ? single('tie', nTop > 1 ? 'Corners and second top plate' : 'Corners', (m) => m.role === 'cap') : null;
    const joistSt = single('joists', flat ? 'Roof joists' : 'Ceiling joists', (m) => m.type === 'joist');
    single('ridge', 'Ridge, hips and valleys', (m) => m.type === 'ridge');
    const rafterSt = single('rafters', 'Rafters', (m) => m.type === 'rafter');

    /* the screws, wall by wall */
    for (const w of walls) {
      const v = M.wallVec(w), ids = frames.get(w.id), d = pieces[ids[0]].dn, q = d / 4, e = 1e-3;
      const P = (s, h, off) => ({ x: v.a.x + v.ux * s + v.nx * (off || 0), y: v.a.y + v.uy * s + v.ny * (off || 0), h });
      const ups = [], flats = [];
      for (const i of ids) {
        const m = pieces[i];
        if (Math.abs(m.a.h - m.b.h) < 1e-4) { const s0 = along(v, m.a), s1 = along(v, m.b); flats.push({ i, m, s0: Math.min(s0, s1), s1: Math.max(s0, s1), h: m.a.h, f0: m.a.h - m.du / 2, f1: m.a.h + m.du / 2 }); }
        else ups.push({ i, m, s: along(v, m.a), h0: Math.min(m.a.h, m.b.h), h1: Math.max(m.a.h, m.b.h) });
      }
      const later = (a, b) => steps[Math.max(a.m.step, b.m.step)];
      const tol = (x) => (x.m.type === 'custom' ? 0.012 : 0.004); // pieces added by hand are placed to the centimetre
      // no room to drive a screw into u from that side: the end of the wall, or another stud hard against it
      const blocked = (u, sd, h) => (sd < 0 ? u.s - ts / 2 < 0.03 : u.s + ts / 2 > v.L - 0.03) ||
        ups.some((x) => x !== u && (x.s - u.s) * sd > ts * 0.5 && (x.s - u.s) * sd < ts * 1.6 && h > x.h0 - e && h < x.h1 + e);
      // the end of an upright against the wood below (up = -1) or above it (up = 1): wood takes two screws driven at an
      // angle through its sides, steel one through each flange of the track
      const butt = (st, u, h, up) => {
        if (steel) { for (const sg of [1, -1]) screw(st, 'frame', P(u.s, h - up * 0.02, sg * (d / 2 + 0.008)), P(u.s, h - up * 0.02, sg * (d / 2 - 0.02))); return; }
        const free = [1, -1].filter((sd) => !blocked(u, sd, h - up * 0.05)), sides = free.length === 1 ? [free[0], free[0]] : [1, -1];
        sides.forEach((sd, k) => screw(st, 'frame', P(u.s + sd * (ts / 2 + 0.012), h - up * 0.055, k ? -q : q), P(u.s - sd * 0.012, h + up * 0.03, k ? -q : q)));
      };
      for (const u of ups) {
        if (u.m.type === 'jack') { // fixed to the king stud beside it, all the way up
          const k = ups.find((x) => x !== u && (x.m.type === 'king' || x.m.type === 'stud') && Math.abs(Math.abs(x.s - u.s) - ts) < ts * 0.4);
          if (!k) continue;
          const sd = Math.sign(k.s - u.s), st = later(u, k);
          let n = 0;
          for (let h = u.h0 + 0.15; h < u.h1 - 0.05; h += 0.3) { const off = n++ % 2 ? -q : q; screw(st, 'lap', P(u.s - sd * (ts / 2 + 0.006), h, off), P(u.s + sd * (0.07 - ts / 2), h, off)); }
          continue;
        }
        const on = (f) => u.s > f.s0 - e && u.s < f.s1 + e;
        const below = flats.find((f) => on(f) && Math.abs(f.f1 - u.h0) < Math.max(tol(u), tol(f))), above = flats.find((f) => on(f) && Math.abs(f.f0 - u.h1) < Math.max(tol(u), tol(f)));
        if (below) butt(later(u, below), u, u.h0, -1);
        if (!above) continue;
        // a plate, sill or noggin is thin enough to screw straight down through; under a header the screws go in at an angle
        if (steel || above.f1 - above.f0 > 0.05) butt(later(u, above), u, u.h1, 1);
        else for (const off of [q, -q]) screw(later(u, above), 'frame', P(u.s, above.f1 + 0.006, off), P(u.s, above.f1 - 0.084, off));
      }
      for (const f of flats) {
        const type = f.m.type, own = steps[f.m.step], len = f.s1 - f.s0;
        if (f.m.role === 'bottom') { // down into the floor, between the studs
          const n = len < 0.45 ? 1 : Math.max(2, Math.ceil((len - 0.3) / 0.6) + 1);
          for (let k = 0; k < n; k++) {
            let s = n === 1 ? (f.s0 + f.s1) / 2 : f.s0 + 0.15 + ((len - 0.3) * k) / (n - 1);
            const hit = ups.find((u) => Math.abs(u.s - s) < ts / 2 + 0.035 && u.h0 < f.f1 + 0.01);
            if (hit) s = hit.s + (hit.s + 0.1 < f.s1 - 0.05 ? 0.1 : -0.1);
            screw(own, 'anchor', P(s, f.f1 + 0.012, 0), P(s, f.f1 - 0.1, 0));
          }
          const full = ups.filter((u) => u.m.type === 'stud' || u.m.type === 'king').filter((u) => on2(u, f)).sort((a, b) => a.s - b.s);
          for (const u of full) own.marks.push({ a: P(u.s, f.f1 + 0.003, -d / 2), b: P(u.s, f.f1 + 0.003, d / 2) });
          own.studs = (own.studs || []).concat(full.map((u) => Math.round(u.s * 100) / 100));
          own.pin = P(0, base, 0);
        } else if (f.m.role === 'cap') { // down into the plate below
          let k = 0;
          for (let s = f.s0 + 0.06; s <= f.s1 - 0.05; s += 0.4) { const off = k++ % 2 ? -q : q; screw(own, 'lap', P(s, f.f1 + 0.006, off), P(s, f.f1 - 0.07, off)); }
        } else if (f.m.role !== 'top') {
          for (const sd of [-1, 1]) { // each end of a header, sill, noggin or level piece added by hand, against the stud there
            const end = sd < 0 ? f.s0 : f.s1;
            const u = ups.find((x) => Math.abs(x.s - (end + (sd * ts) / 2)) < (type === 'custom' ? 0.02 : ts * 0.4) && f.h > x.h0 - e && f.h < x.h1 + e);
            if (!u) continue;
            const st = later(f, u);
            if (type === 'header') { // through the king stud into its end grain, more of them for a deeper header
              const hd = f.f1 - f.f0, n = hd <= 0.15 ? 2 : hd <= 0.2 ? 3 : 4;
              for (let k = 0; k < n; k++) { const h = f.f0 + (hd * (k + 0.5)) / n, off = k % 2 ? -q : q; screw(st, 'frame', P(end + sd * (ts + 0.006), h, off), P(end - sd * 0.05, h, off)); }
            } else if (steel) {
              for (const sg of [1, -1]) screw(st, 'frame', P(end - sd * 0.02, f.h, sg * (d / 2 + 0.008)), P(end - sd * 0.02, f.h, sg * (d / 2 - 0.02)));
            } else if (type !== 'sill' && !blocked(u, sd, f.h) && !flats.some((g) => g !== f && Math.abs(g.h - f.h) < ts * 0.9 && Math.abs((sd < 0 ? g.s1 : g.s0) - (end + sd * ts)) < 0.02)) {
              for (const off of [q, -q]) screw(st, 'frame', P(end + sd * (ts + 0.006), f.h, off), P(end - sd * 0.05, f.h, off)); // straight through the stud
            } else {
              for (const off of [q, -q]) screw(st, 'frame', P(end - sd * 0.045, f.f1 + 0.008, off), P(end + sd * 0.03, f.f1 - 0.052, off)); // at an angle, from the piece into the stud
            }
          }
        }
      }
    }
    function on2(u, f) { return u.s > f.s0 - 1e-3 && u.s < f.s1 + 1e-3; }

    /* walls to each other: the end stud of a wall into the wall it meets */
    const segDist = (c, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, t = clamp(((c.x - a.x) * dx + (c.y - a.y) * dy) / (dx * dx + dy * dy || 1e-9), 0, 1); return Math.hypot(c.x - a.x - dx * t, c.y - a.y - dy * t); };
    if (tie) {
      tie.joints = 0;
      walls.forEach((w, wi) => {
        const v = M.wallVec(w), d = pieces[frames.get(w.id)[0]].dn, q = d / 4;
        [v.a, v.b].forEach((E, end) => {
          const meets = walls.some((b, bi) => {
            if (b === w) return false;
            const vb = M.wallVec(b), reach = b.t / 2 + 0.06;
            if (segDist(E, vb.a, vb.b) > reach) return false;
            const corner = Math.min(G.len(E, vb.a), G.len(E, vb.b)) <= reach; // two ends meeting: screwed once, not from both walls
            return !corner || wi < bi;
          });
          if (!meets) return;
          tie.joints++;
          const sS = end ? v.L - ts / 2 : ts / 2, dir = end ? 1 : -1;
          let n = 0;
          for (let h = base + ts + 0.2; h < top - nTop * ts - 0.1; h += 0.4) {
            const off = n++ % 2 ? -q : q, at = (s) => ({ x: v.a.x + v.ux * s + v.nx * off, y: v.a.y + v.uy * s + v.ny * off, h });
            screw(tie, 'frame', at(sS - dir * (ts / 2 + 0.006)), at(sS + dir * (0.09 - ts / 2)));
          }
        });
      });
    }

    /* roof: joists and rafters to the top plates they cross, rafters to the ridge */
    const cross = (a, b, w) => { // where the plan line a-b passes over wall w: { x, y, t } (t: 0 at a, 1 at b)
      const v = M.wallVec(w), dx = b.x - a.x, dy = b.y - a.y, den = dx * v.uy - dy * v.ux, L = Math.hypot(dx, dy);
      if (Math.abs(den) < 1e-6 * L || L < 1e-6) return null;
      const t = ((v.a.x - a.x) * v.uy - (v.a.y - a.y) * v.ux) / den, s = ((v.a.x - a.x) * dy - (v.a.y - a.y) * dx) / den;
      return t < -0.16 / L || t > 1 + 0.16 / L || s < -0.05 || s > v.L + 0.05 ? null : { x: a.x + dx * t, y: a.y + dy * t, t: clamp(t, 0, 1) };
    };
    const bear = (st, key, m, c, rise) => { // two screws through the sides of a joist or rafter, down into the plate
      for (const sd of [1, -1]) screw(st, key, { x: c.x + m.n.x * sd * (m.dn / 2 + 0.014), y: c.y + m.n.y * sd * (m.dn / 2 + 0.014), h: top + rise }, { x: c.x - m.n.x * sd * 0.01, y: c.y - m.n.y * sd * 0.01, h: top - 0.03 });
    };
    // (loose: the joists and rafters that come down on no wall, over a porch or gallery the frame has no beam for)
    if (joistSt) {
      joistSt.loose = 0;
      for (const i of joistSt.pieces) {
        let n = 0;
        for (const w of walls) { const c = cross(pieces[i].a, pieces[i].b, w); if (c) { n++; bear(joistSt, 'frame', pieces[i], c, 0.055); } }
        if (n < 2) joistSt.loose++;
      }
    }
    if (rafterSt) {
      const ridges = pieces.filter((m) => m.type === 'ridge');
      rafterSt.loose = 0;
      for (const i of rafterSt.pieces) {
        const m = pieces[i];
        let n = 0;
        for (const w of walls) { // only where the rafter comes down onto the wall, not where it passes high over one
          const c = cross(m.a, m.b, w), h = c ? m.a.h + (m.b.h - m.a.h) * c.t : 0;
          if (c && h > top - 0.35 && h < top + 0.45) { n++; bear(rafterSt, 'roof', m, c, 0.09); }
        }
        if (!n) rafterSt.loose++;
        for (const [E, O] of [[m.a, m.b], [m.b, m.a]]) {
          if (!ridges.some((r) => segDist(E, r.a, r.b) < 0.1)) continue;
          const L = length(m) || 1, u = { x: (E.x - O.x) / L, y: (E.y - O.y) / L, h: (E.h - O.h) / L };
          for (const sd of [1, -1]) screw(rafterSt, 'roof', { x: E.x - u.x * 0.07 + m.n.x * sd * (m.dn / 2 + 0.012), y: E.y - u.y * 0.07 + m.n.y * sd * (m.dn / 2 + 0.012), h: E.h - u.h * 0.07 }, { x: E.x + u.x * 0.04, y: E.y + u.y * 0.04, h: E.h + u.h * 0.04 });
        }
      }
    }

    /* what each step says */
    const HOW = {
      'bottom.anchor': 'One 15 cm from each end of the ' + plate + ' and one every 60 cm or less between, through its middle, clear of the stud marks.',
      'studs.frame': steel ? 'One through each flange of the track into the stud, on both faces of the wall, at the foot of every stud.'
        : 'Two at the foot of every stud, driven at an angle through the stud into the plate, one from each side. Where another stud or the end of the wall is in the way, both go in from the open side.',
      'top.frame': steel ? 'One through each flange of the top track into every stud, on both faces of the wall.' : 'Two straight down through the plate into the top of every stud.',
      'openings.lap': 'Through each jack stud into the king stud beside it: one every 30 cm, alternating between the two edges.',
      'openings.frame': steel ? 'One on each face of the wall at every end: header to king stud, sill to jack stud, cripple stud to the track, header or sill it meets.'
        : 'Through the king stud into each end of the header (2 to 4, by its depth). Two angled screws at each end of a sill. Two at each end of every cripple stud: straight down through a plate or sill, at an angle against a header.',
      'noggins.frame': steel ? 'One on each face of the wall at each end of every noggin.' : 'Two through the stud into each end of every noggin. At the end of a wall, where you cannot get behind the stud, drive them at an angle from the noggin instead.',
      'custom.frame': steel ? 'One on each face of the wall at each end of every piece.' : 'Two at each end of every piece, into the wood it meets.',
      'tie.frame': 'Through the end stud of a wall into the wall it meets: one every 40 cm up the joint, alternating between the two edges.',
      'tie.lap': 'Down through the second top plate into the first: one every 40 cm, alternating between the two edges.',
      'joists.frame': 'Two at every wall a joist crosses, driven at an angle through its sides into the top ' + plate + '.',
      'rafters.roof': 'Two through the foot of each rafter into the top ' + plate + ', and two at its top into the ridge, hip or valley board it meets.'
    };
    const NAME = { bottom: 'Bottom ' + plate, studs: 'Studs', top: 'Top ' + plate, noggins: 'Noggins', custom: 'Pieces added by hand' };
    const cm = (v) => Math.round(v * 100) + ' cm';
    let all = null;
    for (const m of pieces) for (const c of [m.a, m.b]) all = all ? { x0: Math.min(all.x0, c.x), y0: Math.min(all.y0, c.y), x1: Math.max(all.x1, c.x), y1: Math.max(all.y1, c.y) } : { x0: c.x, y0: c.y, x1: c.x, y1: c.y };
    const totals = {};
    for (const st of steps) {
      const w = st.wall ? p.walls.find((x) => x.id === st.wall) : null, has = (t) => st.pieces.some((i) => pieces[i].type === t), T = st.text;
      if (w) {
        const ops = p.openings.filter((x) => x.wall === w.id), doors = ops.some((x) => (x.sill || 0) < 0.05), wins = ops.some((x) => (x.sill || 0) >= 0.05), v = M.wallVec(w);
        st.title = 'Wall ' + st.wallNo + ' of ' + walls.length + ': ' + (st.key === 'openings' ? (doors && wins ? 'Door and window openings' : wins ? 'Window openings' : 'Door openings') : NAME[st.key]);
        st.az = Math.atan2(v.nx, v.ny);
        if (st.key === 'bottom') {
          T.push('Cut the bottom ' + plate + ' to length and set it on the floor along the line of the wall' + (st.pieces.length > 1 ? ', leaving the doorways open' : '') + '. Before fixing it, pencil the position of every stud on it (the dark lines): measure them all from the same end, the one marked with the green pin.');
          T.push(steel ? 'Fix the track down with the open side up: the studs stand inside it.' : 'Cut the top plate at the same time and copy the marks onto it with the two held side by side, so the studs stand straight.');
        } else if (st.key === 'studs') {
          T.push(steel ? 'Stand a stud in the track at each mark, open sides all facing the same way, and check each is plumb with a level before screwing it.' : 'Stand a stud on each mark and check it is plumb with a level before screwing its foot to the plate.');
          if (has('king')) T.push('The studs each side of a door or window (king studs) go in now too: they run the full height like the rest.');
          T.push('Brace the row with a board nailed across it at an angle until the top ' + plate + ' is on.' + (steel ? '' : ' With room to work you can build the wall flat on the floor instead: screw straight through both plates into the ends of the studs, two at each end, then stand it up and anchor it.'));
        } else if (st.key === 'top') {
          T.push(steel ? 'Drop the top track over the studs, flush with both ends of the wall, and screw it to each one.' : 'Lay the top plate across the studs, flush with both ends of the wall, with each stud on its mark.');
        } else if (st.key === 'openings') {
          T.push('Fix a jack stud to the inside of each king stud: it carries the header. Rest the header on the two jack studs and fix it through the king studs.');
          if (has('sill')) T.push('Fit the window sill level between the jack studs at its height.');
          if (has('cripple')) T.push('The short cripple studs carry on the stud spacing above the header' + (has('sill') ? ' and below the sill' : '') + ', so the boards or sheets on the wall have something to fix to.');
        } else if (st.key === 'noggins') {
          T.push('Fit a noggin between each pair of studs to stop them twisting. Each one sits a board higher or lower than its neighbours, so both of its ends can be reached through the stud.');
        } else {
          T.push('The pieces you added by hand (orange), fixed to the wood they meet at each end. An end that meets nothing shows no screws: move or lengthen it until it reaches a stud or plate.');
        }
      } else if (st.key === 'tie') {
        st.title = nTop > 1 ? 'Tie the walls together and add the second top plate' : 'Tie the walls together';
        T.push('Check each corner is square and each wall plumb, then screw the end stud of every wall to the wall it meets (' + st.joints + ' joints).');
        T.push('Where a wall meets the middle of another there is no stud behind the joint in this frame: fit an extra stud or a block there first, so the screws have something to bite.');
        if (nTop > 1) T.push('Then lay the second top plate over the first. At every corner let it run across the joint of the plate below, so it laps one wall onto the next and locks them together.');
      } else if (st.key === 'joists') {
        st.title = flat ? 'Roof joists' : 'Ceiling joists';
        T.push('Set the joists on edge across the top ' + plate + 's, ' + cm(F.roofSpacing) + ' apart. Start from the same end of the house for every room so they line up' + (flat ? '.' : ' with the rafters: each joist ties the feet of a pair of rafters together and stops the roof pushing the walls outward.'));
        T.push('A joist longer than the ' + (steel ? 'sections' : 'timber') + ' you can buy is made of two lengths overlapping side by side above a wall, screwed together through the overlap.');
      } else if (st.key === 'ridge') {
        st.title = 'Ridge, hip and valley boards';
        T.push('Prop the ridge board at its finished height on temporary posts, level and over the line shown. Hip and valley boards run from it down to the corners.');
        T.push('Nothing fixes them for good in this step: the rafters hold them once they are on, so leave the props in until the last rafter is fixed.');
      } else {
        st.title = 'Rafters';
        T.push('Work in pairs, one rafter each side of the ridge, starting at one end: a pair pushes against itself, so the ridge is never pushed sideways. Cut a notch (a birdsmouth) where each rafter sits on the top ' + plate + ', so it bears flat.');
        T.push('They are ' + cm(F.roofSpacing) + ' apart. Fix a metal tie from each rafter to the wall as well: screws alone do not hold a roof down in a storm.');
      }
      if (st.loose) st.warn = st.loose + ' of the ' + st.pieces.length + (st.key === 'joists' ? ' joists rest on fewer than two walls: an end is out over a porch or gallery. They need a beam on posts under that end.'
        : ' rafters do not sit on a wall plate: their feet are out over a porch or gallery, or they pass above a wall without touching it. They need a beam on posts under the feet, or a short wall built up to meet them.');
      // pieces to cut, and what fixes them
      const cut = new Map();
      for (const i of st.pieces) { const m = pieces[i], len = length(m).toFixed(2), k = m.type + '|' + len; cut.set(k, (cut.get(k) || 0) + 1); }
      st.cuts = [...cut].map(([k, n]) => { const [type, len] = k.split('|'); return { label: steel && type === 'plate' ? 'Track' : PIECE[type] || type, n, len: +len }; }).sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : b.len - a.len));
      const count = {};
      for (const s of st.screws) { count[s.key] = (count[s.key] || 0) + 1; totals[s.key] = (totals[s.key] || 0) + 1; }
      st.fix = Object.keys(spec).filter((k) => count[k]).map((k) => ({ key: k, n: count[k], label: spec[k].label, spec: spec[k].spec, color: spec[k].color, how: HOW[st.key + '.' + k] || '' }));
      let box = null;
      for (const i of st.pieces) for (const c of [pieces[i].a, pieces[i].b]) box = box ? { x0: Math.min(box.x0, c.x), y0: Math.min(box.y0, c.y), x1: Math.max(box.x1, c.x), y1: Math.max(box.y1, c.y) } : { x0: c.x, y0: c.y, x1: c.x, y1: c.y };
      st.box = w ? box : all || box;
    }
    const out = { steps, pieces, groups, totals, spec };
    guideMemo = { sig, out };
    return out;
  }

  FP.framing = { MATERIALS, SECTIONS, SPACINGS, TYPES, normalize, section, topPlates, build, takeoff, newMember, drawUpright, drawLevel, gaps, wallFaces, nearestStud, length, guide };
})();
