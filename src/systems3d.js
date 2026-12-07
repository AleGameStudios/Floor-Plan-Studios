// Structure, Electrical and Water in the 3D view. Each is a tool of its own (the Build group of the rail):
//   Structure   the walls and roof give way to their frame (framing.js); click a wall to add a piece by hand. With
//               the build guide on, the frame goes up a step at a time (a slider under the view): the pieces of the
//               step show in blue, with the screws that hold them
//   Electrical  the walls turn to glass and the wall frame shows faded; click walls and floors to place devices (those
//               on a wall are screwed to a stud), cables are drawn per circuit
//   Water       the walls turn to glass and the pipes show through floors and ground; click to place the inlet,
//               heater and sewer connection
// Outlets, switches, lights, the panel and the plumbing parts are part of the house and show with every tool; the
// frame, the cables and the pipes show only with their own tool.
window.FP = window.FP || {};

(function () {
  const A = () => FP.app, S = () => FP.app.state, M = FP.model;
  const TOOLS = ['structure', 'electric', 'water'];
  const KINDS = new Set(['member', 'elec', 'plumb']);
  const ACCENT = '#e8743b';
  let T = null, ctx = null, sysGroup = null; // sysGroup: what build() last added to the scene
  let frameGroup = null, lastP = null; // the frame within it (redrawn alone when the build guide steps), and the project it shows
  const mats = new Map();

  // What the three tools are set to (kept with the other tool options).
  function opts() {
    const o = S().opts;
    if (!o.sys) o.sys = { frame: { mode: 'select', walls: false }, elec: { part: 'select', circuit: null }, water: { part: 'select' } };
    // build guide: on or off, the step shown, the frame still to come drawn faintly, the camera following the steps,
    // the screws of earlier steps left in view
    if (o.sys.frame.step == null) Object.assign(o.sys.frame, { guide: false, step: 0, rest: true, follow: true, all: false });
    return o.sys;
  }
  const active = () => (S().mode === '3d' && TOOLS.includes(S().tool) && !S().preview ? S().tool : null);
  const mat = (key, make) => { if (!mats.has(key)) mats.set(key, make()); return mats.get(key); };
  const std = (c, o) => mat(c + JSON.stringify(o || {}), () => new T.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.6 }, o || {})));
  const V3 = (q) => new T.Vector3(q.x, q.h, q.y);
  function tag(obj, k, id) { obj.traverse((c) => { c.userData.k = k; c.userData.id = id; }); return obj; }
  function shadows(obj) { obj.traverse((c) => { if (c.isMesh && !c.userData.shade) { c.castShadow = true; c.receiveShadow = true; } }); return obj; }

  /* ---------- geometry in bulk: boxes and tubes with a colour each, one mesh for the lot ---------- */
  function Batch() { this.pos = []; this.col = []; }
  Batch.prototype.quad = function (a, b, c, d, rgb) {
    for (const v of [a, b, c, a, c, d]) { this.pos.push(v.x, v.y, v.z); this.col.push(rgb[0], rgb[1], rgb[2]); }
  };
  // A bar from a to b: n across it, sized dn along n and du along the third axis, shifted (on, ou) from its centre line.
  Batch.prototype.bar = function (a, b, n, dn, du, rgb, on, ou) {
    const l = new T.Vector3().subVectors(b, a);
    if (l.lengthSq() < 1e-8) return;
    l.normalize();
    let u = new T.Vector3().crossVectors(l, n);
    if (u.lengthSq() < 1e-8) { n = Math.abs(l.y) > 0.9 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0); u = new T.Vector3().crossVectors(l, n); }
    u.normalize();
    n = new T.Vector3().crossVectors(u, l).normalize();
    const c = (p, i, j) => p.clone().addScaledVector(n, (on || 0) + (i * dn) / 2).addScaledVector(u, (ou || 0) + (j * du) / 2);
    const A0 = c(a, -1, -1), A1 = c(a, 1, -1), A2 = c(a, 1, 1), A3 = c(a, -1, 1), B0 = c(b, -1, -1), B1 = c(b, 1, -1), B2 = c(b, 1, 1), B3 = c(b, -1, 1);
    this.quad(A0, A1, A2, A3, rgb); this.quad(B0, B1, B2, B3, rgb);
    this.quad(A0, A1, B1, B0, rgb); this.quad(A1, A2, B2, B1, rgb); this.quad(A2, A3, B3, B2, rgb); this.quad(A3, A0, B0, B3, rgb);
  };
  // A light-gauge steel C section: a web across the deeper side and a flange at each end of it.
  Batch.prototype.channel = function (a, b, n, dn, du, rgb) {
    const e = 0.006;
    if (dn >= du) {
      this.bar(a, b, n, dn, e, rgb, 0, -(du / 2 - e / 2));
      this.bar(a, b, n, e, du, rgb, dn / 2 - e / 2, 0); this.bar(a, b, n, e, du, rgb, -(dn / 2 - e / 2), 0);
    } else {
      this.bar(a, b, n, e, du, rgb, -(dn / 2 - e / 2), 0);
      this.bar(a, b, n, dn, e, rgb, 0, du / 2 - e / 2); this.bar(a, b, n, dn, e, rgb, 0, -(du / 2 - e / 2));
    }
  };
  // A round pipe or cable along a run of points, each stretch a little long so the bends close up.
  Batch.prototype.tube = function (pts, r, rgb, sides) {
    sides = sides || 8;
    for (let i = 0; i + 1 < pts.length; i++) {
      const d = new T.Vector3().subVectors(pts[i + 1], pts[i]), L = d.length();
      if (L < 1e-5) continue;
      d.divideScalar(L);
      const a = pts[i].clone().addScaledVector(d, i ? -r * 0.7 : 0), b = pts[i + 1].clone().addScaledVector(d, i + 2 < pts.length ? r * 0.7 : 0);
      const u = new T.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0)).normalize(), v = new T.Vector3().crossVectors(d, u);
      const ring = (p, k) => { const t = (k / sides) * Math.PI * 2; return p.clone().addScaledVector(u, Math.cos(t) * r).addScaledVector(v, Math.sin(t) * r); };
      for (let k = 0; k < sides; k++) this.quad(ring(a, k), ring(a, k + 1), ring(b, k + 1), ring(b, k), rgb);
    }
  };
  Batch.prototype.mesh = function (material) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return new T.Mesh(g, material);
  };
  function rgb(hex, k) { const c = new T.Color(hex); if (k) c.multiplyScalar(k); return [c.r, c.g, c.b]; }
  const box = (w, h, d, material) => new T.Mesh(new T.BoxGeometry(w, h, d), material);
  // An unseen box to click on: small parts are hard to hit from across the plot.
  function pick(w, h, d) {
    const m = box(w, h, d, mat('pick', () => new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })));
    m.userData.shade = true; // left out of selection boxes
    return m;
  }

  /* ---------- glass walls ---------- */
  const GLASS = () => mat('glass', () => new T.MeshStandardMaterial({ color: '#b6c2cc', transparent: true, opacity: 0.16, depthWrite: false, roughness: 1, side: T.DoubleSide }));
  function glass(obj, material) {
    obj.traverse((c) => {
      if (!c.isMesh) return;
      if (c.userData.shade) { c.visible = false; return; }
      c.material = material; c.castShadow = false; c.receiveShadow = false; c.renderOrder = 2;
    });
  }

  /* ---------- structure ---------- */
  const WOOD = { stud: '#dcb47e', king: '#d3a970', jack: '#d3a970', cripple: '#dcb47e', plate: '#c59b62', noggin: '#d6ac74', header: '#b98850', sill: '#c59b62', rafter: '#d0a56c', ridge: '#b98850', joist: '#c79d64' };
  const STEEL = { stud: '#b4bec7', king: '#a7b2bc', jack: '#a7b2bc', cripple: '#b4bec7', plate: '#98a4af', noggin: '#b0bac3', header: '#8f9ba6', sill: '#98a4af', rafter: '#aab5be', ridge: '#8f9ba6', joist: '#a2adb7' };
  const frameMat = (p) => {
    const steel = p.settings.frame.material === 'steel';
    return mat('frame-' + p.settings.frame.material, () => new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: steel ? 0.38 : 0.82, metalness: steel ? 0.65 : 0 }));
  };
  // A piece added by hand: its own mesh (orange), with an unseen fatter one around it to click on.
  function handPiece(p, m, color) {
    const a = V3(m.a), b = V3(m.b), n = new T.Vector3(m.n.x, 0, m.n.y), one = new Batch(), hit = new Batch();
    if (p.settings.frame.material === 'steel') one.channel(a, b, n, m.dn, m.du, rgb(color || ACCENT)); else one.bar(a, b, n, m.dn, m.du, rgb(color || ACCENT));
    hit.bar(a, b, n, Math.max(m.dn, 0.14), Math.max(m.du, 0.14), [1, 1, 1]);
    const hm = hit.mesh(mat('pick', () => new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })));
    hm.userData.shade = true;
    const grp = new T.Group();
    grp.add(one.mesh(frameMat(p)), hm);
    return tag(shadows(grp), 'member', m.id);
  }
  // With the build guide on, only the pieces up to its step are solid: those of the step itself in blue, with their
  // screws (drawn again faintly through the wood, since most of a screw is inside it), the rest of the frame a ghost.
  const NEW = '#4a9dff';
  function guideData(p) {
    const gd = FP.framing.guide(p, { floor: ctx ? ctx.FLOOR : 0.04 }), o = opts().frame;
    o.step = Math.max(0, Math.min(gd.steps.length - 1, o.step | 0));
    return gd;
  }
  function frame(g, p) {
    const steel = p.settings.frame.material === 'steel', pal = steel ? STEEL : WOOD, all = new Batch(), rest = new Batch(), o = opts().frame;
    const gd = o.guide ? guideData(p) : null, cur = gd ? o.step : Infinity, fg = new T.Group();
    fg.name = 'frame';
    let i = 0;
    for (const m of gd ? gd.pieces : FP.framing.build(p, { floor: ctx.FLOOR })) {
      const a = V3(m.a), b = V3(m.b), n = new T.Vector3(m.n.x, 0, m.n.y), later = gd && m.step > cur, now = gd && m.step === cur;
      if (m.type === 'custom' && !later) { fg.add(handPiece(p, m, now ? NEW : null)); continue; }
      // no two boards quite the same
      const tone = 0.93 + 0.14 * (((++i * 2654435761) >>> 0) / 4294967296);
      if (later && !o.rest) continue;
      const col = now ? rgb(NEW, tone) : rgb(pal[m.type] || pal.stud, tone), batch = later ? rest : all;
      if (steel) batch.channel(a, b, n, m.dn, m.du, col); else batch.bar(a, b, n, m.dn, m.du, col);
    }
    const mesh = all.mesh(frameMat(p));
    mesh.raycast = () => {}; // clicks go to the wall behind, which says where a new piece belongs
    fg.add(shadows(mesh));
    if (rest.pos.length) {
      const ghost = rest.mesh(mat('frame-rest', () => new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.9, transparent: true, opacity: 0.1, depthWrite: false })));
      ghost.raycast = () => {};
      ghost.renderOrder = 3;
      fg.add(ghost);
    }
    if (gd && gd.steps[cur]) fixings(fg, gd, cur, o.all);
    g.add(fg);
    frameGroup = fg;
  }
  // The screws of a step (and, dimmer, of the steps before it when asked): a shank from head to tip and a square head,
  // drawn fatter than life so they can be found from across a room. On a bottom plate, the stud marks and the pin at
  // the end they are measured from.
  function fixings(fg, gd, cur, earlier) {
    const st = gd.steps[cur], now = new Batch(), old = new Batch(), marks = new Batch();
    const one = (b, s, k) => {
      const a = V3(s.a), c = V3(s.b), dir = c.clone().sub(a).normalize(), col = rgb(gd.spec[s.key].color, k);
      const n = Math.abs(dir.y) > 0.9 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0), big = s.key === 'anchor' ? 1.5 : 1;
      b.bar(a, c, n, 0.008 * big, 0.008 * big, col);
      b.bar(a.clone().addScaledVector(dir, -0.007), a.clone().addScaledVector(dir, 0.003), n, 0.024 * big, 0.024 * big, col);
    };
    for (const s of st.screws) one(now, s, 1);
    if (earlier) for (let k = 0; k < cur; k++) for (const s of gd.steps[k].screws) one(old, s, 0.75);
    const up = new T.Vector3(0, 1, 0);
    for (const m of st.marks) marks.bar(V3(m.a), V3(m.b), up, 0.004, 0.01, rgb('#1f2937'));
    if (st.pin) {
      const q = V3(st.pin), tip = q.clone().setY(q.y + 0.5), side = new T.Vector3(1, 0, 0);
      marks.bar(q, tip, side, 0.014, 0.014, rgb('#16a34a'));
      marks.bar(tip, tip.clone().setY(tip.y + 0.07), side, 0.07, 0.07, rgb('#16a34a'));
    }
    const solid = () => mat('screw', () => new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.4, metalness: 0.2 }));
    for (const b of [now, old, marks]) {
      if (!b.pos.length) continue;
      const m = b.mesh(solid());
      m.raycast = () => {};
      fg.add(m);
      if (b !== now) continue;
      const x = new T.Mesh(m.geometry, mat('screw-through', () => new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthTest: false, depthWrite: false })));
      x.raycast = () => {};
      x.renderOrder = 10;
      fg.add(x);
    }
  }
  // The wall frame faded out, for working on the electrics: the uprights a device can be screwed to show firmer than
  // the plates, noggins and headers. Clicks pass straight through to the wall.
  function ghostFrame(g, p) {
    const steel = p.settings.frame.material === 'steel', pal = steel ? STEEL : WOOD, up = new Batch(), flat = new Batch();
    for (const m of FP.framing.build(p, { floor: ctx.FLOOR, noRoof: true })) {
      if (!m.wall) continue;
      const a = V3(m.a), b = V3(m.b), n = new T.Vector3(m.n.x, 0, m.n.y), upright = Math.abs(m.a.h - m.b.h) > 1e-4;
      const col = rgb(m.type === 'custom' ? ACCENT : pal[m.type] || pal.stud), batch = upright ? up : flat;
      if (steel) batch.channel(a, b, n, m.dn, m.du, col); else batch.bar(a, b, n, m.dn, m.du, col);
    }
    for (const [batch, opacity] of [[flat, 0.22], [up, 0.5]]) {
      if (!batch.pos.length) continue;
      const mesh = batch.mesh(mat('ghost-' + opacity + p.settings.frame.material, () => new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.8, transparent: true, opacity, depthWrite: false })));
      mesh.raycast = () => {};
      mesh.renderOrder = 3;
      g.add(mesh);
    }
  }
  // One hand-added piece drawn afresh, straight into the scene. The 3D view does not rebuild while the pointer is
  // down, so a piece being drawn or moved is redrawn this way on every move to stay under the cursor.
  function redrawPiece(p, id) {
    if (!frameGroup) return;
    const old = frameGroup.children.find((c) => c.userData.k === 'member' && c.userData.id === id);
    if (old) { frameGroup.remove(old); old.traverse((c) => { if (c.geometry) c.geometry.dispose(); }); }
    const m = FP.framing.build(p, { floor: ctx.FLOOR }).find((q) => q.type === 'custom' && q.id === id);
    if (m) frameGroup.add(handPiece(p, m));
    FP.panels.update(true); // its numbers in the inspector follow along
  }

  /* ---------- electrical ---------- */
  // A part on a wall face: built facing +z, then turned to face out of the wall.
  function onWall(q, parts) {
    const g = new T.Group();
    for (const m of parts) g.add(m);
    g.position.set(q.x, q.h, q.y);
    g.rotation.y = Math.atan2(q.nx, q.ny);
    return g;
  }
  const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };
  function device(p, d, ring) {
    const E = FP.electrical, q = E.point(p, d, { floor: ctx.FLOOR, top: ctx.H });
    if (!q) return null;
    const white = std('#f4f2ec', { roughness: 0.35 }), dark = std('#2b2f33', { roughness: 0.5 }), grey = std('#b9bec4', { roughness: 0.5, metalness: 0.3 });
    const glow = std('#fff6dc', { emissive: '#ffe9b0', emissiveIntensity: 1.5 });
    const c = (p.circuits.find((x) => x.id === d.circuit) || {}).color;
    const halo = (w, h) => (ring && c ? [at(box(w + 0.05, h + 0.05, 0.004, std(c, { roughness: 0.5 })), 0, 0, 0.002)] : []);
    let g;
    if (d.kind === 'light') {
      g = new T.Group();
      const base = new T.Mesh(new T.CylinderGeometry(0.1, 0.1, 0.025, 24), white), lens = new T.Mesh(new T.CylinderGeometry(0.075, 0.085, 0.02, 24), glow);
      g.add(at(base, 0, -0.0125, 0), at(lens, 0, -0.035, 0), at(pick(0.34, 0.2, 0.34), 0, -0.08, 0));
      if (ring && c) g.add(at(new T.Mesh(new T.CylinderGeometry(0.14, 0.14, 0.006, 24), std(c, { roughness: 0.5 })), 0, -0.004, 0));
      g.position.set(q.x, q.h, q.y);
    } else if (d.kind === 'panel') {
      g = onWall(q, [at(box(0.32, 0.46, 0.09, grey), 0, 0, 0.045), at(box(0.26, 0.38, 0.006, std('#8f969d', { roughness: 0.4, metalness: 0.4 })), 0, 0, 0.092),
        at(box(0.2, 0.05, 0.01, dark), 0, 0.06, 0.096), at(box(0.2, 0.05, 0.01, dark), 0, -0.04, 0.096), at(pick(0.42, 0.56, 0.2), 0, 0, 0.08)]);
    } else if (d.kind === 'switch') {
      g = onWall(q, halo(0.078, 0.118).concat([at(box(0.078, 0.118, 0.01, white), 0, 0, 0.005), at(box(0.03, 0.052, 0.008, std('#e2dfd8', { roughness: 0.3 })), 0, 0, 0.013), at(pick(0.2, 0.24, 0.12), 0, 0, 0.05)]));
    } else if (d.kind === 'sconce') {
      g = onWall(q, halo(0.1, 0.1).concat([at(box(0.1, 0.1, 0.02, grey), 0, 0, 0.01), at(new T.Mesh(new T.SphereGeometry(0.07, 16, 12), glow), 0, 0, 0.07), at(pick(0.24, 0.24, 0.24), 0, 0, 0.08)]));
    } else if (d.kind === 'appliance') {
      const sock = new T.Mesh(new T.CylinderGeometry(0.028, 0.028, 0.008, 18), dark);
      sock.rotation.x = Math.PI / 2;
      g = onWall(q, halo(0.092, 0.092).concat([at(box(0.092, 0.092, 0.012, white), 0, 0, 0.006), at(sock, 0, 0, 0.014), at(pick(0.22, 0.22, 0.12), 0, 0, 0.05)]));
    } else {
      g = onWall(q, halo(0.078, 0.118).concat([at(box(0.078, 0.118, 0.01, white), 0, 0, 0.005), at(box(0.034, 0.034, 0.006, dark), 0, 0.026, 0.011), at(box(0.034, 0.034, 0.006, dark), 0, -0.026, 0.011), at(pick(0.2, 0.24, 0.12), 0, 0, 0.05)]));
    }
    return tag(shadows(g), 'elec', d.id);
  }
  function cables(g, p) {
    const b = new Batch();
    for (const w of FP.electrical.routes(p, { floor: ctx.FLOOR })) b.tube(w.pts.map(V3), w.leg ? 0.008 : 0.012, rgb(w.color, w.leg ? 0.75 : 1), 6);
    if (!b.pos.length) return;
    const m = b.mesh(mat('cable', () => new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.5 })));
    m.raycast = () => {};
    g.add(m);
  }

  /* ---------- water ---------- */
  function part(q) {
    const g = new T.Group(), F = ctx.FLOOR;
    if (q.kind === 'heater') {
      const tank = std('#eceae4', { roughness: 0.35 });
      g.add(at(new T.Mesh(new T.CylinderGeometry(0.24, 0.24, 1.1, 28), tank), 0, F + 0.65, 0), at(new T.Mesh(new T.CylinderGeometry(0.2, 0.24, 0.05, 28), tank), 0, F + 1.225, 0),
        at(new T.Mesh(new T.CylinderGeometry(0.2, 0.2, 0.1, 20), std('#6f757b', { roughness: 0.6 })), 0, F + 0.05, 0),
        at(box(0.12, 0.16, 0.03, std('#3a3f44')), 0, F + 0.45, 0.235), at(pick(0.6, 1.3, 0.6), 0, F + 0.65, 0));
    } else if (q.kind === 'main') {
      g.add(at(box(0.36, 0.22, 0.26, std('#7d858c', { roughness: 0.7 })), 0, 0.11, 0), at(box(0.38, 0.03, 0.28, std('#2f6fb3', { roughness: 0.5 })), 0, 0.235, 0), at(pick(0.5, 0.4, 0.4), 0, 0.2, 0));
    } else if (q.kind === 'sewer') {
      g.add(at(new T.Mesh(new T.CylinderGeometry(0.32, 0.32, 0.06, 28), std('#8b8f8c', { roughness: 0.9 })), 0, 0.03, 0), at(new T.Mesh(new T.CylinderGeometry(0.25, 0.25, 0.02, 28), std('#4a4f4c', { roughness: 0.7, metalness: 0.4 })), 0, 0.07, 0), at(pick(0.7, 0.3, 0.7), 0, 0.12, 0));
    } else {
      const brass = std('#b08d3e', { roughness: 0.35, metalness: 0.7 });
      g.add(at(box(0.07, 0.62, 0.07, std('#6f757b', { roughness: 0.7 })), 0, 0.31, 0), at(box(0.04, 0.04, 0.12, brass), 0, 0.6, 0.06), at(box(0.07, 0.02, 0.02, brass), 0, 0.64, 0.02), at(pick(0.3, 0.8, 0.3), 0, 0.4, 0));
    }
    g.position.set(q.x, 0, q.y);
    return tag(shadows(g), 'plumb', q.id);
  }
  const PIPE = { cold: '#2f80ed', hot: '#e5484d', drain: '#7c6f64' };
  // Pipes are drawn twice: solid where they are in view, and again faintly through whatever hides them (the floor
  // and the ground above the buried runs, furniture, the walls), so the whole network reads at a glance.
  function pipes(g, p) {
    const b = new Batch(), all = FP.plumbing.network(p).pipes;
    for (const sys of ['drain', 'cold', 'hot']) { // supply over the drains where they cross
      for (const q of all) if (q.sys === sys) b.tube(q.pts.map(V3), sys === 'drain' ? (q.mm >= 110 ? 0.055 : 0.03) : 0.018, rgb(PIPE[sys]), sys === 'drain' ? 10 : 8);
    }
    if (!b.pos.length) return;
    const m = b.mesh(mat('pipe', () => new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.45 })));
    const x = new T.Mesh(m.geometry, mat('pipe-through', () => new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthTest: false, depthWrite: false })));
    x.renderOrder = 10;
    m.raycast = x.raycast = () => {};
    g.add(m, x);
  }

  /* ---------- the scene ---------- */
  // Called by view3d once the house is built. c: { T, H, FLOOR, wallGroups, planeHit }
  function build(root, p, c) {
    T = c.T; ctx = c; sysGroup = frameGroup = null; lastP = p;
    syncGuide();
    if (!S().layers.house.visible) return;
    const tool = active(), g = new T.Group(), o = opts();
    g.name = 'systems';
    for (const d of p.elec) { const m = device(p, d, tool === 'electric'); if (m) g.add(m); }
    for (const q of p.plumb) g.add(part(q));
    const roof = root.getObjectByName('roof');
    if (tool === 'structure') {
      for (const w of c.wallGroups.values()) { if (o.frame.walls) glass(w, GLASS()); else w.visible = false; }
      if (roof) { roof.visible = false; roof.name = 'roof-off'; } // the frame stands in for it, walking too
      frame(g, p);
    } else if (tool) {
      for (const w of c.wallGroups.values()) glass(w, GLASS());
      if (roof) glass(roof, GLASS());
      if (tool === 'electric') { ghostFrame(g, p); cables(g, p); } else pipes(g, p);
    }
    root.add(g);
    sysGroup = g;
  }

  /* ---------- placing and picking ---------- */
  const first = (all, ks) => all.find((h) => ks.includes(h.object.userData.k));
  // The wall a click landed on: { wall, v, s (metres along it), side, y }, or null when a door, window or something
  // else is in front of it.
  function wallAt(all) {
    const h = first(all, ['wall', 'opening']);
    if (!h || h.object.userData.k !== 'wall') return null;
    const wall = M.find(S().project, 'wall', h.object.userData.id);
    if (!wall) return null;
    const v = M.wallVec(wall), dx = h.point.x - v.a.x, dy = h.point.z - v.a.y;
    return { wall, v, s: dx * v.ux + dy * v.uy, side: dx * v.nx + dy * v.ny < 0 ? -1 : 1, y: h.point.y };
  }
  function floorAt(e, all) {
    const h = first(all, ['room', 'ground', 'area', 'item', 'wall']);
    if (!h || h.object.userData.k === 'wall') return null;
    if (h.object.userData.k !== 'item') return { x: h.point.x, y: h.point.z };
    const pt = ctx.planeHit(e, new T.Plane(new T.Vector3(0, 1, 0), -ctx.FLOOR));
    return pt ? { x: pt.x, y: pt.z } : null;
  }
  const snap = (v, s) => Math.round(v / s) * s;
  const r2 = (v) => Math.round(v * 100) / 100;

  // A press in the 3D view while one of the three tools is on. Returns { placed } when it made something,
  // { draw } when it started a piece that keeps shaping itself as the pointer moves (frameDraw), { hit, drag }
  // when it picked a part (drag moves it with the pointer), {} otherwise.
  function down(e, all) {
    const tool = active(), o = opts(), E = FP.electrical;
    if (!tool) return {};
    // pressing on a piece you added picks it (to move or delete) in every mode; only bare wall starts a new piece
    if (tool === 'structure' && o.frame.mode !== 'select' && !first(all, ['member'])) {
      const w = wallAt(all);
      if (!w) return {};
      if (S().preview) { A().toast('Apply or discard the suggestion first.'); return { placed: true }; }
      const p = S().project, wall = M.find(p, 'wall', w.wall.id), kind = o.frame.mode;
      const sRaw = snap(w.s, 0.05), yRaw = snap(w.y - ctx.FLOOR, 0.05);
      A().beginChange();
      const m = FP.framing.newMember(p, wall, kind, sRaw, yRaw); // the nice default span, kept if nothing is dragged
      p.members.push(m);
      redrawPiece(p, m.id); // shown at once: the view holds its rebuild until the pointer is let go
      A().select({ k: 'member', id: m.id });
      const v = M.wallVec(wall);
      // the drag plane sits on the face the user actually clicked, not the wall centre line: at an angle, a plane
      // set back into the wall would skew the height the cursor seems to be dragging to
      const face = new T.Vector3(v.a.x + v.nx * w.side * (wall.t / 2), 0, v.a.y + v.ny * w.side * (wall.t / 2));
      const plane = new T.Plane().setFromNormalAndCoplanarPoint(new T.Vector3(v.nx, 0, v.ny), face);
      return { draw: { wall, v, plane, kind, member: m, sRaw, yRaw } };
    }
    // (the same for devices and plumbing parts: pressing on one picks it, to move or delete)
    if (tool === 'electric' && o.elec.part !== 'select' && !first(all, ['elec'])) {
      const kind = o.elec.part, def = E.DEVICES[kind];
      let d = null;
      if (def.on === 'wall') {
        const w = wallAt(all);
        if (!w) { A().toast('Click a wall to put the ' + def.label.toLowerCase() + ' on it (not a door or window).'); return { placed: true }; }
        A().mutate((p) => { d = E.newWallDevice(p, kind, M.find(p, 'wall', w.wall.id), snap(w.s, 0.05), w.side, o.elec.circuit); E.pinDevice(p, d); p.elec.push(d); }); // screwed to the nearest stud
      } else {
        const f = floorAt(e, all);
        if (!f || !E.roomAt(S().project, f.x, f.y)) { A().toast('Click the floor of a room: the light goes on the ceiling above that spot.'); return { placed: true }; }
        A().mutate((p) => { d = E.newCeilingDevice(p, kind, snap(f.x, 0.05), snap(f.y, 0.05), o.elec.circuit); p.elec.push(d); });
      }
      if (kind === 'panel') { o.elec.part = 'select'; FP.panels.updateTool(); } // one panel is the usual
      A().select({ k: 'elec', id: d.id });
      return { placed: true };
    }
    if (tool === 'water' && o.water.part !== 'select' && !first(all, ['plumb'])) {
      const f = floorAt(e, all);
      if (!f) return {};
      let q;
      A().mutate((p) => { q = FP.plumbing.place(p, o.water.part, snap(f.x, 0.05), snap(f.y, 0.05)); });
      if (o.water.part !== 'tap') { o.water.part = 'select'; FP.panels.updateTool(); }
      A().select({ k: 'plumb', id: q.id });
      return { placed: true };
    }
    // picking: only this tool's own parts
    const k = tool === 'structure' ? 'member' : tool === 'electric' ? 'elec' : 'plumb';
    const h = first(all, [k]);
    if (!h) return {};
    const sel = { k, id: h.object.userData.id }, ent = M.find(S().project, k, sel.id);
    if (!S().sel || S().sel.id !== sel.id) A().select(sel);
    let obj = h.object;
    while (obj.parent && obj.parent.userData.id === sel.id) obj = obj.parent;
    return { hit: sel, drag: ent ? dragger(k, ent, obj, h.point) : null };
  }
  // Extending a piece being drawn by hand (frameDraw gesture) to wherever the pointer now is, snapping the moving
  // end to the next piece of wood unless passThrough lets it run past (framing.js drawUpright/drawLevel).
  function drawMove(e, draw, passThrough) {
    const pt = ctx.planeHit(e, draw.plane);
    if (!pt) return;
    const v = draw.v, s = (pt.x - v.a.x) * v.ux + (pt.z - v.a.y) * v.uy, yRel = pt.y - ctx.FLOOR;
    const p = S().project, m = draw.member, wall = draw.wall;
    if (draw.kind === 'v') {
      const span = FP.framing.drawUpright(p, wall, m.pos, draw.yRaw, yRel, passThrough);
      m.y0 = r2(span.y0); m.y1 = r2(span.y1);
      hud(gapText(FP.framing.gaps(p, wall, m.pos, m.y0, m.y1)));
    } else {
      const span = FP.framing.drawLevel(p, wall, draw.sRaw, s, m.y, passThrough);
      m.from = r2(span.from); m.to = r2(span.to);
      hud(gapText(FP.framing.gaps(p, wall, (m.from + m.to) / 2, m.y - 0.01, m.y + 0.01)));
    }
    redrawPiece(p, m.id);
  }
  // Moving a picked part with the pointer: along and up its wall, or across the floor. A framing piece keeps its
  // own length and just slides to a new spot (drag it again, or edit it in the inspector, to change its size);
  // while it moves, the HUD shows how far it now sits from the floor/ceiling or the nearest wood either side.
  function dragger(k, ent, obj, hitPoint) {
    const p = S().project;
    if (k === 'member') {
      const wall = M.find(p, 'wall', ent.wall), v = M.wallVec(wall), wallH = p.settings.wallH;
      // same reasoning as the draw plane above: plane it through the face nearest the pick point, not the centre line
      const side = (hitPoint.x - v.a.x) * v.nx + (hitPoint.z - v.a.y) * v.ny < 0 ? -1 : 1;
      const face = new T.Vector3(v.a.x + v.nx * side * (wall.t / 2), 0, v.a.y + v.ny * side * (wall.t / 2));
      const plane = new T.Plane().setFromNormalAndCoplanarPoint(new T.Vector3(v.nx, 0, v.ny), face);
      const base = (pt) => ({ s: (pt.x - v.a.x) * v.ux + (pt.z - v.a.y) * v.uy, y: pt.y - ctx.FLOOR });
      const start = base(hitPoint);
      if (ent.kind === 'v') {
        const len = ent.y1 - ent.y0, offS = start.s - ent.pos, offY = start.y - ent.y0;
        return (e) => {
          const pt = ctx.planeHit(e, plane);
          if (!pt) return;
          const now = base(pt);
          ent.pos = r2(Math.max(0, Math.min(v.L, snap(now.s - offS, 0.05))));
          const y0 = Math.max(0, Math.min(wallH - len, snap(now.y - offY, 0.05)));
          ent.y0 = r2(y0); ent.y1 = r2(y0 + len);
          hud(gapText(FP.framing.gaps(p, wall, ent.pos, ent.y0, ent.y1)));
          redrawPiece(p, ent.id);
        };
      }
      const span = ent.to - ent.from, offS = start.s - ent.from, offY = start.y - ent.y;
      return (e) => {
        const pt = ctx.planeHit(e, plane);
        if (!pt) return;
        const now = base(pt);
        const from = Math.max(0, Math.min(v.L - span, snap(now.s - offS, 0.05)));
        ent.from = r2(from); ent.to = r2(from + span);
        ent.y = r2(Math.max(0.05, Math.min(wallH - 0.05, snap(now.y - offY, 0.05))));
        hud(gapText(FP.framing.gaps(p, wall, (ent.from + ent.to) / 2, ent.y - 0.01, ent.y + 0.01)));
        redrawPiece(p, ent.id);
      };
    }
    if (k === 'elec' && ent.wall) {
      const w = M.find(p, 'wall', ent.wall), v = M.wallVec(w);
      const face = new T.Vector3(v.a.x + v.nx * ent.side * (w.t / 2), 0, v.a.y + v.ny * ent.side * (w.t / 2));
      const plane = new T.Plane().setFromNormalAndCoplanarPoint(new T.Vector3(v.nx, 0, v.ny), face);
      const faces = FP.framing.wallFaces(p, w); // the wall's studs, read once: it moves from stud to stud
      return (e) => {
        const pt = ctx.planeHit(e, plane);
        if (!pt) return;
        ent.h = r2(Math.max(0.05, Math.min(p.settings.wallH - 0.05, snap(pt.y - ctx.FLOOR, 0.05))));
        ent.pos = FP.framing.nearestStud(p, w, (pt.x - v.a.x) * v.ux + (pt.z - v.a.y) * v.uy, ent.h, faces);
        const q = FP.electrical.point(p, ent, { floor: ctx.FLOOR, top: ctx.H });
        obj.position.set(q.x, q.h, q.y);
      };
    }
    const y = k === 'elec' ? ctx.H : 0, plane = new T.Plane(new T.Vector3(0, 1, 0), -y);
    return (e) => {
      const pt = ctx.planeHit(e, plane);
      if (!pt) return;
      ent.x = r2(snap(pt.x, 0.05)); ent.y = r2(snap(pt.z, 0.05));
      obj.position.set(ent.x, obj.position.y, ent.y);
    };
  }
  function cursor() {
    const tool = active(), o = opts();
    if (!tool) return null;
    return (tool === 'structure' ? o.frame.mode : tool === 'electric' ? o.elec.part : o.water.part) !== 'select' ? 'crosshair' : 'grab';
  }

  /* ---------- the floor/ceiling readout, shown while a framing piece is drawn or moved ---------- */
  let hudEl = null;
  function hud(text) {
    const stage = document.getElementById('stage');
    if (!stage) return;
    if (!hudEl) { hudEl = document.createElement('div'); hudEl.className = 'sys-hud'; hudEl.hidden = true; stage.append(hudEl); }
    hudEl.hidden = text == null;
    if (text != null) hudEl.textContent = text;
  }
  function gapText(g) {
    const fmt = (v) => Math.max(0, v).toFixed(2) + ' m';
    const below = g.belowWood ? fmt(g.below) + ' above the wood below' : fmt(g.below) + ' above the floor';
    const above = g.aboveWood ? fmt(g.above) + ' below the wood above' : fmt(g.above) + ' below the ceiling';
    return below + '  ·  ' + above;
  }
  function hideHud() { hud(null); }

  /* ---------- the build guide: stepping through the frame ---------- */
  // Only the frame is redrawn when the step changes: the rest of the house stays as it is.
  function restep() {
    if (!sysGroup || !lastP || active() !== 'structure') return;
    if (frameGroup) { sysGroup.remove(frameGroup); frameGroup.traverse((c) => { if (c.geometry) c.geometry.dispose(); }); }
    frame(sysGroup, lastP);
    FP.view3d.syncSelection();
    FP.view3d.redraw();
  }
  // The camera glides to the pieces of the step, and turns to face the wall they belong to.
  function aim() {
    const o = opts().frame;
    if (!o.guide || !o.follow || !lastP) return;
    const st = guideData(lastP).steps[o.step];
    if (!st || !st.box) return;
    const b = st.box;
    FP.view3d.focus((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, Math.max(7, Math.hypot(b.x1 - b.x0, b.y1 - b.y0) * 1.2 + 4), st.az);
  }
  // The slider under the 3D view: drag it, or press the arrows either side (or the arrow keys once it has been used).
  let guideEl = null;
  function syncGuide() {
    const host = document.getElementById('view3d'), o = opts().frame, show = !!(host && lastP && o.guide && active() === 'structure');
    if (!show) { if (guideEl) guideEl.hidden = true; return; }
    if (!guideEl) {
      const mk = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text) x.textContent = text; return x; };
      guideEl = mk('div', 'sys-guide');
      const prev = mk('button', 'icon-btn', '‹'), next = mk('button', 'icon-btn', '›'), mid = mk('div', 'sys-guide-mid'), top = mk('div', 'sys-guide-top'), range = mk('input');
      prev.setAttribute('aria-label', 'Previous step'); next.setAttribute('aria-label', 'Next step');
      range.type = 'range'; range.min = 0; range.step = 1; range.setAttribute('aria-label', 'Build step');
      top.append(mk('b'), mk('span'));
      mid.append(top, range);
      guideEl.append(prev, mid, next);
      prev.onclick = () => guide.set(opts().frame.step - 1);
      next.onclick = () => guide.set(opts().frame.step + 1);
      range.oninput = () => guide.set(+range.value);
      for (const ev of ['pointerdown', 'wheel', 'dblclick']) guideEl.addEventListener(ev, (e) => e.stopPropagation()); // not the 3D view's to act on
      host.append(guideEl);
    }
    const gd = guideData(lastP), st = gd.steps[o.step], range = guideEl.querySelector('input'), [prev, next] = guideEl.querySelectorAll('button');
    guideEl.hidden = !st;
    if (!st) return;
    range.max = gd.steps.length - 1; range.value = o.step;
    prev.disabled = o.step <= 0; next.disabled = o.step >= gd.steps.length - 1;
    guideEl.querySelector('b').textContent = 'Step ' + (o.step + 1) + ' of ' + gd.steps.length;
    guideEl.querySelector('span').textContent = st.title;
  }
  const guide = {
    on: () => !!opts().frame.guide,
    // the steps for the design on screen, and the one shown
    data: () => guideData(lastP || A().shownProject()),
    step: () => opts().frame.step,
    set(n) {
      const o = opts().frame, gd = guideData(lastP || A().shownProject());
      o.step = Math.max(0, Math.min(gd.steps.length - 1, Math.round(n) || 0));
      restep(); syncGuide(); FP.panels.update(true); aim();
    },
    toggle(on) {
      const o = opts().frame;
      o.guide = !!on;
      if (on) o.mode = 'select';
      A().select(null);
      FP.panels.updateTool(); A().refresh(); FP.panels.update(true);
      restep(); syncGuide(); aim();
    },
    // rest, follow, all: see opts()
    opt(key, v) { opts().frame[key] = !!v; restep(); FP.panels.update(true); if (key === 'follow') aim(); }
  };

  FP.systems3d = { TOOLS, KINDS, opts, active, build, down, drawMove, hideHud, cursor, guide };
})();
