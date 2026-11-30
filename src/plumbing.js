// Water: the house's supply and drains. You place the water inlet, the heater and the sewer connection (and garden
// taps); the fixtures are the toilets, basins, showers, baths, sinks and washing machines already in the design.
// Pipes are not stored. They are routed from the design whenever it is shown:
//   cold   from the inlet to every fixture, the heater and each tap
//   hot    from the heater to every fixture that takes hot water
//   drain  from every fixture to the sewer connection, falling 1.5 cm per metre, 110 mm wherever a toilet drains
// Each network is the shortest tree that joins its points, with runs square to the house under the floor.
//
//   part: { id, kind: 'main' | 'heater' | 'sewer' | 'tap', x, y }
window.FP = window.FP || {};

(function () {
  const M = FP.model;
  const PARTS = {
    main: { label: 'Water inlet', hint: 'Where the supply enters the plot: the meter or the well pump.' },
    heater: { label: 'Water heater', hint: 'Feeds the hot taps. Place it in a laundry, kitchen or bathroom.' },
    sewer: { label: 'Sewer connection', hint: 'Where the drains leave: the street sewer or the septic tank.' },
    tap: { label: 'Garden tap', hint: 'A cold tap outside.' }
  };
  // h: height of the supply connection above the floor; drain: pipe size in mm; back: connections at the back edge
  const FIXTURES = {
    toilet: { label: 'Toilet', h: 0.2, hot: false, drain: 110 },
    basin: { label: 'Basin', h: 0.55, hot: true, drain: 40 },
    'vanity-double': { label: 'Double vanity', h: 0.55, hot: true, drain: 40 },
    shower: { label: 'Shower', h: 1.1, hot: true, drain: 50 },
    bathtub: { label: 'Bathtub', h: 0.6, hot: true, drain: 50 },
    'sink-kitchen': { label: 'Kitchen sink', h: 0.55, hot: true, drain: 50 },
    washer: { label: 'Washing machine', h: 0.8, hot: false, drain: 50 }
  };
  const FLOOR = 0.04, SLOPE = 0.015, COLD = -0.14, HOT = -0.09, DRAIN = -0.28;
  const fin = (v) => typeof v === 'number' && isFinite(v);

  function normalize(p) {
    p.plumb = (p.plumb || []).filter((q) => q && typeof q.id === 'string' && PARTS[q.kind] && fin(q.x) && fin(q.y));
    // one inlet, one heater, one sewer connection: the first of each stays
    const seen = new Set();
    p.plumb = p.plumb.filter((q) => { if (q.kind === 'tap') return true; if (seen.has(q.kind)) return false; seen.add(q.kind); return true; });
  }
  // The fixtures of the design, from its furniture: supply point at the middle of the back edge, drain under the middle.
  function fixtures(p) {
    const out = [];
    for (const it of p.items) {
      const def = FIXTURES[it.kind];
      if (!def) continue;
      const a = ((it.rot || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), by = -it.h / 2 + 0.06;
      out.push({ id: it.id, kind: it.kind, def, x: it.x - by * s, y: it.y + by * c, dx: it.x, dy: it.y, h: FLOOR + def.h });
    }
    return out;
  }
  const md = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  // The shortest tree from the root to every node, runs measured square to the house (Prim). Sets parent and dist.
  function tree(root, nodes) {
    const done = [root], left = nodes.slice();
    root.parent = null; root.dist = 0;
    while (left.length) {
      let bi = 0, bp = null, bd = Infinity;
      left.forEach((n, i) => { for (const q of done) { const d = md(n, q); if (d < bd) { bd = d; bi = i; bp = q; } } });
      const n = left.splice(bi, 1)[0];
      n.parent = bp; n.dist = bp.dist + bd;
      done.push(n);
    }
    return done;
  }
  // From a node to its parent: along x first, then y.
  function leg(n) {
    const q = n.parent, pts = [{ x: n.x, y: n.y }];
    if (Math.abs(n.x - q.x) > 0.01 && Math.abs(n.y - q.y) > 0.01) pts.push({ x: q.x, y: n.y });
    pts.push({ x: q.x, y: q.y });
    return pts;
  }

  // Every pipe: [{ sys: 'cold' | 'hot' | 'drain', mm, pts: [{ x, y, h }] }], and what could not be connected.
  function network(p) {
    const part = (k) => p.plumb.find((q) => q.kind === k) || null;
    const fx = fixtures(p), main = part('main'), heater = part('heater'), sewer = part('sewer'), taps = p.plumb.filter((q) => q.kind === 'tap');
    const pipes = [], notes = [];
    const supply = (sys, root, nodes, level, off, mm) => {
      // hot runs beside cold, a little apart, so both can be seen
      const N = (q, extra) => Object.assign({ x: q.x + off, y: q.y + off }, extra);
      const t = tree(N(root, { top: root.top }), nodes.map((n) => N(n, { top: n.top })));
      for (const n of t) {
        if (n.parent) pipes.push({ sys, mm, pts: leg(n).map((q) => ({ x: q.x, y: q.y, h: level })) });
        if (n.top != null) pipes.push({ sys, mm, pts: [{ x: n.x, y: n.y, h: level }, { x: n.x, y: n.y, h: n.top }] }); // riser
      }
    };
    if (fx.length || taps.length || heater) {
      if (main) {
        const nodes = fx.map((f) => ({ x: f.x, y: f.y, top: f.h })).concat(taps.map((t) => ({ x: t.x, y: t.y, top: FLOOR + 0.6 })));
        if (heater) nodes.push({ x: heater.x - 0.12, y: heater.y, top: FLOOR + 1.25 });
        supply('cold', { x: main.x, y: main.y, top: 0.25 }, nodes, COLD, 0, 20);
      } else notes.push('Add a water inlet to supply the fixtures.');
    }
    const hot = fx.filter((f) => f.def.hot);
    if (hot.length) {
      if (heater) supply('hot', { x: heater.x + 0.12, y: heater.y, top: FLOOR + 1.25 }, hot.map((f) => ({ x: f.x + 0.02, y: f.y + 0.02, top: f.h })), HOT, 0.07, 20);
      else notes.push('Add a water heater: ' + hot.length + (hot.length === 1 ? ' fixture takes' : ' fixtures take') + ' hot water.');
    }
    if (fx.length) {
      if (sewer) {
        const t = tree({ x: sewer.x, y: sewer.y }, fx.map((f) => ({ x: f.dx, y: f.dy, f })));
        // a run is 110 mm when a toilet drains through it
        const big = new Set();
        for (const n of t) if (n.f && n.f.def.drain >= 110) for (let q = n; q; q = q.parent) big.add(q);
        const far = Math.max(...t.map((n) => n.dist));
        const level = (d) => DRAIN - SLOPE * (far - d); // deepest at the sewer connection
        for (const n of t) {
          if (!n.parent) continue;
          const pts = leg(n);
          let d = n.dist;
          const out = pts.map((q, i) => { if (i) d -= md(pts[i - 1], q); return { x: q.x, y: q.y, h: level(d) }; });
          pipes.push({ sys: 'drain', mm: big.has(n) ? 110 : 50, pts: out });
          pipes.push({ sys: 'drain', mm: n.f.def.drain >= 110 ? 110 : 50, pts: [{ x: n.x, y: n.y, h: FLOOR + 0.02 }, { x: n.x, y: n.y, h: level(n.dist) }] }); // waste from the fixture
        }
      } else notes.push('Add a sewer connection for the drains to run to.');
    }
    return { pipes, notes, fixtures: fx };
  }
  const plen = (pts) => { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y, pts[i].h - pts[i - 1].h); return L; };
  // Metres of pipe per kind, the fixtures, and what is missing.
  function summary(p) {
    const n = network(p), len = { cold: 0, hot: 0, drain50: 0, drain110: 0 }, count = {};
    for (const q of n.pipes) len[q.sys === 'drain' ? (q.mm >= 110 ? 'drain110' : 'drain50') : q.sys] += plen(q.pts);
    for (const f of n.fixtures) count[f.kind] = (count[f.kind] || 0) + 1;
    return { length: len, fixtures: n.fixtures.length, count, notes: n.notes, parts: { main: p.plumb.some((q) => q.kind === 'main'), heater: p.plumb.some((q) => q.kind === 'heater'), sewer: p.plumb.some((q) => q.kind === 'sewer') } };
  }
  // A new part where the ground was clicked. The inlet, heater and sewer connection are one of each: placing
  // another moves the one there is.
  function place(p, kind, x, y) {
    const r = (v) => Math.round(v * 100) / 100;
    const old = kind === 'tap' ? null : p.plumb.find((q) => q.kind === kind);
    if (old) { old.x = r(x); old.y = r(y); return old; }
    const q = { id: M.uid('u'), kind, x: r(x), y: r(y) };
    p.plumb.push(q);
    return q;
  }

  FP.plumbing = { PARTS, FIXTURES, normalize, fixtures, network, summary, place, plen };
})();
