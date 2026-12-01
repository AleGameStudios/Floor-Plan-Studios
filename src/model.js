// Project data model. All coordinates are metres; the lot's top-left corner is always (0, 0).
//   lot:      { pts: [{x,y} × 4], w, h }   the plot, usually a plain rectangle but any quadrilateral (pts[0] is
//             always (0, 0); w, h are always the bounding box of pts, kept for things that only need a rough size:
//             the camera, the background fill, irrigation's grid)
//   walls:    { id, x1, y1, x2, y2, t, kind: 'exterior'|'interior' }   (centre lines)
//   openings: { id, wall, pos, w, type, hinge: 'start'|'end', side: 1|-1 }  pos = metres from wall start to centre
//   rooms:    { id, name, kind, use, floor, pts: [{x,y}] }               outlines on wall centre lines
//   areas:    { id, name, material, pts }                                 ground surfaces of the plot
//   plants:   { id, kind, x, y, r }
//   gates:    { id, fence, pos, w, h, kind, swing: 1|-1, hinge: 'start'|'end', color? }   sit on a fence run, pos = metres from its start to the centre
//   fences:   { id, kind: 'large'|'picket', x1, y1, x2, y2, h, color? }   straight runs, h = height in metres
//   items:    { id, kind, x, y, w, h, rot }                               x, y = centre; rot in degrees ('well' items add flow L/min and pressure bar)
//   members:    { id, wall, kind: 'v'|'h', pos | from,to, y0,y1 | y }   framing pieces added by hand (framing.js)
//   elec:       { id, kind, circuit, wall, pos, side, h } on a wall, or { id, kind, circuit, x, y } on a ceiling (electrical.js)
//   plumb:      { id, kind: 'main'|'heater'|'sewer'|'tap', x, y }           water inlet, heater, sewer connection (plumbing.js)
//   zones:      { id, name, kind: 'spray'|'rotor'|'drip', color, valve: {x,y}, minutes }   irrigation zones, one valve each
//   sprinklers: { id, zone, kind: 'spray'|'rotor', x, y, r, arc, dir, fit }   spray covers dir..dir+arc degrees clockwise from east
//   drips:      { id, zone, pts, closed }                                   drip lines (polylines)
window.FP = window.FP || {};

