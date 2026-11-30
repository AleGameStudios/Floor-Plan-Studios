// Sprinklers in the 3D view: pop-up heads, valve-box lids and drip tubing, and the system running zone by zone.
// When a zone's valve opens its heads pop up and throw water along their real arcs and radii (rotors sweep a single
// jet back and forth), drip lines bead at the emitters, and the ground darkens where it has been watered.
// Run every zone in turn (as the controller would), one zone on its own, or all at once, in orbit or while walking.
window.FP = window.FP || {};

(function () {
  const A = () => FP.app;
  const S = () => FP.app.state;
  const IR = () => FP.irrigation;
  const GRAV = 9.81, RAD = Math.PI / 180;
  const RUN = 12, GAP = 1.6, RISE = 0.45, SWEEP = 55; // seconds per zone in a cycle, pause between zones, pop-up time, rotor sweep in °/s
  const ROTOR_ANGLE = 24 * RAD, SPRAY_ANGLE = 28 * RAD;

  let T = null, quality = 1, group = null, proj = null, dropTex = null;
  const mats = new Map();
  // mode: 'off' | 'cycle' (every zone in turn, looping) | 'zone' (one zone) | 'all'
  const sim = { mode: 'off', zone: null, idx: 0, t: 0, gap: 0 };
  const wet = new Map();  // zone id -> 0..1, how wet its ground is (it dries slowly)
  const live = new Map(); // zone id -> what the scene holds for it
  let hud = null, hudT = 0, follow = true, walking = false, now = 0;

  const mat = (c, o) => { const k = c + JSON.stringify(o || {}); if (!mats.has(k)) mats.set(k, new T.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.6 }, o || {}))); return mats.get(k); };
  function drop() {
    if (dropTex) return dropTex;
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.35, 'rgba(235,248,255,.85)');
    gr.addColorStop(1, 'rgba(235,248,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 32, 32);
    dropTex = new T.CanvasTexture(c);
    return dropTex;
  }
  // A flat polygon on the ground from plan points (plan y is 3D z).
  function flat(pts, material, y) {
    const sh = new T.Shape(pts.map((q) => new T.Vector2(q.x, -q.y)));
    const m = new T.Mesh(new T.ShapeGeometry(sh), material);
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    m.raycast = () => {};
    return m;
  }
  function sectorPts(h) {
    const n = Math.max(8, Math.ceil(h.arc / 6)), out = [];
    if (h.arc < 360) out.push({ x: h.x, y: h.y });
    for (let i = 0; i <= n; i++) {
      if (h.arc >= 360 && i === n) break;
      const a = (h.dir + (h.arc * i) / n) * RAD;
      out.push({ x: h.x + Math.cos(a) * h.r, y: h.y + Math.sin(a) * h.r });
    }
    return out;
  }
  // The sheet of water a head throws: the arc of its trajectories from the nozzle to the ground, soft at the edges.
  // u runs across the arc (degrees a0..a1), s along the throw. Built in the head's own frame.
  function veil(r, a0, a1, angle, reach) {
    const nu = Math.max(4, Math.ceil((a1 - a0) / 8)), ns = 14, top = (r / 4) * Math.tan(angle);
    const pos = [], col = [], idx = [];
    const full = a1 - a0 >= 359.5;
    for (let i = 0; i <= nu; i++) {
      const u = i / nu, a = (a0 + (a1 - a0) * u) * RAD, edge = full ? 1 : Math.min(1, u * 5, (1 - u) * 5);
      for (let j = 0; j <= ns; j++) {
        const s = (j / ns) * reach;
        pos.push(Math.cos(a) * r * s, 0.12 + top * 4 * s * (1 - s), Math.sin(a) * r * s);
        col.push(1, 1, 1, edge * Math.pow(Math.sin(Math.PI * Math.min(1, s / reach * 0.98 + 0.01)), 0.8));
      }
    }
    for (let i = 0; i < nu; i++) for (let j = 0; j < ns; j++) {
      const a = i * (ns + 1) + j, b = a + ns + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 4));
    g.setIndex(idx);
    return g;
  }
  function emitters(d) {
    const pts = d.closed ? d.pts.concat([d.pts[0]]) : d.pts, out = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], L = G().len(a, b);
      for (let s = i === 1 ? 0.15 : 0; s < L; s += 0.33) out.push({ x: a.x + ((b.x - a.x) * s) / L, y: a.y + ((b.y - a.y) * s) / L });
    }
    return out.slice(0, 600);
  }
  const G = () => FP.geom;

  /* ---------- the hardware, built with the rest of the scene ---------- */
  function build(p, three, o) {
    T = three; quality = o && o.quality != null ? o.quality : 1; proj = p;
    group = new T.Group();
    group.name = 'irrigation';
    live.clear();
    const body = mat('#2a2c2e'), riserM = mat('#6d7277', { roughness: 0.4 }), capM = mat('#1f2022'), lid = mat('#2f6a3c', { roughness: 0.8 }), tube = mat('#2b2420', { roughness: 0.9 });
    for (const z of p.zones) live.set(z.id, { z, heads: [], drips: [], parts: null, wetMat: null, rise: 0, alive: 0, veilMat: null, veils: [] });
    for (const h of p.sprinklers) {
      const rotor = h.kind === 'rotor', rb = rotor ? 0.065 : 0.045;
      const g = new T.Group();
      g.position.set(h.x, 0, h.y);
      const b = new T.Mesh(new T.CylinderGeometry(rb, rb, 0.03, 14), body);
      b.position.y = 0.0;
      const riser = new T.Mesh(new T.CylinderGeometry(rotor ? 0.03 : 0.02, rotor ? 0.03 : 0.02, 1, 10).translate(0, 0.5, 0), riserM);
      riser.scale.y = 0.001;
      const nozzle = new T.Mesh(new T.CylinderGeometry(rb * 0.8, rb * 0.8, 0.02, 12), capM);
      nozzle.position.y = 0.022;
      g.add(b, riser, nozzle);
      const L = live.get(h.zone);
      // the water itself: a fan over the whole arc for a spray, one narrow jet that sweeps for a rotor
      let sheet = null;
      if (L) {
        if (!L.veilMat) L.veilMat = new T.MeshBasicMaterial({ color: '#f2faff', vertexColors: true, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide });
        sheet = rotor ? new T.Mesh(veil(h.r, -2.2, 2.2, ROTOR_ANGLE, 1), L.veilMat) : new T.Mesh(veil(h.r, h.dir, h.dir + h.arc, SPRAY_ANGLE, 1), L.veilMat);
        sheet.visible = false;
        sheet.frustumCulled = false;
        g.add(sheet);
      }
      g.traverse((c) => { c.raycast = () => {}; });
      group.add(g);
      if (L) L.heads.push({ h, riser, nozzle, sheet, top: 0.02, turret: h.arc >= 360 ? Math.random() * 360 : h.dir + Math.random() * h.arc, way: 1 });
    }
    const groundY = (q) => { const c = IR().classifyPoint(p, q.x, q.y); return c === IR().BED ? 0.065 : 0.004; };
    for (const d of p.drips) {
      const pts = d.closed ? d.pts.concat([d.pts[0]]) : d.pts;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], L = G().len(a, b);
        if (L < 0.01) continue;
        const m = new T.Mesh(new T.BoxGeometry(L, 0.016, 0.016), tube);
        m.position.set((a.x + b.x) / 2, groundY({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }) + 0.008, (a.y + b.y) / 2);
        m.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
        m.raycast = () => {};
        group.add(m);
      }
      const L = live.get(d.zone);
      if (L) L.drips.push({ d, em: emitters(d), y: groundY(d.pts[0]) });
    }
    // valve boxes: a green lid over each valve
    for (const z of p.zones) {
      const m = new T.Mesh(new T.CylinderGeometry(0.17, 0.19, 0.04, 16), lid);
      m.position.set(z.valve.x, 0.02, z.valve.y);
      m.raycast = () => {};
      group.add(m);
    }
    // ground the zone has watered: darker, wetter (overlaps of neighbouring heads show darker still)
    for (const L of live.values()) {
      if (!L.heads.length && !L.drips.length) continue;
      L.wetMat = new T.MeshBasicMaterial({ color: '#13240b', transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      for (const hd of L.heads) group.add(flat(sectorPts(hd.h), L.wetMat, 0.004));
      for (const dd of L.drips) {
        const pts = dd.d.closed ? dd.d.pts.concat([dd.d.pts[0]]) : dd.d.pts;
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i], len = G().len(a, b);
          if (len < 0.01) continue;
          const nx = (-(b.y - a.y) / len) * 0.35, ny = ((b.x - a.x) / len) * 0.35;
          group.add(flat([{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }, { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny }], L.wetMat, dd.y));
        }
      }
      L.wetMat.opacity = 0.32 * (wet.get(L.z.id) || 0);
    }
    syncSim(p);
    return group;
  }

  /* ---------- water ---------- */
  function particles(L) {
    if (L.parts) return L.parts;
    const per = [110, 240, 400][quality] || 240;
    const src = [];
    for (let i = 0; i < L.heads.length; i++) for (let k = 0; k < (L.heads[i].h.kind === 'rotor' ? per * 0.8 : per); k++) src.push(i);
    const beads = [];
    for (const dd of L.drips) for (const q of dd.em) beads.push({ x: q.x, y: dd.y + 0.025, z: q.y });
    const n = src.length + beads.length;
    const pos = new Float32Array(n * 3), vel = new Float32Array(n * 3), wait = new Float32Array(n);
    for (let i = 0; i < n; i++) { pos[i * 3 + 1] = -5; wait[i] = Math.random() * 0.9; }
    const geo = new T.BufferGeometry();
    const attr = new T.BufferAttribute(pos, 3);
    attr.setUsage(T.DynamicDrawUsage);
    geo.setAttribute('position', attr);
    const pm = new T.PointsMaterial({ map: drop(), color: '#e4f4ff', size: 0.06, sizeAttenuation: true, transparent: true, opacity: 0.85, depthWrite: false });
    const pts = new T.Points(geo, pm);
    pts.frustumCulled = false;
    pts.raycast = () => {};
    group.add(pts);
    L.parts = { pts, pm, attr, pos, vel, wait, src, beads, n };
    return L.parts;
  }
  // Launch droplet i of head hd: ballistic, aimed so it lands somewhere inside the head's throw.
  function launch(P, i, hd) {
    const h = hd.h, rotor = h.kind === 'rotor';
    const az = (rotor ? hd.turret + (Math.random() - 0.5) * 5 : h.arc >= 360 ? Math.random() * 360 : h.dir + Math.random() * h.arc) * RAD;
    const f = rotor ? 1 - 0.8 * Math.random() * Math.random() : 0.1 + 0.9 * Math.sqrt(Math.random());
    const al = (rotor ? ROTOR_ANGLE : SPRAY_ANGLE) + (Math.random() - 0.5) * 5 * RAD;
    const v = Math.sqrt((h.r * f * GRAV) / Math.sin(2 * al)) * (0.97 + Math.random() * 0.03);
    const j = i * 3, top = hd.top + 0.01;
    P.pos[j] = h.x; P.pos[j + 1] = top; P.pos[j + 2] = h.y;
    P.vel[j] = Math.cos(az) * v * Math.cos(al); P.vel[j + 1] = v * Math.sin(al); P.vel[j + 2] = Math.sin(az) * v * Math.cos(al);
  }
  function stepWater(L, dt, flowing) {
    const P = particles(L);
    const heads = P.src.length;
    let alive = 0;
    for (let i = 0; i < heads; i++) {
      const j = i * 3;
      if (P.pos[j + 1] < -1) {
        if (!flowing) continue;
        P.wait[i] -= dt;
        if (P.wait[i] > 0) continue;
        launch(P, i, L.heads[P.src[i]]);
      }
      P.vel[j + 1] -= GRAV * dt;
      P.pos[j] += P.vel[j] * dt; P.pos[j + 1] += P.vel[j + 1] * dt; P.pos[j + 2] += P.vel[j + 2] * dt;
      if (P.pos[j + 1] <= 0.01) {
        if (flowing) { launch(P, i, L.heads[P.src[i]]); P.pos[j + 1] += Math.random() * 0.02; } else P.pos[j + 1] = -5;
      }
      if (P.pos[j + 1] > -1) alive++;
    }
    // drip emitters bead and glisten while the valve is open
    for (let k = 0; k < P.beads.length; k++) {
      const j = (heads + k) * 3, b = P.beads[k];
      if (flowing) { P.pos[j] = b.x; P.pos[j + 1] = b.y + 0.012 * Math.sin(now * 4 + k * 1.7); P.pos[j + 2] = b.z; alive++; } else P.pos[j + 1] = -5;
    }
    P.attr.needsUpdate = true;
    P.pm.size = walking ? 0.035 : 0.09;
    return alive;
  }
  function stepHeads(L, dt, on) {
    const target = on ? 1 : 0;
    if (L.rise !== target) L.rise = target > L.rise ? Math.min(1, L.rise + dt / RISE) : Math.max(0, L.rise - dt / RISE);
    for (const hd of L.heads) {
      const tall = hd.h.kind === 'rotor' ? 0.1 : 0.1;
      hd.top = 0.02 + tall * L.rise;
      hd.riser.scale.y = Math.max(0.001, hd.top);
      hd.nozzle.position.y = hd.top + 0.002;
      if (hd.sheet) { hd.sheet.visible = L.rise >= 1 && on; if (hd.h.kind === 'rotor') hd.sheet.rotation.y = -hd.turret * RAD; }
      if (on && hd.h.kind === 'rotor') {
        const h = hd.h;
        if (h.arc >= 360) hd.turret = (hd.turret + SWEEP * dt) % 360;
        else {
          hd.turret += hd.way * SWEEP * dt;
          if (hd.turret > h.dir + h.arc) { hd.turret = h.dir + h.arc; hd.way = -1; }
          if (hd.turret < h.dir) { hd.turret = h.dir; hd.way = 1; }
        }
      }
    }
  }

  /* ---------- running the zones ---------- */
  const order = () => (proj ? proj.zones.filter((z) => { const L = live.get(z.id); return L && (L.heads.length || L.drips.length); }) : []);
  function current() {
    if (sim.mode === 'zone') return proj && proj.zones.find((z) => z.id === sim.zone) || null;
    if (sim.mode === 'cycle') { const o = order(); return o.length ? o[sim.idx % o.length] : null; }
    return null;
  }
  function isOn(id) {
    if (sim.mode === 'all') return true;
    if (sim.mode === 'zone') return id === sim.zone;
    if (sim.mode === 'cycle') { const z = current(); return sim.gap <= 0 && !!z && z.id === id; }
    return false;
  }
  function syncSim(p) {
    for (const id of [...wet.keys()]) if (!p.zones.some((z) => z.id === id)) wet.delete(id);
    if (sim.mode === 'zone' && !p.zones.some((z) => z.id === sim.zone)) sim.mode = 'off';
    if (sim.mode !== 'off' && !order().length) sim.mode = 'off';
  }
  // mode: 'off' | 'cycle' | 'zone' (with zoneId) | 'all'
  function run(mode, zoneId) {
    sim.mode = ['cycle', 'zone', 'all'].includes(mode) ? mode : 'off';
    sim.zone = zoneId || null;
    sim.t = 0; sim.gap = 0;
    if (mode === 'cycle') {
      const o = order(), i = zoneId ? o.findIndex((z) => z.id === zoneId) : 0;
      sim.idx = Math.max(0, i);
    }
    if (sim.mode !== 'off' && !order().length) { sim.mode = 'off'; A().toast('There is nothing to run yet: add sprinklers or drip lines with the Irrigation tool (I).'); }
    frame();
    showHud();
    if (FP.panels) FP.panels.updateTool();
  }
  const stop = () => run('off');
  function next() {
    if (sim.mode === 'zone' || sim.mode === 'all') { run('cycle'); return; }
    if (sim.mode !== 'cycle') return;
    sim.idx++; sim.t = 0; sim.gap = GAP;
    frame();
  }
  // Glide the orbit camera to the zone that is running.
  let framed = null;
  function frame() {
    if (walking || !follow || !FP.view3d.focus) return;
    const z = sim.mode === 'cycle' ? current() : sim.mode === 'zone' ? current() : null;
    const key = z ? z.id : sim.mode === 'all' ? 'all' : null;
    if (!key || key === framed) return;
    framed = key;
    const b = z ? zoneBox(z) : null;
    if (b) FP.view3d.focus(b.x, b.y, Math.max(9, Math.min(140, b.size * 1.9)));
  }
  function zoneBox(z) {
    const L = live.get(z.id);
    if (!L) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y, r) => { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); };
    for (const hd of L.heads) add(hd.h.x, hd.h.y, hd.h.r);
    for (const dd of L.drips) for (const q of dd.d.pts) add(q.x, q.y, 0.5);
    if (x0 === Infinity) return null;
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) };
  }

  // Called every frame by the 3D view. Returns true while something moves, so the view keeps drawing.
  function tick(dt, isWalking) {
    now += dt;
    if (walking !== isWalking) { walking = isWalking; if (!walking) { framed = null; frame(); } }
    if (!group || !proj) return false;
    if (sim.mode === 'cycle') {
      if (sim.gap > 0) {
        sim.gap -= dt;
        if (sim.gap <= 0) { sim.gap = 0; sim.t = 0; frame(); }
      } else {
        sim.t += dt;
        if (sim.t >= RUN) { sim.idx = (sim.idx + 1) % Math.max(1, order().length); sim.gap = GAP; frame(); }
      }
    }
    let anim = sim.mode !== 'off';
    for (const L of live.values()) {
      const on = isOn(L.z.id);
      stepHeads(L, dt, on);
      const flowing = on && L.rise >= 1;
      if (flowing || (L.parts && L.alive > 0)) L.alive = stepWater(L, dt, flowing);
      if (L.rise > 0 && L.rise < 1) anim = true;
      if (L.alive > 0) anim = true;
      if (L.veilMat && flowing) L.veilMat.opacity = (walking ? 0.2 : 0.34) * (0.85 + 0.15 * Math.sin(now * 9 + L.heads.length));
      const w0 = wet.get(L.z.id) || 0;
      const w = flowing ? Math.min(1, w0 + dt / 5) : Math.max(0, w0 - dt / 300);
      if (w !== w0) { wet.set(L.z.id, w); if (L.wetMat) L.wetMat.opacity = 0.32 * w; }
    }
    hudT -= dt;
    if (hudT <= 0) { hudT = 0.25; showHud(); }
    return anim;
  }

  /* ---------- what is running: a readout on the 3D view ---------- */
  function showHud() {
    const stage = document.getElementById('stage');
    if (!stage) return;
    if (!hud) { hud = document.createElement('div'); hud.className = 'irr-hud'; hud.hidden = true; stage.append(hud); }
    const on = sim.mode !== 'off' && FP.view3d.isActive();
    hud.hidden = !on;
    if (!on) return;
    hud.textContent = '';
    const line = (dot, bold, rest) => {
      const d = document.createElement('div');
      if (dot) { const s = document.createElement('span'); s.className = 'zone-dot'; s.style.background = dot.color; s.textContent = String(proj.zones.indexOf(dot) + 1); d.append(s); }
      const b = document.createElement('b'); b.textContent = bold; d.append(b);
      if (rest) d.append(document.createTextNode('  ' + rest));
      hud.append(d);
    };
    const cap = IR().capacity(proj);
    const info = (z) => { const i = IR().zoneInfo(proj, z); return [i.sprays ? i.sprays + ' spray' + (i.sprays === 1 ? '' : 's') : '', i.rotors ? i.rotors + ' rotor' + (i.rotors === 1 ? '' : 's') : '', i.drips.length ? i.dripLen.toFixed(0) + ' m drip' : '', i.flow.toFixed(1) + (cap ? ' of ' + cap.toFixed(0) : '') + ' L/min'].filter(Boolean).join(' · '); };
    if (sim.mode === 'all') {
      const total = proj.zones.reduce((a, z) => a + IR().zoneInfo(proj, z).flow, 0);
      line(null, 'All zones at once', total.toFixed(0) + ' L/min' + (cap && total > cap ? ' · more than the well gives, so this is a preview only' : ''));
    } else {
      const z = current();
      if (!z) return;
      const o = order(), nz = sim.mode === 'cycle' && o.length > 1 ? o[(sim.idx + 1) % o.length] : null;
      if (sim.mode === 'cycle' && sim.gap > 0) line(z, 'Next: ' + z.name, 'valve opening…');
      else line(z, z.name, info(z));
      const left = sim.mode === 'cycle' && sim.gap <= 0 ? Math.max(0, Math.ceil(RUN - sim.t)) + ' s · ' : '';
      const sub = document.createElement('div');
      sub.className = 's';
      sub.textContent = sim.mode === 'cycle'
        ? 'Zone ' + (sim.idx % o.length + 1) + ' of ' + o.length + ' · runs ' + z.minutes + ' min in the garden · ' + left + (nz ? 'then ' + nz.name : 'repeats') + (walking ? ' · N next · R stop' : '')
        : 'Runs ' + z.minutes + ' min in the garden' + (walking ? ' · R runs every zone' : '');
      hud.append(sub);
    }
  }

  /* ---------- controls ---------- */
  // The Sprinklers control in the 3D bar (orbit and walk).
  function control() {
    const p = A().shownProject();
    if (!p.zones.length) return null;
    const el = FP.panels.kit.el;
    const opts = [['off', 'Sprinklers off'], ['cycle', 'Run every zone in turn']]
      .concat(p.zones.map((z, i) => ['zone:' + z.id, 'Run zone ' + (i + 1) + ' · ' + z.name]))
      .concat([['all', 'All zones at once']]);
    const val = sim.mode === 'zone' ? 'zone:' + sim.zone : sim.mode;
    const sel = el('select', { 'aria-label': 'Sprinklers', title: 'Watch the irrigation run in 3D', onchange: (e) => { const v = e.target.value; if (v.startsWith('zone:')) run('zone', v.slice(5)); else run(v); e.target.blur(); } },
      opts.map(([v, l]) => el('option', { value: v, selected: v === val }, l)));
    const out = [el('span', { class: 'i', html: FP.icons.drop, style: 'color:var(--accent)' }), sel];
    if (!FP.view3d.isWalking() && sim.mode !== 'off') {
      out.push(el('label', { title: 'Move the camera to each zone as it runs' }, el('input', { type: 'checkbox', checked: follow, onchange: (e) => { follow = e.target.checked; framed = null; frame(); e.target.blur(); } }), 'Follow'));
    }
    return out;
  }
  // Keys while walking: R runs every zone in turn (or stops), N skips to the next zone.
  function key(code) {
    if (!proj || !proj.zones.length) return false;
    if (code === 'KeyR') { run(sim.mode === 'off' ? 'cycle' : 'off'); return true; }
    if (code === 'KeyN' && sim.mode !== 'off') { next(); showHud(); return true; }
    return false;
  }
  // A spot to stand and watch a zone from: just outside its spray, on open ground, facing it.
  function viewpoint(p, z) {
    const b = zoneBox(z) || { x: p.lot.w / 2, y: p.lot.h / 2, size: 6 };
    const ok = (q) => { if (q.x < 0.5 || q.y < 0.5 || q.x > p.lot.w - 0.5 || q.y > p.lot.h - 0.5) return false; const c = IR().classifyPoint(p, q.x, q.y); return c !== IR().BUILDING && c !== IR().WATER && c !== IR().HEDGE; };
    const toMid = Math.atan2(p.lot.h / 2 - b.y, p.lot.w / 2 - b.x);
    for (const d of [b.size * 0.35 + 1, b.size * 0.25, 2]) {
      for (let k = 0; k < 16; k++) {
        const a = toMid + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
        const q = { x: b.x + Math.cos(a) * d, y: b.y + Math.sin(a) * d };
        if (ok(q)) return { x: q.x, y: q.y, yaw: (Math.atan2(-(b.x - q.x), -(b.y - q.y)) * 180) / Math.PI };
      }
    }
    return null;
  }
  // From the plan: open the 3D view and run a zone (or every zone), optionally walking in the garden.
  function watch(o) {
    o = o || {};
    if (S().preview) { A().toast('Apply or discard the suggestion first.'); return; }
    A().setMode('3d');
    if (S().mode !== '3d') return;
    const p = A().shownProject();
    const z = o.zone ? p.zones.find((q) => q.id === o.zone) : order()[0];
    if (o.walk && z) {
      const v = viewpoint(p, z);
      if (v) FP.view3d.walkTo(v.x, v.y, v.yaw, -10); else FP.view3d.startWalk();
    }
    run(o.zone ? 'zone' : 'cycle', o.zone);
  }

  FP.irrigation3d = { build, tick, run, stop, next, control, key, watch, status: () => ({ mode: sim.mode, zone: (current() || {}).id || null }) };
})();
