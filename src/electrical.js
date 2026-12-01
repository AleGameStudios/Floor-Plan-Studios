// Electrical: the breaker panel, outlets, switches and lights of the house, grouped into circuits.
// Devices and circuits are stored; cables are not. They are routed from the design whenever it is shown: each
// circuit leaves the panel, rises into the ceiling space, visits its outlets and lights one after another (the
// nearest next), and drops down the wall to each one. A switch gets its own leg to the nearest light of its room.
//
//   device on a wall:    { id, kind, circuit, wall, pos, side, h }   pos = metres from the wall start, side = +1/-1
//                                                                    (which face), h = metres above the floor
//   device on a ceiling: { id, kind: 'light', circuit, x, y }
//   circuit:             { id, name, color, amps, use: 'lights' | 'outlets' | 'appliance' }
window.FP = window.FP || {};

(function () {
  const G = FP.geom, M = FP.model;
  const DEVICES = {
    panel: { label: 'Breaker panel', on: 'wall', h: 1.5, watts: 0, hint: 'Where the supply comes in. Every circuit starts here.' },
    outlet: { label: 'Outlet', on: 'wall', h: 0.3, watts: 200, use: 'outlets' },
    appliance: { label: 'Appliance outlet', on: 'wall', h: 1.1, watts: 2500, use: 'appliance', hint: 'Oven, air conditioner, water heater: each on a circuit of its own.' },
    switch: { label: 'Light switch', on: 'wall', h: 1.1, watts: 0, use: 'lights' },
    light: { label: 'Ceiling light', on: 'ceiling', watts: 15, use: 'lights' },
    sconce: { label: 'Wall light', on: 'wall', h: 1.9, watts: 10, use: 'lights' }
  };
  const USES = { lights: { label: 'Lights', amps: 10 }, outlets: { label: 'Outlets', amps: 16 }, appliance: { label: 'Appliance', amps: 25 } };
  const BREAKERS = [6, 10, 16, 20, 25, 32, 40];
  const COLORS = ['#f59e0b', '#2563eb', '#dc2626', '#16a34a', '#9333ea', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#4f46e5'];
  const FLOOR = 0.04, HEX = /^#[0-9a-f]{6}$/i;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const fin = (v) => typeof v === 'number' && isFinite(v);

  function nextColor(p) { const used = new Set(p.circuits.map((c) => c.color)); return COLORS.find((c) => !used.has(c)) || COLORS[p.circuits.length % COLORS.length]; }
  function addCircuit(p, use, name) {
    use = USES[use] ? use : 'outlets';
    const n = p.circuits.filter((c) => c.use === use).length;
    const c = { id: M.uid('c'), name: name || USES[use].label + (use === 'appliance' || n ? ' ' + (n + 1) : ''), color: nextColor(p), amps: USES[use].amps, use };
    p.circuits.push(c);
    return c;
  }
  // The circuit a new device of this kind joins: appliances get their own, the rest share the first of their use.
  function circuitFor(p, kind) {
    const use = (DEVICES[kind] || {}).use;
    if (!use) return null;
    if (use === 'appliance') return addCircuit(p, use);
    return p.circuits.find((c) => c.use === use) || addCircuit(p, use);
  }
  // Removing a circuit hands its devices to another of the same use, or removes them when there is none.
  function removeCircuit(p, id) {
    const c = p.circuits.find((q) => q.id === id);
    if (!c) return;
    p.circuits = p.circuits.filter((q) => q.id !== id);
    const heir = p.circuits.find((q) => q.use === c.use);
    if (heir) for (const d of p.elec) { if (d.circuit === id) d.circuit = heir.id; }
    else p.elec = p.elec.filter((d) => d.circuit !== id);
  }

  function normalize(p) {
    p.settings.volts = clamp(Math.round(+p.settings.volts || 220), 100, 250);
    p.circuits = (Array.isArray(p.circuits) ? p.circuits : []).filter((c) => c && typeof c.id === 'string');
    for (const c of p.circuits) {
      c.name = String(c.name || 'Circuit');
      c.use = USES[c.use] ? c.use : 'outlets';
      c.amps = clamp(Math.round(+c.amps || USES[c.use].amps), 2, 125);
      if (!HEX.test(c.color || '')) c.color = COLORS[p.circuits.indexOf(c) % COLORS.length];
    }
    const walls = new Map(p.walls.map((w) => [w.id, w])), ids = new Set(p.circuits.map((c) => c.id));
    p.elec = (p.elec || []).filter((d) => {
      if (!d || typeof d.id !== 'string' || !DEVICES[d.kind]) return false;
      return DEVICES[d.kind].on === 'wall' ? walls.has(d.wall) && fin(d.pos) : fin(d.x) && fin(d.y);
    });
    for (const d of p.elec) {
      const def = DEVICES[d.kind];
      if (def.on === 'wall') {
        d.side = d.side === -1 ? -1 : 1;
        d.h = clamp(fin(d.h) ? d.h : def.h, 0.05, Math.max(0.1, p.settings.wallH - 0.05));
        d.pos = Math.max(0, d.pos);
      }
      if (d.kind === 'panel') delete d.circuit;
      else if (!ids.has(d.circuit)) { const c = circuitFor(p, d.kind); d.circuit = c.id; ids.add(c.id); }
      if (d.watts != null && !(fin(d.watts) && d.watts >= 0)) delete d.watts;
    }
    pinAll(p);
  }
  const watts = (d) => (d.watts != null ? d.watts : DEVICES[d.kind].watts);

  // A device on a wall is screwed to the frame: its position is always the centre of a vertical stud that reaches
  // its height. Moving, typing a position, changing the frame or loading a design re-pins it to the nearest one.
  function pinDevice(p, d, faces) {
    if (!FP.framing || !d || !DEVICES[d.kind] || DEVICES[d.kind].on !== 'wall') return;
    const w = M.find(p, 'wall', d.wall);
    if (w) d.pos = FP.framing.nearestStud(p, w, d.pos, d.h, faces);
  }
  function pinAll(p) {
    if (!FP.framing) return;
    const seen = new Map();
    for (const d of p.elec || []) {
      if (DEVICES[d.kind].on !== 'wall') continue;
      const w = M.find(p, 'wall', d.wall);
      if (!w) continue;
      if (!seen.has(w.id)) seen.set(w.id, FP.framing.wallFaces(p, w));
      pinDevice(p, d, seen.get(w.id));
    }
  }

  // Where a device is: its point on the wall face (or the ceiling), the point on the wall's centre line behind
  // it, and the way it faces. o: { floor, top } in metres above the ground.
  function point(p, d, o) {
    const floor = o && o.floor != null ? o.floor : FLOOR, top = o && o.top != null ? o.top : floor + p.settings.wallH;
    if (DEVICES[d.kind].on !== 'wall') return { x: d.x, y: d.y, h: top, cx: d.x, cy: d.y, nx: 0, ny: 0, wall: null };
    const w = M.find(p, 'wall', d.wall);
    if (!w) return null;
    const v = M.wallVec(w), s = clamp(d.pos, Math.min(0.08, v.L / 2), Math.max(v.L / 2, v.L - 0.08));
    const cx = v.a.x + v.ux * s, cy = v.a.y + v.uy * s, k = d.side * (w.t / 2);
    return { x: cx + v.nx * k, y: cy + v.ny * k, h: floor + d.h, cx, cy, nx: v.nx * d.side, ny: v.ny * d.side, wall: w, s, v };
  }
  function roomAt(p, x, y) {
    let hit = null;
    for (const r of p.rooms) if (G.pointInPoly({ x, y }, r.pts)) { if (r.use === 'indoor') return r; hit = hit || r; }
    return hit;
  }
  const plen = (pts) => { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y, pts[i].h - pts[i - 1].h); return L; };
  // Along the ceiling space from a to b, square to the house: first across, then along.
  function across(a, b, h) {
    const pts = [{ x: a.x, y: a.y, h }];
    if (Math.abs(a.x - b.x) > 0.01 && Math.abs(a.y - b.y) > 0.01) pts.push({ x: b.x, y: a.y, h });
    pts.push({ x: b.x, y: b.y, h });
    return pts;
  }

  // The cables of every circuit: [{ circuit, color, pts: [{ x, y, h }], leg }], leg true for a switch leg.
  function routes(p, o) {
    const floor = o && o.floor != null ? o.floor : FLOOR, top = floor + p.settings.wallH, O = { floor, top };
    const panel = p.elec.find((d) => d.kind === 'panel'), out = [];
    const pp = panel && point(p, panel, O);
    if (!pp) return out;
    p.circuits.forEach((c, ci) => {
      const level = top + 0.07 + (ci % 6) * 0.03; // each circuit at its own height, so runs that share a path stay apart
      const devs = p.elec.filter((d) => d.circuit === c.id).map((d) => ({ d, q: point(p, d, O) })).filter((x) => x.q);
      const feed = devs.filter((x) => x.d.kind !== 'switch');
      if (!feed.length && !devs.length) return;
      // nearest next, starting at the panel
      const order = [], left = feed.slice();
      let cur = { x: pp.cx, y: pp.cy };
      while (left.length) {
        let bi = 0, bd = Infinity;
        left.forEach((x, i) => { const dd = Math.abs(x.q.cx - cur.x) + Math.abs(x.q.cy - cur.y); if (dd < bd) { bd = dd; bi = i; } });
        const nx = left.splice(bi, 1)[0];
        order.push(nx); cur = { x: nx.q.cx, y: nx.q.cy };
      }
      if (order.length) {
        const run = [{ x: pp.x, y: pp.y, h: pp.h }, { x: pp.cx, y: pp.cy, h: pp.h }, { x: pp.cx, y: pp.cy, h: level }];
        let at = { x: pp.cx, y: pp.cy };
        for (const x of order) { run.push(...across(at, { x: x.q.cx, y: x.q.cy }, level).slice(1)); at = { x: x.q.cx, y: x.q.cy }; }
        out.push({ circuit: c.id, color: c.color, pts: run });
        for (const x of order) {
          const q = x.q;
          out.push({ circuit: c.id, color: c.color, pts: q.wall ? [{ x: q.cx, y: q.cy, h: level }, { x: q.cx, y: q.cy, h: q.h }, { x: q.x, y: q.y, h: q.h }] : [{ x: q.cx, y: q.cy, h: level }, { x: q.x, y: q.y, h: q.h }] });
        }
      }
      // each switch runs to the nearest light of the room it faces (any light of the circuit when that room has none)
      const lights = devs.filter((x) => x.d.kind === 'light' || x.d.kind === 'sconce');
      for (const sw of devs.filter((x) => x.d.kind === 'switch')) {
        if (!lights.length) continue;
        const q = sw.q, room = roomAt(p, q.x + q.nx * 0.3, q.y + q.ny * 0.3);
        const inRoom = lights.filter((x) => room && roomAt(p, x.q.x + x.q.nx * 0.3, x.q.y + x.q.ny * 0.3) === room);
        const best = (inRoom.length ? inRoom : lights).reduce((a, b) => (Math.hypot(a.q.cx - q.cx, a.q.cy - q.cy) <= Math.hypot(b.q.cx - q.cx, b.q.cy - q.cy) ? a : b));
        const lv = level + 0.015;
        out.push({ circuit: c.id, color: c.color, leg: true, to: best.d.id, from: sw.d.id, pts: [{ x: q.x, y: q.y, h: q.h }, { x: q.cx, y: q.cy, h: q.h }, { x: q.cx, y: q.cy, h: lv }].concat(across({ x: q.cx, y: q.cy }, { x: best.q.cx, y: best.q.cy }, lv).slice(1)) });
      }
    });
    return out;
  }

  // Load and cable per circuit, and what is missing. Loads are design figures: 200 W an outlet unless set otherwise.
  function summary(p, o) {
    const volts = p.settings.volts, wires = routes(p, o), panel = p.elec.some((d) => d.kind === 'panel');
    const circuits = p.circuits.map((c) => {
      const devs = p.elec.filter((d) => d.circuit === c.id), w = devs.reduce((a, d) => a + watts(d), 0), amps = w / volts;
      const count = {};
      for (const d of devs) count[d.kind] = (count[d.kind] || 0) + 1;
      return { c, devices: devs.length, count, watts: w, amps, over: amps > c.amps * 0.8, length: wires.filter((x) => x.circuit === c.id).reduce((a, x) => a + plen(x.pts), 0) };
    });
    const warnings = [];
    if (p.elec.length && !panel) warnings.push('Add a breaker panel: cables are drawn from it.');
    for (const r of circuits) if (r.over) warnings.push(r.c.name + ' draws ' + r.amps.toFixed(1) + ' A, over 80% of its ' + r.c.amps + ' A breaker. Move some of it to another circuit or fit a larger breaker and cable.');
    const lone = circuits.filter((r) => r.count.switch && !r.count.light && !r.count.sconce);
    for (const r of lone) warnings.push(r.c.name + ' has a switch but no light for it to control.');
    return { volts, panel, circuits, watts: circuits.reduce((a, r) => a + r.watts, 0), length: circuits.reduce((a, r) => a + r.length, 0), warnings };
  }

  // A new device where the wall or the floor was clicked. side: which face of the wall.
  function newWallDevice(p, kind, wall, s, side, circuit) {
    const v = M.wallVec(wall), r = (x) => Math.round(x * 100) / 100;
    const d = { id: M.uid('e'), kind, wall: wall.id, pos: r(clamp(s, 0.08, Math.max(0.08, v.L - 0.08))), side: side < 0 ? -1 : 1, h: DEVICES[kind].h };
    if (kind !== 'panel') d.circuit = circuit && p.circuits.some((c) => c.id === circuit && c.use === DEVICES[kind].use) ? circuit : circuitFor(p, kind).id;
    return d;
  }
  function newCeilingDevice(p, kind, x, y, circuit) {
    const r = (v) => Math.round(v * 100) / 100;
    return { id: M.uid('e'), kind, x: r(x), y: r(y), circuit: circuit && p.circuits.some((c) => c.id === circuit && c.use === DEVICES[kind].use) ? circuit : circuitFor(p, kind).id };
  }

  FP.electrical = { DEVICES, USES, BREAKERS, COLORS, pinDevice, pinAll, normalize, point, routes, summary, watts, addCircuit, removeCircuit, circuitFor, newWallDevice, newCeilingDevice, roomAt, plen };
})();