(function () {
  const G = FP.geom;
  const LISTS = { wall: 'walls', opening: 'openings', room: 'rooms', area: 'areas', plant: 'plants', fence: 'fences', gate: 'gates', item: 'items', zone: 'zones', sprinkler: 'sprinklers', drip: 'drips', member: 'members', elec: 'elec', plumb: 'plumb' };

  const M = FP.model = {
    LISTS,

    uid(prefix) { return prefix + '_' + Math.random().toString(36).slice(2, 9); },

    newProject(name) {
      return M.normalize({ name: name || 'Untitled project', lot: { w: 30, h: 40 }, settings: { sizes: 'clear' } });
    },

    // Validates p.lot.pts (always 4 points, the first pinned at the origin, none negative) and keeps p.lot.w/h as
    // its bounding box — a plain rectangle unless the plot has been dragged into an irregular quadrilateral.
    normalizeLot(p) {
      const fin = (v) => typeof v === 'number' && isFinite(v);
      const fallbackW = Math.max(5, fin(+p.lot.w) ? +p.lot.w : 30), fallbackH = Math.max(5, fin(+p.lot.h) ? +p.lot.h : 40);
      let pts = p.lot.pts;
      const ok = Array.isArray(pts) && pts.length === 4 && pts.every((q) => q && fin(+q.x) && fin(+q.y))
        && Math.abs(pts[0].x) < 1e-6 && Math.abs(pts[0].y) < 1e-6 && G.area(pts) > 1;
      if (!ok) pts = G.rectPts(0, 0, fallbackW, fallbackH);
      p.lot.pts = pts.map((q, i) => ({ x: i === 0 ? 0 : G.round(Math.max(0, +q.x), 2), y: i === 0 ? 0 : G.round(Math.max(0, +q.y), 2) }));
      const xs = p.lot.pts.map((q) => q.x), ys = p.lot.pts.map((q) => q.y);
      p.lot.w = G.round(Math.max(...xs), 2) || fallbackW;
      p.lot.h = G.round(Math.max(...ys), 2) || fallbackH;
    },
    lotArea(p) { return G.area(p.lot.pts); },

    normalize(p) {
      p = p || {};
      p.version = 1;
      p.name = p.name || 'Untitled project';
      p.lot = p.lot || { w: 30, h: 40 };
      M.normalizeLot(p);
      for (const k of Object.values(LISTS)) p[k] = Array.isArray(p[k]) ? p[k] : [];
      p.settings = Object.assign({ grid: 0.25, decimals: 2, wallH: 2.7 }, p.settings || {});
      p.settings.roof = Object.assign({ type: 'flat', pitch: 22, overhang: 0.5, slab: 0.3, material: 'membrane', color: '#cfcac2' }, p.settings.roof || {});
      if (!FP.catalog.roofs[p.settings.roof.type]) p.settings.roof.type = 'flat';
      if (!FP.catalog.roofMaterials[p.settings.roof.material]) p.settings.roof.material = 'membrane';
      // Exterior, doors, windows and interior defaults. Older designs get the Modern look minus its roof.
      p.settings.style = Object.assign(M.styleFields('modern'), p.settings.style || {});
      for (const o of p.openings) {
        const d = FP.catalog.openings[o.type] || FP.catalog.openings.door;
        if (!(o.h > 0)) o.h = d.h;
        if (!(o.sill >= 0)) o.sill = d.sill;
      }
      // items that can be lifted off the ground (air conditioners) keep a height; everything else has none
      for (const it of p.items) {
        const lf = (FP.catalog.items[it.kind] || {}).lift;
        if (lf) it.elev = G.round(Math.max(0, Math.min(lf.max, it.elev == null || !isFinite(+it.elev) ? lf.def : +it.elev)), 2);
        else delete it.elev;
      }
      for (const fe of p.fences) {
        const d = FP.catalog.fences[fe.kind] || FP.catalog.fences.large;
        if (!FP.catalog.fences[fe.kind]) fe.kind = 'large';
        fe.h = Math.max(0.2, Math.min(4, +fe.h || d.h));
        if (fe.color && !/^#[0-9a-f]{6}$/i.test(fe.color)) delete fe.color;
      }
      for (const g of p.gates) {
        const d = FP.catalog.gates[g.kind] || FP.catalog.gates.garden;
        if (!FP.catalog.gates[g.kind]) g.kind = 'garden';
        g.w = Math.max(0.4, Math.min(8, +g.w || d.w));
        g.h = Math.max(0.4, Math.min(3.6, +g.h || d.h));
        g.pos = +g.pos || g.w / 2;
        g.swing = g.swing === -1 ? -1 : 1;
        g.hinge = g.hinge === 'end' ? 'end' : 'start';
        if (g.color && !/^#[0-9a-f]{6}$/i.test(g.color)) delete g.color;
      }
      p.gates = p.gates.filter((g) => p.fences.some((fe) => fe.id === g.fence));
      M.normalizeIrrigation(p);
      // structure, electrical and water: each keeps its own data in shape (framing.js, electrical.js, plumbing.js)
      for (const sys of [FP.framing, FP.electrical, FP.plumbing]) if (sys) sys.normalize(p);
      p.groups = (Array.isArray(p.groups) ? p.groups : []).filter((g) => g && Array.isArray(g.members)).map((g) => ({ id: g.id || M.uid('grp'), name: String(g.name || 'Group'), members: g.members.filter((m) => m && LISTS[m.k] && typeof m.id === 'string').map((m) => ({ k: m.k, id: m.id })) }));
      for (const r of p.rooms) {
        r.use = r.use || 'indoor';
        r.kind = r.kind || 'other';
        r.floor = r.floor || (FP.catalog.roomKinds[r.kind] || FP.catalog.roomKinds.other).floor;
        if (r.cover !== 'house') delete r.cover;
        if (r.roofShape) r.roofShape = M.cleanRoofShape(r.roofShape);
      }
      M.pruneGroups(p);
      return p;
    },

    /* ---------- irrigation ----------
       Wells are items (kind 'well') with a flow in L/min and a pressure in bar. Zones each have one valve; heads and
       drip lines belong to a zone. Pipes are not stored: FP.irrigation routes them from the well and the valves. */
    normalizeIrrigation(p) {
      const CI = FP.catalog.irrigation, HEX = /^#[0-9a-f]{6}$/i, fin = (v) => typeof v === 'number' && isFinite(v);
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      const pt = (q) => (q && fin(+q.x) && fin(+q.y) ? { x: G.round(+q.x), y: G.round(+q.y) } : null);
      for (const it of p.items) {
        if (it.kind !== 'well') continue;
        it.flow = G.round(clamp(+it.flow || CI.well.flow, 5, 2000), 1);
        it.pressure = G.round(clamp(+it.pressure || CI.well.pressure, 0.5, 10), 2);
      }
      const well = p.items.find((it) => it.kind === 'well');
      const ids = new Set();
      p.zones = p.zones.filter((z) => z && typeof z.id === 'string' && !ids.has(z.id) && ids.add(z.id)).map((z, i) => {
        z.kind = CI.zoneKinds[z.kind] ? z.kind : 'spray';
        z.name = String(z.name || 'Zone ' + (i + 1));
        if (!HEX.test(z.color || '')) z.color = CI.zoneColors[i % CI.zoneColors.length];
        const d = z.kind === 'drip' ? CI.drip : CI.heads[z.kind];
        z.minutes = Math.round(clamp(+z.minutes || d.minutes, 1, 240));
        // a zone always has a valve: fall back to a spot next to the well, or the lot corner
        z.valve = pt(z.valve) || (well ? { x: G.round(well.x + 0.9 + 0.45 * i), y: G.round(well.y + 0.6) } : { x: 1 + 0.45 * i, y: 1 });
        return z;
      });
      for (const h of p.sprinklers) {
        const d = CI.heads[h.kind] ? CI.heads[h.kind] : CI.heads.spray;
        if (!CI.heads[h.kind]) h.kind = 'spray';
        h.x = +h.x || 0; h.y = +h.y || 0;
        h.r = G.round(clamp(+h.r || d.r, d.rMin, d.rMax), 2);
        h.arc = Math.round(clamp(+h.arc || 360, 10, 360));
        h.dir = Math.round((((+h.dir || 0) % 360) + 360) % 360);
        h.fit = h.fit !== false;
        if (!ids.has(h.zone)) h.zone = null;
      }
      p.sprinklers = p.sprinklers.filter((h) => typeof h.id === 'string');
      p.drips = p.drips.filter((d) => d && typeof d.id === 'string' && Array.isArray(d.pts)).map((d) => {
        d.pts = d.pts.map(pt).filter(Boolean);
        d.closed = !!d.closed && d.pts.length > 2;
        if (!ids.has(d.zone)) d.zone = null;
        return d;
      }).filter((d) => d.pts.length >= 2);
      if (p.settings.wellId && !p.items.some((it) => it.id === p.settings.wellId && it.kind === 'well')) delete p.settings.wellId;
    },

    /* ---------- selections & groups ----------
       A "ref" is { k, id }. A group is { id, name, members: [ref] }; an entity is in at most one group. */
    MOVABLE: ['wall', 'fence', 'room', 'area', 'item', 'plant', 'sprinkler', 'drip', 'zone', 'elec', 'plumb'],
    keyOf(r) { return r.k + ':' + r.id; },
    liveRefs(p, refs) {
      const seen = new Set();
      return (refs || []).filter((r) => {
        const key = r.k + ':' + r.id;
        if (seen.has(key) || !M.find(p, r.k, r.id)) return false;
        seen.add(key);
        return true;
      });
    },
    sameRefs(a, b) {
      if (a.length !== b.length) return false;
      const keys = new Set(a.map(M.keyOf));
      return b.every((r) => keys.has(M.keyOf(r)));
    },
    pruneGroups(p) {
      const taken = new Set();
      p.groups = (p.groups || []).map((g) => {
        const m = M.liveRefs(p, g.members).filter((r) => !taken.has(M.keyOf(r)));
        m.forEach((r) => taken.add(M.keyOf(r)));
        g.members = m.map((r) => ({ k: r.k, id: r.id }));
        return g;
      }).filter((g) => g.members.length > 1);
    },
    groupOf(p, ref) { return (p.groups || []).find((g) => g.members.some((m) => m.k === ref.k && m.id === ref.id)) || null; },

    // Bounding box of one thing in metres: { x0, y0, x1, y1 }
    refBox(p, r, thin) {
      const e = M.find(p, r.k, r.id);
      if (!e) return null;
      let xs, ys;
      if (e.pts) { xs = e.pts.map((q) => q.x); ys = e.pts.map((q) => q.y); }
      else if (r.k === 'wall') { const h = thin ? 0 : Math.max(e.t || 0.1, 0.05) / 2; xs = [e.x1 - h, e.x1 + h, e.x2 - h, e.x2 + h]; ys = [e.y1 - h, e.y1 + h, e.y2 - h, e.y2 + h]; }
      else if (r.k === 'fence') { const h = thin ? 0 : 0.1; xs = [e.x1 - h, e.x1 + h, e.x2 - h, e.x2 + h]; ys = [e.y1 - h, e.y1 + h, e.y2 - h, e.y2 + h]; }
      else if (r.k === 'plant') { xs = [e.x - e.r, e.x + e.r]; ys = [e.y - e.r, e.y + e.r]; }
      else if (r.k === 'sprinkler') { xs = [e.x - 0.15, e.x + 0.15]; ys = [e.y - 0.15, e.y + 0.15]; }
      else if (r.k === 'plumb' || (r.k === 'elec' && !e.wall)) { xs = [e.x - 0.2, e.x + 0.2]; ys = [e.y - 0.2, e.y + 0.2]; }
      else if (r.k === 'zone') { if (!e.valve) return null; xs = [e.valve.x - 0.2, e.valve.x + 0.2]; ys = [e.valve.y - 0.2, e.valve.y + 0.2]; }
      else if (r.k === 'item') {
        const a = ((e.rot || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), hw = e.w / 2, hh = e.h / 2;
        const cs = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
        xs = cs.map(([x, y]) => e.x + x * c - y * s); ys = cs.map(([x, y]) => e.y + x * s + y * c);
      } else if (r.k === 'opening' || r.k === 'gate') {
        const g = r.k === 'opening' ? M.openingGeo(p, e) : M.gateGeo(p, e);
        if (!g) return null;
        xs = [g.c.x - e.w / 2, g.c.x + e.w / 2]; ys = [g.c.y - e.w / 2, g.c.y + e.w / 2];
      } else return null;
      return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    },
    selBox(p, refs, thin) {
      let b = null;
      for (const r of refs) {
        const q = M.refBox(p, r, thin);
        if (!q) continue;
        b = b ? { x0: Math.min(b.x0, q.x0), y0: Math.min(b.y0, q.y0), x1: Math.max(b.x1, q.x1), y1: Math.max(b.y1, q.y1) } : q;
      }
      return b;
    },

    // Move one entity by (dx, dy). Doors, windows and gates ride on their wall or fence, so they are not moved on their own.
    moveEnt(k, e, dx, dy) {
      const r = G.round;
      if (e.pts) e.pts = e.pts.map((q) => ({ x: r(q.x + dx), y: r(q.y + dy) }));
      else if (k === 'wall' || k === 'fence') { e.x1 = r(e.x1 + dx); e.y1 = r(e.y1 + dy); e.x2 = r(e.x2 + dx); e.y2 = r(e.y2 + dy); }
      else if (k === 'item' || k === 'plant' || k === 'sprinkler' || k === 'plumb' || (k === 'elec' && !e.wall)) { e.x = r(e.x + dx); e.y = r(e.y + dy); }
      else if (k === 'zone' && e.valve) e.valve = { x: r(e.valve.x + dx), y: r(e.valve.y + dy) };
    },
    translateRefs(p, refs, dx, dy) {
      for (const r of refs) {
        if (!M.MOVABLE.includes(r.k)) continue;
        const e = M.find(p, r.k, r.id);
        if (e) M.moveEnt(r.k, e, dx, dy);
      }
      M.clampGates(p);
    },
    // Turn the things by a quarter turn about c: dir 1 = clockwise on the plan, -1 = anticlockwise.
    rotateRefs(p, refs, c, dir) {
      const r = G.round;
      const pt = (x, y) => (dir > 0 ? { x: r(c.x - (y - c.y)), y: r(c.y + (x - c.x)) } : { x: r(c.x + (y - c.y)), y: r(c.y - (x - c.x)) });
      // roof ridges turn with their building
      const groups = M.roofGroups(p);
      for (const ref of refs) {
        const e = ref.k === 'room' && M.find(p, 'room', ref.id);
        if (!e || !e.roofShape) continue;
        const g = groups.find((q) => q.rooms.includes(e)) || { shape: M.cleanRoofShape(e.roofShape), bounds: G.bbox(e.pts) };
        e.roofShape = M.turnRoofShape(e.roofShape, M.roofAlongX(g), dir > 0 ? 1 : 3);
      }
      for (const ref of refs) {
        const e = M.find(p, ref.k, ref.id);
        if (!e) continue;
        if (e.pts) e.pts = e.pts.map((q) => pt(q.x, q.y));
        else if (ref.k === 'wall' || ref.k === 'fence') { const a = pt(e.x1, e.y1), b = pt(e.x2, e.y2); e.x1 = a.x; e.y1 = a.y; e.x2 = b.x; e.y2 = b.y; }
        else if (ref.k === 'plant' || ref.k === 'plumb' || (ref.k === 'elec' && !e.wall)) { const a = pt(e.x, e.y); e.x = a.x; e.y = a.y; }
        else if (ref.k === 'item') { const a = pt(e.x, e.y); e.x = a.x; e.y = a.y; e.rot = ((((e.rot || 0) + 90 * dir) % 360) + 360) % 360; }
        else if (ref.k === 'sprinkler') { const a = pt(e.x, e.y); e.x = a.x; e.y = a.y; e.dir = ((((e.dir || 0) + 90 * dir) % 360) + 360) % 360; }
        else if (ref.k === 'zone' && e.valve) e.valve = pt(e.valve.x, e.valve.y);
      }
      M.clampGates(p);
    },
    // Copy the things (and the doors, windows and gates on copied walls and fences), shifted by d. Returns the new refs.
    cloneRefs(p, refs, d) {
      const map = new Map(), out = [];
      refs = M.liveRefs(p, refs);
      for (const k of ['wall', 'fence', 'room', 'area', 'item', 'plant', 'sprinkler', 'drip', 'opening', 'gate', 'member', 'elec', 'plumb']) {
        for (const r of refs) {
          if (r.k !== k) continue;
          const c = JSON.parse(JSON.stringify(M.find(p, k, r.id)));
          c.id = M.uid(k[0]);
          if (k === 'opening' || k === 'gate' || k === 'member' || (k === 'elec' && c.wall)) {
            // these ride on a wall or fence: they are copied only along with it
            const host = map.get(k === 'gate' ? c.fence : c.wall);
            if (!host) continue;
            if (k === 'gate') c.fence = host; else c.wall = host;
          } else M.moveEnt(k, c, d, d);
          if (k === 'room') c.name = c.name + ' copy';
          map.set(r.id, c.id);
          M.list(p, k).push(c);
          out.push({ k, id: c.id });
        }
      }
      return out;
    },
    // Everything that belongs to the building a room is part of: its rooms, walls, doors, windows, furniture and plants.
    houseRefs(p, roomId) {
      const grp = M.roofGroups(p).find((g) => g.rooms.some((r) => r.id === roomId));
      if (!grp) return null;
      const b = grp.bounds, m = 0.45;
      const inside = (x, y) => x >= b.x - m && x <= b.x + b.w + m && y >= b.y - m && y <= b.y + b.h + m;
      const out = grp.rooms.map((r) => ({ k: 'room', id: r.id }));
      const walls = p.walls.filter((w) => inside(w.x1, w.y1) && inside(w.x2, w.y2));
      for (const w of walls) out.push({ k: 'wall', id: w.id });
      const ids = new Set(walls.map((w) => w.id));
      for (const o of p.openings) if (ids.has(o.wall)) out.push({ k: 'opening', id: o.id });
      for (const it of p.items) if (inside(it.x, it.y)) out.push({ k: 'item', id: it.id });
      for (const pl of p.plants) if (inside(pl.x, pl.y)) out.push({ k: 'plant', id: pl.id });
      // its framing pieces, wiring devices and plumbing parts
      for (const m of p.members || []) if (ids.has(m.wall)) out.push({ k: 'member', id: m.id });
      for (const d of p.elec || []) if (d.wall ? ids.has(d.wall) : inside(d.x, d.y)) out.push({ k: 'elec', id: d.id });
      for (const q of p.plumb || []) if (inside(q.x, q.y)) out.push({ k: 'plumb', id: q.id });
      return out;
    },

    // How high the bottom of an item is above the ground (air conditioners can be lifted; the rest stand on it).
    itemElev(it) {
      const lf = (FP.catalog.items[it.kind] || {}).lift;
      return lf ? (it.elev == null || !isFinite(+it.elev) ? lf.def : +it.elev) : 0;
    },
    list(p, k) { return p[LISTS[k]]; },
    find(p, k, id) { return k === 'lot' ? p.lot : (p[LISTS[k]] || []).find((e) => e.id === id) || null; },

    remove(p, k, id) {
      const key = LISTS[k];
      if (!key) return; // the lot (and anything else outside LISTS) cannot be removed this way
      p[key] = p[key].filter((e) => e.id !== id);
      if (k === 'wall') {
        p.openings = p.openings.filter((o) => o.wall !== id);
        p.members = (p.members || []).filter((m) => m.wall !== id);
        p.elec = (p.elec || []).filter((d) => d.wall !== id);
      }
      if (k === 'fence') p.gates = (p.gates || []).filter((g) => g.fence !== id);
      // a zone takes its heads and drip lines with it
      if (k === 'zone') { p.sprinklers = p.sprinklers.filter((h) => h.zone !== id); p.drips = p.drips.filter((d) => d.zone !== id); }
      M.pruneGroups(p);
      if (k === 'member' && FP.electrical) FP.electrical.pinAll(p); // a device screwed to a piece that is gone moves to the next stud
    },

    // Gates ride on a fence run: pos is metres from its start to the gate's centre.
    clampGate(p, g) {
      const fe = M.find(p, 'fence', g.fence);
      if (!fe) return;
      const L = Math.hypot(fe.x2 - fe.x1, fe.y2 - fe.y1);
      g.w = Math.max(0.4, Math.min(g.w, Math.max(0.4, L - 0.2)));
      g.pos = Math.max(g.w / 2, Math.min(L - g.w / 2, g.pos));
    },
    clampGates(p) { for (const g of p.gates || []) M.clampGate(p, g); },
    // Geometry of a gate on its fence, shaped like openingGeo: jamb points s and e, centre c, unit vectors in v.
    gateGeo(p, g) {
      const fe = M.find(p, 'fence', g.fence);
      if (!fe) return null;
      const v = M.wallVec(fe);
      const w = Math.min(g.w, Math.max(0.4, v.L - 0.2));
      const pos = Math.max(w / 2, Math.min(v.L - w / 2, g.pos));
      const c = { x: v.a.x + v.ux * pos, y: v.a.y + v.uy * pos };
      return {
        fence: fe, v, t: 0.12, c, w,
        s: { x: c.x - (v.ux * w) / 2, y: c.y - (v.uy * w) / 2 },
        e: { x: c.x + (v.ux * w) / 2, y: c.y + (v.uy * w) / 2 },
        from: pos - w / 2, to: pos + w / 2
      };
    },

    /* ---------- walls & openings ---------- */
    wallVec(w) {
      const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1e-9;
      const ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L;
      return { a: { x: w.x1, y: w.y1 }, b: { x: w.x2, y: w.y2 }, L, ux, uy, nx: -uy, ny: ux };
    },

    clampOpening(p, o) {
      const w = M.find(p, 'wall', o.wall);
      if (!w) return;
      const v = M.wallVec(w);
      o.w = Math.max(0.3, Math.min(o.w, v.L));
      o.pos = Math.max(o.w / 2, Math.min(v.L - o.w / 2, o.pos));
    },

    // Geometry of an opening: jamb points s (start side) and e, centre c, wall unit u and normal n.
    openingGeo(p, o) {
      const w = M.find(p, 'wall', o.wall);
      if (!w) return null;
      const v = M.wallVec(w);
      const pos = Math.max(o.w / 2, Math.min(v.L - o.w / 2, o.pos));
      const c = { x: v.a.x + v.ux * pos, y: v.a.y + v.uy * pos };
      return {
        wall: w, v, t: w.t, c,
        s: { x: c.x - (v.ux * o.w) / 2, y: c.y - (v.uy * o.w) / 2 },
        e: { x: c.x + (v.ux * o.w) / 2, y: c.y + (v.uy * o.w) / 2 },
        from: pos - o.w / 2, to: pos + o.w / 2
      };
    },

    // Add a wall from a to b, skipping any stretch already covered by a collinear wall.
    addWall(p, a, b, t, kind) {
      const L = G.len(a, b);
      if (L < 0.05) return [];
      const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
      const perp = (x, y) => (x - a.x) * -uy + (y - a.y) * ux;
      let iv = [[0, L]];
      for (const w of p.walls) {
        if (Math.abs(perp(w.x1, w.y1)) > 0.02 || Math.abs(perp(w.x2, w.y2)) > 0.02) continue;
        let s1 = (w.x1 - a.x) * ux + (w.y1 - a.y) * uy, s2 = (w.x2 - a.x) * ux + (w.y2 - a.y) * uy;
        if (s1 > s2) [s1, s2] = [s2, s1];
        iv = G.subtract(iv, s1, s2);
      }
      const made = [];
      for (const [s, e] of iv) {
        if (e - s < 0.05) continue;
        const w = {
          id: M.uid('w'), t: t || 0.15, kind: kind || 'interior',
          x1: G.round(a.x + ux * s), y1: G.round(a.y + uy * s),
          x2: G.round(a.x + ux * e), y2: G.round(a.y + uy * e)
        };
        p.walls.push(w);
        made.push(w);
      }
      return made;
    },

    addPolyWalls(p, pts, t, kind) {
      const made = [];
      for (let i = 0; i < pts.length; i++) made.push(...M.addWall(p, pts[i], pts[(i + 1) % pts.length], t, kind));
      return made;
    },

    // Exterior if either side of the wall is outside every indoor room.
    classifyWall(p, w) {
      const enclosed = p.rooms.filter((r) => r.use === 'indoor');
      const inside = (pt) => enclosed.some((r) => G.pointInPoly(pt, r.pts));
      const v = M.wallVec(w);
      const m = { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 };
      const a = inside({ x: m.x + v.nx * 0.3, y: m.y + v.ny * 0.3 });
      const b = inside({ x: m.x - v.nx * 0.3, y: m.y - v.ny * 0.3 });
      return a && b ? 'interior' : 'exterior';
    },

    /* ---------- rooms ---------- */
    roomArea(r) { return G.area(r.pts); },

    roomSize(r) {
      if (!G.isAxisRect(r.pts)) return null;
      const b = G.bbox(r.pts);
      return { w: b.w, h: b.h };
    },

    /* ---------- clear sizes ----------
       Room outlines sit on wall centre lines. Sizes shown to the owner are clear sizes between
       wall faces: each edge with a wall on it gives up half that wall's thickness. */

    // Half the thickness of the thickest wall running along segment ab (0 if none).
    edgeInset(p, a, b) {
      const L = G.len(a, b);
      if (L < 1e-6) return 0;
      const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
      const perp = (x, y) => Math.abs((x - a.x) * -uy + (y - a.y) * ux);
      let t = 0;
      for (const w of p.walls) {
        if (perp(w.x1, w.y1) > 0.01 || perp(w.x2, w.y2) > 0.01) continue;
        let s1 = (w.x1 - a.x) * ux + (w.y1 - a.y) * uy, s2 = (w.x2 - a.x) * ux + (w.y2 - a.y) * uy;
        if (s1 > s2) [s1, s2] = [s2, s1];
        if (s2 > 0.01 && s1 < L - 0.01) t = Math.max(t, w.t / 2);
      }
      return t;
    },

    roomInsets(p, r) {
      const b = G.bbox(r.pts), x0 = b.x, x1 = b.x + b.w, y0 = b.y, y1 = b.y + b.h;
      return {
        l: M.edgeInset(p, { x: x0, y: y0 }, { x: x0, y: y1 }),
        r: M.edgeInset(p, { x: x1, y: y0 }, { x: x1, y: y1 }),
        t: M.edgeInset(p, { x: x0, y: y0 }, { x: x1, y: y0 }),
        b: M.edgeInset(p, { x: x0, y: y1 }, { x: x1, y: y1 })
      };
    },

    // Clear length and width inside the walls. For L-shapes and other outlines these are the
    // overall extents; rect tells whether the room is a plain rectangle.
    clearSize(p, r) {
      const pts = G.simplify(r.pts);
      if (pts.length < 3) return null;
      const b = G.bbox(pts), n = pts.length;
      const side = (test) => {
        let t = 0;
        for (let i = 0; i < n; i++) if (test(pts[i]) && test(pts[(i + 1) % n])) t = Math.max(t, M.edgeInset(p, pts[i], pts[(i + 1) % n]));
        return t;
      };
      const l = side((q) => Math.abs(q.x - b.x) < 1e-3), rr = side((q) => Math.abs(q.x - b.x - b.w) < 1e-3);
      const t = side((q) => Math.abs(q.y - b.y) < 1e-3), bt = side((q) => Math.abs(q.y - b.y - b.h) < 1e-3);
      return { w: b.w - l - rr, h: b.h - t - bt, rect: G.isAxisRect(pts) };
    },

    // Usable floor area inside the walls. Exact for rectangles, L- and T-shapes: every edge moves
    // inwards by half its wall and the corners are re-joined. Close for slanted outlines.
    clearArea(p, r) {
      const pts = G.simplify(r.pts), n = pts.length;
      if (n < 3) return 0;
      if (G.isOrtho(pts)) {
        const sh = [];
        for (let i = 0; i < n; i++) {
          const a = pts[i], c = pts[(i + 1) % n], L = G.len(a, c);
          const ux = (c.x - a.x) / L, uy = (c.y - a.y) / L;
          let nx = -uy, ny = ux;
          if (!G.pointInPoly({ x: (a.x + c.x) / 2 + nx * 0.01, y: (a.y + c.y) / 2 + ny * 0.01 }, pts)) { nx = -nx; ny = -ny; }
          const d = M.edgeInset(p, a, c);
          sh.push({ vertical: Math.abs(ux) < 0.5, x: a.x + nx * d, y: a.y + ny * d });
        }
        const q = sh.map((e1, i) => { const e0 = sh[(i - 1 + n) % n]; return e0.vertical ? { x: e0.x, y: e1.y } : { x: e1.x, y: e0.y }; });
        return G.area(q);
      }
      let a = G.area(pts);
      for (let i = 0; i < n; i++) a -= G.len(pts[i], pts[(i + 1) % n]) * M.edgeInset(p, pts[i], pts[(i + 1) % n]);
      return Math.max(0, a);
    },

    // Set a rectangular room's clear size by moving its right and bottom walls, the same way
    // dragging those walls would: walls meeting them stretch and neighbours on the far side shrink.
    resizeClear(p, r, cw, ch) {
      const c = M.clearSize(p, r);
      if (!c || !c.rect) return;
      const b = G.bbox(r.pts);
      if (cw != null && Math.abs(cw - c.w) > 1e-4) M.shiftLine(p, true, b.x + b.w, b.y, b.y + b.h, cw - c.w);
      const b2 = G.bbox(r.pts);
      if (ch != null && Math.abs(ch - c.h) > 1e-4) M.shiftLine(p, false, b2.y + b2.h, b2.x, b2.x + b2.w, ch - c.h);
    },

    // The straight run a wall belongs to: it plus every wall on the same line joined end to end.
    lineRun(p, wall) {
      const vertical = Math.abs(wall.x1 - wall.x2) < 1e-6, horizontal = Math.abs(wall.y1 - wall.y2) < 1e-6;
      if (!vertical && !horizontal) return null;
      const at = vertical ? wall.x1 : wall.y1;
      const on = (w) => (vertical ? Math.abs(w.x1 - at) < 0.01 && Math.abs(w.x2 - at) < 0.01 : Math.abs(w.y1 - at) < 0.01 && Math.abs(w.y2 - at) < 0.01);
      const span = (w) => (vertical ? [Math.min(w.y1, w.y2), Math.max(w.y1, w.y2)] : [Math.min(w.x1, w.x2), Math.max(w.x1, w.x2)]);
      const walls = [wall];
      let [a, c] = span(wall), grew = true;
      while (grew) {
        grew = false;
        for (const w of p.walls) {
          if (walls.includes(w) || !on(w)) continue;
          const [s0, s1] = span(w);
          if (s0 <= c + 0.01 && s1 >= a - 0.01) { walls.push(w); a = Math.min(a, s0); c = Math.max(c, s1); grew = true; }
        }
      }
      // a point lies on the run if it is on the line within its extent
      const touches = (x, y) => (vertical ? Math.abs(x - at) < 0.01 && y >= a - 0.01 && y <= c + 0.01 : Math.abs(y - at) < 0.01 && x >= a - 0.01 && x <= c + 0.01);
      return { walls, vertical, at, a, c, touches };
    },

    // Move a straight wall line by d, straight across itself: the whole run of walls on it that
    // overlaps [lo, hi], wall ends and room or surface corners on that run, and its openings.
    // Walls meeting the run stretch, so every corner stays square.
    shiftLine(p, vertical, at, lo, hi, d) {
      const on = (w) => (vertical ? Math.abs(w.x1 - at) < 0.01 && Math.abs(w.x2 - at) < 0.01 : Math.abs(w.y1 - at) < 0.01 && Math.abs(w.y2 - at) < 0.01);
      const span = (w) => (vertical ? [Math.min(w.y1, w.y2), Math.max(w.y1, w.y2)] : [Math.min(w.x1, w.x2), Math.max(w.x1, w.x2)]);
      const seed = p.walls.find((w) => on(w) && span(w)[1] > lo + 0.01 && span(w)[0] < hi - 0.01);
      const run = seed ? M.lineRun(p, seed) : null;
      const moved = run ? run.walls : [];
      const a = run ? Math.min(run.a, lo) : lo, c = run ? Math.max(run.c, hi) : hi;
      const dx = vertical ? d : 0, dy = vertical ? 0 : d;
      const touches = (x, y) => (vertical ? Math.abs(x - at) < 0.01 && y >= a - 0.01 && y <= c + 0.01 : Math.abs(y - at) < 0.01 && x >= a - 0.01 && x <= c + 0.01);
      for (const w of p.walls) {
        const all = moved.includes(w);
        if (all || touches(w.x1, w.y1)) { w.x1 = G.round(w.x1 + dx); w.y1 = G.round(w.y1 + dy); }
        if (all || touches(w.x2, w.y2)) { w.x2 = G.round(w.x2 + dx); w.y2 = G.round(w.y2 + dy); }
      }
      for (const list of [p.rooms, p.areas]) {
        for (const r of list) r.pts = r.pts.map((q) => (touches(q.x, q.y) ? { x: G.round(q.x + dx), y: G.round(q.y + dy) } : q));
      }
      for (const o of p.openings) M.clampOpening(p, o);
    },

    // One-off conversion for designs drawn when sizes meant wall centre lines: grow every room so
    // its clear size equals the size it had on centre lines. Works per axis: each wall or room edge
    // line gets a new position, as close as possible, with every room span wide enough. Everything
    // between lines moves proportionally; the yard between the house and the lot edge absorbs the growth.
    toClearSizes(p) {
      const axisMap = (vertical) => {
        const end = vertical ? p.lot.w : p.lot.h;
        const lines = new Set(), reqs = [];
        for (const r of p.rooms) {
          if (!G.isAxisRect(r.pts)) continue;
          const b = G.bbox(r.pts), i = M.roomInsets(p, r);
          const lo = G.round(vertical ? b.x : b.y), hi = G.round(vertical ? b.x + b.w : b.y + b.h);
          const add = vertical ? i.l + i.r : i.t + i.b;
          lines.add(lo); lines.add(hi);
          if (add > 0) reqs.push({ lo, hi, need: hi - lo + add });
        }
        for (const w of p.walls) {
          if (vertical ? Math.abs(w.x1 - w.x2) < 1e-6 : Math.abs(w.y1 - w.y2) < 1e-6) lines.add(G.round(vertical ? w.x1 : w.y1));
        }
        const xs = [...lines].filter((v) => v > 0 && v < end).sort((u, v) => u - v);
        const X = new Map();
        xs.forEach((x, i) => {
          let v = i === 0 ? x : X.get(xs[i - 1]) + (x - xs[i - 1]);
          for (const q of reqs) if (q.hi === x && X.has(q.lo)) v = Math.max(v, X.get(q.lo) + q.need);
          X.set(x, v);
        });
        if (!xs.length) return { f: (v) => v, end };
        const last = xs[xs.length - 1];
        const newEnd = X.get(last) > end - 0.5 ? end + (X.get(last) - last) : end;
        const knots = [[0, 0]].concat(xs.map((x) => [x, X.get(x)]), [[end, newEnd]]);
        const f = (v) => {
          if (v <= 0) return v;
          for (let i = 1; i < knots.length; i++) {
            if (v <= knots[i][0]) {
              const [x0, y0] = knots[i - 1], [x1, y1] = knots[i];
              return x1 === x0 ? y1 : y0 + ((v - x0) * (y1 - y0)) / (x1 - x0);
            }
          }
          return v + (newEnd - end);
        };
        return { f, end: newEnd };
      };
      const mx = axisMap(true), my = axisMap(false);
      const P = (q) => ({ x: G.round(mx.f(q.x)), y: G.round(my.f(q.y)) });
      const centres = new Map(p.openings.map((o) => { const g = M.openingGeo(p, o); return [o.id, g ? g.c : null]; }));
      const gcentres = new Map(p.gates.map((g) => { const q = M.gateGeo(p, g); return [g.id, q ? q.c : null]; }));
      for (const w of p.walls) { const a = P({ x: w.x1, y: w.y1 }), b = P({ x: w.x2, y: w.y2 }); w.x1 = a.x; w.y1 = a.y; w.x2 = b.x; w.y2 = b.y; }
      for (const r of p.rooms) r.pts = r.pts.map(P);
      for (const a of p.areas) a.pts = a.pts.map(P);
      for (const e of p.items.concat(p.plants)) { const q = P(e); e.x = q.x; e.y = q.y; }
      for (const fe of p.fences) { const a = P({ x: fe.x1, y: fe.y1 }), b = P({ x: fe.x2, y: fe.y2 }); fe.x1 = a.x; fe.y1 = a.y; fe.x2 = b.x; fe.y2 = b.y; }
      for (const g of p.gates) {
        const c = gcentres.get(g.id), fe = M.find(p, 'fence', g.fence);
        if (!c || !fe) continue;
        const v = M.wallVec(fe);
        g.pos = G.round(G.project(P(c), v.a, v.b).t * v.L);
        M.clampGate(p, g);
      }
      for (const o of p.openings) {
        const c = centres.get(o.id), w = M.find(p, 'wall', o.wall);
        if (!c || !w) continue;
        const v = M.wallVec(w);
        o.pos = G.round(G.project(P(c), v.a, v.b).t * v.L);
        M.clampOpening(p, o);
      }
      p.lot = { w: G.round(mx.end, 2), h: G.round(my.end, 2) };
      p.settings.sizes = 'clear';
      return p;
    },

    nextName(p, kind) {
      const base = (FP.catalog.roomKinds[kind] || FP.catalog.roomKinds.other).label;
      const used = new Set(p.rooms.map((r) => r.name));
      if (!used.has(base)) return base;
      for (let i = 2; ; i++) if (!used.has(base + ' ' + i)) return base + ' ' + i;
    },

    // Bounding box of everything built: walls plus indoor and covered rooms.
    /* ---------- importing a house from another design ---------- */
    // Footprint of a whole house, outer wall face to outer wall face: every wall and every room outline.
    houseFootprint(p) {
      const pts = [];
      for (const w of p.walls) pts.push({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
      for (const r of p.rooms) pts.push(...r.pts);
      if (!pts.length) return null;
      const b = G.bbox(pts), pad = p.walls.reduce((m, w) => Math.max(m, w.t / 2), 0);
      return { x: G.round(b.x - pad), y: G.round(b.y - pad), w: G.round(b.w + pad * 2), h: G.round(b.h + pad * 2) };
    },
    // Size of a footprint after turning the house clockwise by rot (0, 90, 180, 270).
    turnedSize(fp, rot) { return rot % 180 ? { w: fp.h, h: fp.w } : { w: fp.w, h: fp.h }; },
    SIDES: ['north', 'east', 'south', 'west'],
    turnSide(side, rot) { return M.SIDES[(M.SIDES.indexOf(side) + (((rot / 90) % 4) + 4) % 4) % 4]; },
    // Which side of its footprint a point lies on.
    sideOf(fp, q) {
      const dx = (q.x - (fp.x + fp.w / 2)) / fp.w, dy = (q.y - (fp.y + fp.h / 2)) / fp.h;
      return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'east' : 'west') : (dy > 0 ? 'south' : 'north');
    },
    // Sides of the house that its exterior doors (not windows) open on, most doors first.
    doorSides(p, fp) {
      const n = {};
      for (const o of p.openings) {
        if (o.type === 'window') continue;
        const g = M.openingGeo(p, o);
        if (!g || g.wall.kind !== 'exterior') continue;
        const s = M.sideOf(fp, g.c);
        n[s] = (n[s] || 0) + 1;
      }
      return Object.entries(n).sort((a, b) => b[1] - a[1]).map(([s]) => s);
    },
    // Copy the house of src into target: turned clockwise by rot, with its outer top-left corner at (x, y).
    // Plants standing where the house lands are removed. Returns counts and the rectangle it covers.
    importHouse(target, src, o) {
      const fp = M.houseFootprint(src);
      if (!fp) return null;
      const rot = (((Math.round((o.rot || 0) / 90) * 90) % 360) + 360) % 360, a = (rot * Math.PI) / 180, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
      const size = M.turnedSize(fp, rot);
      const turn = (q) => { const dx = q.x - fp.x, dy = q.y - fp.y; return { x: dx * c - dy * s, y: dx * s + dy * c }; };
      const k = [turn({ x: fp.x, y: fp.y }), turn({ x: fp.x + fp.w, y: fp.y + fp.h })];
      const ox = Math.min(k[0].x, k[1].x), oy = Math.min(k[0].y, k[1].y);
      const T = (q) => { const r = turn(q); return { x: G.round(o.x + r.x - ox, 2), y: G.round(o.y + r.y - oy, 2) }; };
      const copy = (v) => JSON.parse(JSON.stringify(v));
      const out = { walls: 0, openings: 0, rooms: 0, items: 0, plantsRemoved: 0, rect: { x: o.x, y: o.y, w: size.w, h: size.h } };
      const ids = new Map();
      for (const w of src.walls) {
        const p1 = T({ x: w.x1, y: w.y1 }), p2 = T({ x: w.x2, y: w.y2 }), n = Object.assign(copy(w), { id: M.uid('w'), x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
        ids.set(w.id, n.id); target.walls.push(n); out.walls++;
      }
      for (const op of src.openings) {
        if (!ids.has(op.wall)) continue;
        target.openings.push(Object.assign(copy(op), { id: M.uid('o'), wall: ids.get(op.wall) })); out.openings++;
      }
      const groups = M.roofGroups(src);
      for (const r of src.rooms) {
        const n = Object.assign(copy(r), { id: M.uid('r'), pts: r.pts.map(T) });
        const g = r.roofShape && groups.find((q) => q.rooms.includes(r));
        if (g) n.roofShape = M.turnRoofShape(r.roofShape, M.roofAlongX(g), rot / 90);
        target.rooms.push(n); out.rooms++;
      }
      if (o.furniture) {
        for (const it of src.items) {
          if (it.x < fp.x - 0.5 || it.x > fp.x + fp.w + 0.5 || it.y < fp.y - 0.5 || it.y > fp.y + fp.h + 0.5) continue;
          const q = T(it);
          target.items.push(Object.assign(copy(it), { id: M.uid('i'), x: q.x, y: q.y, rot: (((it.rot || 0) + rot) % 360 + 360) % 360 })); out.items++;
        }
      }
      if (o.look) {
        target.settings.style = copy(src.settings.style);
        target.settings.roof = copy(src.settings.roof);
        target.settings.wallH = src.settings.wallH;
      }
      const R = out.rect, before = target.plants.length;
      target.plants = target.plants.filter((pl) => !(pl.x > R.x - 0.3 && pl.x < R.x + R.w + 0.3 && pl.y > R.y - 0.3 && pl.y < R.y + R.h + 0.3));
      out.plantsRemoved = before - target.plants.length;
      return out;
    },

    houseBounds(p) {
      const pts = [];
      for (const w of p.walls) pts.push({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
      for (const r of p.rooms) if (r.use !== 'outdoor') pts.push(...r.pts);
      return pts.length ? G.bbox(pts) : null;
    },

    /* ---------- heights & roof ---------- */
    // Rooms the house roof covers: every indoor room, plus covered rooms (gallery, porch, carport) set to sit under
    // it (cover: 'house') instead of having a flat roof of their own.
    underRoof(r) { return !!r && (r.use === 'indoor' || (r.use === 'covered' && r.cover === 'house')); },

    // How one building's pitched roof is laid out. It is kept on every room of the building (a copy each), so it
    // survives rooms being added, deleted or split off.
    //   dir:   'auto' (ridge along the longer side) | 'x' (ridge runs left to right) | 'y' (top to bottom)
    //   ridge: where the ridge (a butterfly roof's valley) sits across the roof, 0–1 from the top or left wall line
    //   high:  shed roofs only, which side is high: 'start' (top or left) | 'end' (bottom or right)
    //   fit:   'box' (straight eaves round the building's bounding rectangle) | 'walls' (the eaves follow the walls,
    //          so the roof stops where a wall steps back)
    cleanRoofShape(s) {
      s = s || {};
      const ridge = +s.ridge;
      return {
        dir: s.dir === 'x' || s.dir === 'y' ? s.dir : 'auto', ridge: isFinite(ridge) ? Math.max(0.05, Math.min(0.95, ridge)) : 0.5,
        high: s.high === 'end' ? 'end' : 'start', fit: s.fit === 'walls' ? 'walls' : 'box'
      };
    },
    setRoofShape(p, roomIds, shape) {
      const s = M.cleanRoofShape(shape), ids = new Set(roomIds);
      for (const r of p.rooms) if (ids.has(r.id)) r.roofShape = Object.assign({}, s);
    },
    roofAlongX(grp) {
      const d = grp.shape.dir;
      return d === 'x' ? true : d === 'y' ? false : grp.bounds.w >= grp.bounds.h;
    },
    // The same shape after turning its building clockwise by 90° × steps (alongX: its ridge ran left to right).
    turnRoofShape(shape, alongX, steps) {
      const s = M.cleanRoofShape(shape);
      for (let i = 0; i < ((steps % 4) + 4) % 4; i++) {
        // the top edge turns to the right and the left edge to the top
        if (alongX) { s.ridge = 1 - s.ridge; s.high = s.high === 'end' ? 'start' : 'end'; }
        if (s.dir !== 'auto') s.dir = s.dir === 'x' ? 'y' : 'x';
        alongX = !alongX;
      }
      return s;
    },

    // The separate buildings of a plot: rooms under the house roof that touch or sit within wall thickness of each
    // other share one roof, rooms further apart (a second house, stables, a guest cottage) get their own.
    // Returns [{ rooms, bounds, shape, house }] houses first, largest first.
    roofGroups(p, gap = 0.5) {
      const rooms = p.rooms.filter((r) => M.underRoof(r) && r.pts.length > 2);
      const near = (a, b) => {
        const edges = (r) => r.pts.map((q, i) => [q, r.pts[(i + 1) % r.pts.length]]);
        for (const [A, B] of [[a, b], [b, a]]) {
          for (const q of A.pts) {
            if (G.pointInPoly(q, B.pts)) return true;
            for (const [s, t] of edges(B)) if (G.project(q, s, t).d <= gap) return true;
          }
        }
        return false;
      };
      const parent = rooms.map((_, i) => i), find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
        const bi = G.bbox(rooms[i].pts), bj = G.bbox(rooms[j].pts);
        if (bi.x > bj.x + bj.w + gap || bj.x > bi.x + bi.w + gap || bi.y > bj.y + bj.h + gap || bj.y > bi.y + bi.h + gap) continue;
        if (near(rooms[i], rooms[j])) parent[find(i)] = find(j);
      }
      const map = new Map();
      rooms.forEach((r, i) => { const k = find(i); if (!map.has(k)) map.set(k, []); map.get(k).push(r); });
      return [...map.values()].map((rs) => {
        // indoor rooms first, then the largest: the first one carrying a roof shape sets the building's
        rs.sort((a, b) => (b.use === 'indoor') - (a.use === 'indoor') || G.area(b.pts) - G.area(a.pts));
        const own = rs.find((r) => r.roofShape);
        return { rooms: rs, bounds: G.bbox(rs.flatMap((r) => r.pts)), shape: M.cleanRoofShape(own && own.roofShape), house: rs.some((r) => r.use === 'indoor') };
      }).sort((x, y) => (y.house - x.house) || y.bounds.w * y.bounds.h - x.bounds.w * x.bounds.h);
    },
    // Footprint of the main (largest) building. Its width sets the roof height shown in the inspector.
    roofBounds(p) {
      const g = M.roofGroups(p);
      return g.length ? g[0].bounds : null;
    },

    // One building's pitched roof in plan coordinates. Each face is a plane z = a·x + b·y + c, in metres above the
    // wall top; the roof is the lowest face at every point (the highest for a butterfly roof, whose faces fall to a
    // valley). Slopes start at the wall lines (the room outlines) and both eaves stay level with the wall top, so a
    // ridge set off centre makes the longer side shallower. The pitch is the steeper side's, and a hip roof's ends.
    // u runs along the ridge, s across it; side A is the top or left one.
    roofPlan(p, grp) {
      const R = p.settings.roof, b = grp.bounds, sh = grp.shape || M.cleanRoofShape();
      if (R.type === 'flat' || R.type === 'parapet') return null;
      const alongX = M.roofAlongX(grp), tan = Math.tan((R.pitch * Math.PI) / 180);
      const u0 = alongX ? b.x : b.y, u1 = u0 + (alongX ? b.w : b.h);
      const s0 = alongX ? b.y : b.x, span = alongX ? b.h : b.w, s1 = s0 + span;
      const runA = span * sh.ridge, runB = span - runA, sr = s0 + runA;
      const pl = (ku, ks, c) => (alongX ? { a: ku, b: ks, c } : { a: ks, b: ku, c });
      let planes, mode = 'min', rise, tA = tan, tB = tan;
      if (R.type === 'shed') {
        rise = span * tan;
        planes = [sh.high === 'end' ? pl(0, tan, -tan * s0) : pl(0, -tan, tan * s1)];
      } else {
        rise = Math.min(runA, runB) * tan;
        tA = runA > 1e-6 ? rise / runA : tan; tB = runB > 1e-6 ? rise / runB : tan;
        if (R.type === 'butterfly') { mode = 'max'; planes = [pl(0, -tA, tA * sr), pl(0, tB, -tB * sr)]; }
        else {
          planes = [pl(0, tA, -tA * s0), pl(0, -tB, tB * s1)];
          if (R.type === 'hip') planes.push(pl(tan, 0, -tan * u0), pl(-tan, 0, tan * u1));
        }
      }
      return Object.assign({ type: R.type, alongX, u0, u1, s0, s1, sr, span, runA, runB, rise, tan, tA, tB, planes, mode, bounds: b, o: R.overhang }, M.roofArea(grp, sh.fit, R.overhang));
    },
    // Where the roof is, in plan. walls: its outline at the wall lines (the building's bounding rectangle, or with
    // fit 'walls' the outline of its rooms, square corners only); tiles: rectangles that tile the roof, overhang
    // included; edges: the roof's outer edges, with n pointing out. fit says which outline was used.
    roofArea(grp, fit, o) {
      const b = grp.bounds;
      let base = null;
      if (fit === 'walls' && grp.rooms.every((r) => G.isOrtho(r.pts))) {
        const corners = grp.rooms.flatMap((r) => r.pts.map((q) => ({ x0: q.x, y0: q.y, x1: q.x, y1: q.y })));
        // rooms drawn a little apart still read as one building: gaps under 0.6 m between rooms are roofed over
        base = G.rectUnion(corners, (x, y) => grp.rooms.some((r) => G.pointInPoly({ x, y }, r.pts)),
          (w, h, on, i, j) => (w < 0.6 && on(i - 1, j) && on(i + 1, j)) || (h < 0.6 && on(i, j - 1) && on(i, j + 1)));
        if (!base.tiles.length) base = null;
      }
      const used = base ? 'walls' : 'box';
      if (!base) base = G.rectUnion([{ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }]);
      const area = G.rectUnion(base.tiles.map((t) => ({ x0: t.x0 - o, y0: t.y0 - o, x1: t.x1 + o, y1: t.y1 + o })));
      return { fit: used, walls: base.edges, base: base.tiles, tiles: area.tiles, edges: area.edges };
    },
    // Height of the roof surface above the wall top at plan point (x, y).
    roofZ(plan, x, y) {
      let z = plan.mode === 'max' ? -Infinity : Infinity;
      for (const q of plan.planes) { const v = q.a * x + q.b * y + q.c; z = plan.mode === 'max' ? Math.max(z, v) : Math.min(z, v); }
      return z;
    },
    // The roof faces over the footprint plus the overhang: [{ plane, pts: [{ x, y, z }] }], each one convex.
    roofFaces(plan) {
      const b = plan.bounds, o = plan.o, sg = plan.mode === 'max' ? -1 : 1;
      const rect = G.rectPts(b.x - o, b.y - o, b.w + 2 * o, b.h + 2 * o), faces = [];
      plan.planes.forEach((q, i) => {
        let poly = rect;
        plan.planes.forEach((r, j) => { if (j !== i && poly.length >= 3) poly = G.clipHalf(poly, sg * (q.a - r.a), sg * (q.b - r.b), sg * (q.c - r.c)); });
        if (poly.length >= 3 && G.area(poly) > 1e-4) faces.push({ plane: q, pts: poly.map((v) => ({ x: v.x, y: v.y, z: q.a * v.x + q.b * v.y + q.c })) });
      });
      return faces;
    },
    // The faces cut to the roof's outline (M.roofArea), for drawing: pieces of one face lie in one plane.
    roofPieces(plan) {
      const out = [];
      for (const f of M.roofFaces(plan)) for (const t of plan.tiles) {
        const poly = G.clipRect(f.pts, t), q = f.plane;
        if (poly.length >= 3 && G.area(poly) > 1e-6) out.push({ plane: q, pts: poly.map((v) => ({ x: v.x, y: v.y, z: q.a * v.x + q.b * v.y + q.c })) });
      }
      return out;
    },
    // Ridges, hips and valleys in plan: where two faces meet, inside the roof's outline. [[a, b], ...]
    roofRidges(plan) {
      const b = plan.bounds, o = plan.o, e = 1e-6, seen = new Set(), out = [];
      const X0 = b.x - o, X1 = b.x + b.w + o, Y0 = b.y - o, Y1 = b.y + b.h + o;
      const rim = (a, c) => [[a.x, c.x, X0], [a.x, c.x, X1], [a.y, c.y, Y0], [a.y, c.y, Y1]].some(([u, v, w]) => Math.abs(u - w) < e && Math.abs(v - w) < e);
      for (const f of M.roofFaces(plan)) f.pts.forEach((a, i) => {
        const c = f.pts[(i + 1) % f.pts.length];
        if (rim(a, c)) return; // an outer edge
        const k = [a, c].map((q) => q.x.toFixed(3) + ',' + q.y.toFixed(3)).sort().join('|');
        if (seen.has(k)) return;
        seen.add(k);
        for (const t of plan.tiles) {
          const s = G.clipSeg(a, c, [{ x: t.x0, y: t.y0 }, { x: t.x1, y: t.y0 }, { x: t.x1, y: t.y1 }, { x: t.x0, y: t.y1 }]);
          if (s && G.len(s[0], s[1]) > 0.01) out.push(s);
        }
      });
      return out;
    },
    // Roof height along the straight line from a to b: the points where it bends, as [{ t, x, y, z }], t from 0 to 1.
    roofProfile(plan, a, b) {
      const ts = [0, 1], P = plan.planes;
      const f = (q, t) => q.a * (a.x + (b.x - a.x) * t) + q.b * (a.y + (b.y - a.y) * t) + q.c;
      for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
        const d0 = f(P[i], 0) - f(P[j], 0), d1 = f(P[i], 1) - f(P[j], 1);
        if (Math.abs(d0 - d1) < 1e-9) continue;
        const t = d0 / (d0 - d1);
        if (t > 1e-6 && t < 1 - 1e-6) ts.push(t);
      }
      return ts.sort((x, y) => x - y).map((t) => {
        const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
        return { t, x, y, z: M.roofZ(plan, x, y) };
      });
    },

    // How far the roof rises above the top of the walls (of the main building).
    PARAPET: 0.45,
    roofRise(p) {
      const R = p.settings.roof, g = M.roofGroups(p)[0];
      if (R.type === 'flat' || !g) return R.slab;
      if (R.type === 'parapet') return R.slab + M.PARAPET;
      return M.roofPlan(p, g).rise;
    },

    /* ---------- style & finishes ---------- */
    styleFields(key) {
      const s = FP.catalog.styles[key] || FP.catalog.styles.modern;
      return {
        preset: key, finish: s.finish, extColor: s.extColor, trim: s.trim, window: s.window, door: s.door, doorColor: s.doorColor,
        intDoor: s.intDoor, intDoorColor: s.intDoorColor, wall: s.wall, ceiling: s.ceiling, cornice: s.cornice, columns: s.columns
      };
    },
    // Apply a house style: exterior, roof, doors, windows, paint; floors too unless keepFloors.
    // Room-by-room wall colours are cleared so the new paint shows everywhere.
    applyStyle(p, key, keepFloors) {
      const s = FP.catalog.styles[key];
      if (!s) return;
      p.settings.style = M.styleFields(key);
      Object.assign(p.settings.roof, s.roof);
      for (const r of p.rooms) {
        if (r.use !== 'indoor') continue;
        r.wallColor = null;
        if (keepFloors) continue;
        const f = M.WET.includes(r.kind) ? s.wetFloor : s.floor;
        r.floor = f[0]; r.floorColor = f[1];
      }
    },
    WET: ['bath', 'laundry', 'kitchen'],
    floorColor(r) { return r.floorColor || (FP.catalog.floors[r.floor] || FP.catalog.floors.tile).color; },
    wallColor(p, r) { return (r && r.wallColor) || p.settings.style.wall; },

    // Top of the roof above the floor. Wall height and roof height move together:
    // setting one keeps the roof shape and changes the other.
    roofHeight(p) { return p.settings.wallH + M.roofRise(p); },
    setRoofHeight(p, h) { p.settings.wallH = G.round(Math.max(2.2, Math.min(8, h - M.roofRise(p))), 2); },

    /* ---------- stats ---------- */
    stats(p) {
      const s = {
        rooms: [], indoor: 0, covered: 0, outdoor: 0,
        lot: M.lotArea(p), ground: {}, groundTotal: 0,
        plants: {}, plantCount: 0, fences: {}, gates: {}, openings: {}, wallLen: { exterior: 0, interior: 0 }
      };
      // Room areas are usable floor inside the walls. "Built" adds the walls: centre-line area of
      // the indoor rooms plus the outer half of the exterior walls.
      let centre = 0, outerHalf = 0;
      for (const r of p.rooms) {
        const a = M.clearArea(p, r);
        s.rooms.push({ id: r.id, name: r.name, use: r.use, kind: r.kind, area: a, size: M.clearSize(p, r) });
        s[r.use] += a;
        if (r.use === 'indoor') centre += G.area(r.pts);
      }
      for (const w of p.walls) if (w.kind === 'exterior') outerHalf += (Math.hypot(w.x2 - w.x1, w.y2 - w.y1) * w.t) / 2;
      s.indoorBuilt = s.indoor > 0 ? centre + outerHalf : 0;
      const order = { indoor: 0, covered: 1, outdoor: 2 };
      s.rooms.sort((a, b) => (a.use === b.use ? b.area - a.area : order[a.use] - order[b.use]));
      s.roofed = s.indoorBuilt + s.covered;
      for (const a of p.areas) {
        const v = G.area(a.pts);
        s.ground[a.material] = (s.ground[a.material] || 0) + v;
        s.groundTotal += v;
      }
      // Lot area not covered by the house or any drawn surface reads as lawn.
      s.openGround = Math.max(0, s.lot - s.roofed - s.outdoor - s.groundTotal);
      s.coverage = s.lot > 0 ? s.roofed / s.lot : 0;
      for (const pl of p.plants) { s.plants[pl.kind] = (s.plants[pl.kind] || 0) + 1; s.plantCount++; }
      for (const fe of p.fences) s.fences[fe.kind] = (s.fences[fe.kind] || 0) + Math.hypot(fe.x2 - fe.x1, fe.y2 - fe.y1);
      for (const g of p.gates) s.gates[g.kind] = (s.gates[g.kind] || 0) + 1;
      for (const o of p.openings) s.openings[o.type] = (s.openings[o.type] || 0) + 1;
      for (const w of p.walls) s.wallLen[w.kind === 'exterior' ? 'exterior' : 'interior'] += Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
      const hb = M.houseBounds(p);
      s.house = hb;
      return s;
    }
  };
})();
