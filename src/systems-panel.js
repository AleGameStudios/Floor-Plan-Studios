// Options bar and inspector for the Structure, Electrical and Water tools (systems3d.js draws them).
window.FP = window.FP || {};

(function () {
  const M = FP.model;
  const A = () => FP.app, S = () => FP.app.state, P = () => FP.app.state.project;
  const K = () => FP.panels.kit;
  const O = () => FP.systems3d.opts();
  const fm = (v) => v.toFixed(2), m1 = (v) => v.toFixed(1) + ' m';
  const FLOOR = 0.04;

  // Changing a tool option redraws the bar and, where it changes what is shown, the 3D view.
  const set = (obj, key, redraw) => (v) => { obj[key] = v; FP.panels.updateTool(); if (redraw) A().refresh(); };
  const row = (name, value, title) => { const { el } = K(); return el('div', { class: 'li', style: 'cursor:default', title: title || null }, el('span', { class: 'n' }, name), el('span', { class: 'a' }, value)); };
  const note = (text, warn) => K().el('p', { class: 'note' + (warn ? ' sys-warn' : ''), style: 'margin:0 0 8px' }, text);
  const del = (sel) => K().btn('Delete', () => { A().mutate((q) => M.remove(q, sel.k, sel.id)); A().select(null); }, 'danger', 'trash');

  /* ---------- options bar ---------- */
  function bar(bar, tool) {
    const { el, seg, lbl, selectInput } = K(), o = O();
    const hint = (t) => el('span', { class: 'hint' }, t);
    if (tool === 'structure') {
      const F = P().settings.frame, FR = FP.framing;
      const frame = (k, conv) => (v) => A().mutate((q) => { q.settings.frame[k] = conv ? conv(v) : v; FR.normalize(q); FP.electrical.pinAll(q); });
      bar.append(el('span', { class: 'title' }, 'Structure'),
        seg(F.material, Object.entries(FR.MATERIALS).map(([k, d]) => [k, d.label]), frame('material')),
        selectInput(F.section, Object.entries(FR.SECTIONS[F.material]).map(([k, d]) => [k, d.label]), frame('section')),
        lbl('Studs every', selectInput(String(F.spacing), FR.SPACINGS.map((s) => [String(s), s * 100 + ' cm']).concat(FR.SPACINGS.includes(F.spacing) ? [] : [[String(F.spacing), Math.round(F.spacing * 100) + ' cm']]), frame('spacing', Number))),
        K().btn(o.frame.guide ? 'Close build guide' : 'Build guide', () => FP.systems3d.guide.toggle(!o.frame.guide), '', 'frame'));
      if (!o.frame.guide) bar.append(seg(o.frame.mode, [['select', 'Select'], ['v', '+ Upright'], ['h', '+ Level piece']], set(o.frame, 'mode')));
      bar.append(
        lbl(el('input', { type: 'checkbox', checked: o.frame.walls, onchange: (e) => set(o.frame, 'walls', true)(e.target.checked) }), 'Walls as glass'),
        hint(o.frame.guide ? 'Drag the slider under the view · blue: this step · coloured pins: its screws' : o.frame.mode === 'select' ? 'Drag to orbit · click a piece you added to select, move or delete it' : (o.frame.mode === 'v' ? 'Click or drag on a wall to draw an upright' : 'Click or drag on a wall to draw a level piece') + ' · Alt passes through other wood · click an orange piece to select it'));
    } else if (tool === 'electric') {
      const E = FP.electrical, p = P(), kind = o.elec.part, def = E.DEVICES[kind];
      const parts = [['select', 'Select']].concat(Object.entries(E.DEVICES).map(([k, d]) => [k, d.label]));
      bar.append(el('span', { class: 'title' }, 'Electrical'), selectInput(kind, parts, set(o.elec, 'part')));
      if (def && def.use && def.use !== 'appliance') {
        const cs = p.circuits.filter((c) => c.use === def.use);
        if (cs.length > 1) bar.append(lbl('Circuit', selectInput(cs.some((c) => c.id === o.elec.circuit) ? o.elec.circuit : cs[0].id, cs.map((c) => [c.id, c.name]), set(o.elec, 'circuit'))));
      }
      bar.append(hint(kind === 'select' ? 'Click a device to select it · drag it along its wall, or a light across the ceiling'
        : (def.on === 'wall' ? 'Click a wall to place it on the nearest stud · ' + (def.hint || 'it goes at ' + fm(def.h) + ' m')
          : 'Click the floor: the light goes on the ceiling above') + ' · click a device to select or move it'));
    } else {
      const W = FP.plumbing, kind = o.water.part, def = W.PARTS[kind];
      bar.append(el('span', { class: 'title' }, 'Water'),
        selectInput(kind, [['select', 'Select']].concat(Object.entries(W.PARTS).map(([k, d]) => [k, d.label])), set(o.water, 'part')),
        el('span', { class: 'sys-key' }, el('i', { style: 'background:#2f80ed' }), 'Cold', el('i', { style: 'background:#e5484d' }), 'Hot', el('i', { style: 'background:#7c6f64' }), 'Drain'),
        hint(kind === 'select' ? 'Click a part to select it · drag it to move it · pipes follow' : 'Click the ground or a floor to place it · ' + def.hint + ' · click a part to select or move it'));
    }
  }

  /* ---------- inspector ---------- */
  function structure(sel, e) {
    const { el, head, field, numInput, selectInput, checkInput } = K(), p = P(), F = p.settings.frame, FR = FP.framing, wrap = el('div');
    const edit = (fn) => A().mutate((q) => { fn(q); FR.normalize(q); FP.electrical.pinAll(q); }); // devices stay on a stud
    if (e && sel.k === 'member') {
      const w = M.find(p, 'wall', e.wall), L = w ? M.wallVec(w).L : 0, H = p.settings.wallH;
      wrap.append(head('member', e.kind === 'v' ? 'Upright' : 'Level piece', 'Added by hand · ' + FR.MATERIALS[F.material].label.toLowerCase() + ' ' + FR.section(p).label));
      if (e.kind === 'v') {
        wrap.append(field('From wall start', numInput(Math.min(e.pos, L), (v) => edit(() => { e.pos = Math.max(0, Math.min(L, v)); }))),
          el('div', { class: 'row2' },
            field('Bottom', numInput(Math.min(e.y0, H), (v) => edit(() => { e.y0 = Math.max(0, Math.min(Math.min(e.y1, H) - 0.05, v)); }))),
            field('Top', numInput(Math.min(e.y1, H), (v) => edit(() => { e.y1 = Math.max(e.y0 + 0.05, Math.min(H, v)); })))));
      } else {
        wrap.append(field('Height', numInput(e.y, (v) => edit(() => { e.y = Math.max(0.02, Math.min(H - 0.02, v)); }))),
          el('div', { class: 'row2' },
            field('From', numInput(Math.min(e.from, L), (v) => edit(() => { e.from = Math.max(0, Math.min(Math.min(e.to, L) - 0.05, v)); }))),
            field('To', numInput(Math.min(e.to, L), (v) => edit(() => { e.to = Math.max(e.from + 0.05, Math.min(L, v)); })))));
      }
      wrap.append(el('div', { class: 'actions' }, K().btn('Duplicate', () => A().duplicate(), '', 'copy'), del(sel)),
        note('Heights are above the floor; positions are along the wall from its start. The wall is ' + fm(L) + ' m long and ' + fm(H) + ' m high.'));
      return wrap;
    }
    if (O().frame.guide) return guidePanel();
    const t = FR.takeoff(FR.build(p, { floor: FLOOR })), steel = F.material === 'steel';
    wrap.append(head('member', 'Structure', FR.MATERIALS[F.material].label + ' frame · ' + t.count + ' pieces · ' + t.length.toFixed(0) + ' m'),
      el('div', { class: 'actions', style: 'margin-bottom:6px' }, K().btn('Build guide: step by step', () => FP.systems3d.guide.toggle(true), '', 'frame')),
      note('Shows the frame going up a step at a time, with every screw that holds it.'),
      el('div', { class: 'sec-title' }, 'Frame'),
      field('Material', selectInput(F.material, Object.entries(FR.MATERIALS).map(([k, d]) => [k, d.label + ' frame']), (v) => edit((q) => { q.settings.frame.material = v; }))),
      field(steel ? 'Stud profile' : 'Timber size', selectInput(F.section, Object.entries(FR.SECTIONS[F.material]).map(([k, d]) => [k, d.label]), (v) => edit((q) => { q.settings.frame.section = v; }))),
      el('div', { class: 'row2' },
        field('Stud spacing', numInput(F.spacing, (v) => edit((q) => { q.settings.frame.spacing = v; }))),
        field('Noggin rows', numInput(F.noggins, (v) => edit((q) => { q.settings.frame.noggins = v; }), { step: 1, dec: 0 }))),
      steel ? null : checkInput('Double top plate', F.doubleTop, (v) => edit((q) => { q.settings.frame.doubleTop = v; })),
      checkInput('Frame the roof', F.roof, (v) => edit((q) => { q.settings.frame.roof = v; })),
      F.roof ? field('Rafter and joist spacing', numInput(F.roofSpacing, (v) => edit((q) => { q.settings.frame.roofSpacing = v; }))) : null,
      el('div', { class: 'sec-title', style: 'margin-top:16px' }, 'Materials list'),
      el('div', { class: 'list' }, t.rows.map((r) => row((steel && r.type === 'plate' ? 'Tracks' : r.label), r.count + ' · ' + m1(r.length)))),
      el('div', { class: 'sum-row' }, el('span', {}, 'Total'), el('span', {}, t.count + ' pieces · ' + m1(t.length))),
      note('The frame follows the walls, doors, windows and roof of the design and updates with them. Lengths are cut lengths, with no allowance for waste.'),
      note('To add a piece of your own, choose + Upright or + Level piece in the bar above and click a wall: it snaps to meet the wood already there (the plates, a header or sill, or a piece you added), rather than crossing through it. Added pieces show in orange; select one afterwards to type its own bounds if you want something different.'),
      p.members.length ? el('div', { class: 'actions' }, K().btn('Remove the ' + p.members.length + ' added by hand', () => A().mutate((q) => { q.members = []; }), 'danger', 'trash')) : null);
    return wrap;
  }

  // The build guide: what to do in the step on screen, what fixes it and what to cut, then the way around the rest.
  function guidePanel() {
    const { el, head, btn, checkInput } = K(), G3 = FP.systems3d.guide, gd = G3.data(), o = O().frame, wrap = el('div');
    const n = Math.min(o.step, gd.steps.length - 1), st = gd.steps[n], num = (v) => v.toLocaleString('en-US');
    const close = el('div', { class: 'actions' }, btn('Close the guide', () => G3.toggle(false), '', null));
    if (!st) { wrap.append(head('member', 'Build guide', 'Nothing to build yet'), note('Draw some walls first: the frame, and the steps to build it, follow them.'), close); return wrap; }
    wrap.append(head('member', 'Build guide', 'Step ' + (n + 1) + ' of ' + gd.steps.length),
      el('div', { class: 'sys-step' }, el('div', { class: 'sys-step-t' }, st.title), el('div', { class: 'sys-step-s' }, st.sub), st.text.map((t) => el('p', {}, t))),
      el('div', { class: 'actions' }, btn('Previous', () => G3.set(n - 1), '', null), btn('Next step', () => G3.set(n + 1), '', null)));
    if (st.warn) wrap.append(note(st.warn, true));
    wrap.append(el('div', { class: 'sec-title', style: 'margin-top:16px' }, 'Fix it with'));
    if (!st.fix.length) wrap.append(note('Nothing is fixed for good in this step.'));
    for (const f of st.fix) {
      wrap.append(el('div', { class: 'sys-fix' }, el('i', { style: 'background:' + f.color }),
        el('div', {}, el('b', {}, num(f.n) + ' × ' + f.label.toLowerCase()), el('span', {}, f.spec), el('p', {}, f.how))));
    }
    if (st.cuts.length) {
      wrap.append(el('div', { class: 'sec-title', style: 'margin-top:16px' }, 'Pieces in this step'),
        el('div', { class: 'list' }, st.cuts.slice(0, 8).map((c) => row(c.n + ' × ' + c.label.toLowerCase(), fm(c.len) + ' m'))));
      if (st.cuts.length > 8) wrap.append(note('…and ' + (st.cuts.length - 8) + ' more lengths: see them in blue in the view.'));
    }
    if (st.studs && st.studs.length) wrap.append(note('Stud centres, measured from the green pin: ' + st.studs.map(fm).join(', ') + ' m.'));
    wrap.append(el('div', { class: 'sec-title', style: 'margin-top:16px' }, 'View'),
      checkInput('Move the camera to each step', o.follow, (v) => G3.opt('follow', v)),
      checkInput('Show the rest of the frame faintly', o.rest, (v) => G3.opt('rest', v)),
      checkInput('Keep the screws of earlier steps in view', o.all, (v) => G3.opt('all', v)),
      el('div', { class: 'sec-title', style: 'margin-top:16px' }, 'Jump to'),
      el('div', { class: 'list' }, gd.groups.map((g) => {
        const steps = g.to - g.from + 1, here = n >= g.from && n <= g.to;
        return el('div', { class: 'li' + (here ? ' sel' : ''), onclick: () => G3.set(g.from) }, el('span', { class: 'n' }, g.label + (g.sub ? ' · ' + g.sub.toLowerCase() : '')),
          el('span', { class: 'a' }, n > g.to ? 'Done' : here ? (steps > 1 ? 'Step ' + (n - g.from + 1) + ' of ' + steps : 'Now') : steps + (steps === 1 ? ' step' : ' steps')));
      })),
      el('div', { class: 'sec-title', style: 'margin-top:16px' }, 'Fasteners for the whole frame'),
      el('div', { class: 'list' }, Object.keys(gd.spec).filter((k) => gd.totals[k]).map((k) => row(gd.spec[k].label, num(gd.totals[k]), gd.spec[k].spec))),
      note('A planning aid, not a structural design. The sizes and spacings are common practice for a single-storey ' + (P().settings.frame.material === 'steel' ? 'light steel' : 'timber') + ' frame: have a builder or engineer check them against your local code, the loads and the wind where you build.'),
      close);
    return wrap;
  }

  function electrical(sel, e) {
    const { el, head, field, numInput, selectInput, textInput, swatchInput, block, btn } = K(), p = P(), E = FP.electrical, wrap = el('div');
    const edit = (fn) => A().mutate(fn);
    if (e && sel.k === 'elec') {
      const def = E.DEVICES[e.kind], c = p.circuits.find((x) => x.id === e.circuit);
      wrap.append(head('elec', def.label, e.kind === 'panel' ? 'Every circuit starts here' : (c ? c.name + ' · ' + c.amps + ' A' : '')));
      if (e.kind !== 'panel') {
        const cs = p.circuits.filter((x) => x.use === def.use);
        wrap.append(field('Circuit', selectInput(e.circuit, cs.map((x) => [x.id, x.name]).concat([['+', 'New circuit…']]), (v) => edit((q) => {
          const d = M.find(q, 'elec', e.id);
          d.circuit = v === '+' ? E.addCircuit(q, def.use).id : v;
        }))));
        if (def.watts) wrap.append(field('Load (W)', numInput(E.watts(e), (v) => edit(() => { e.watts = Math.max(0, Math.round(v)); }), { step: 50, dec: 0 })));
      }
      if (def.on === 'wall') {
        const w = M.find(p, 'wall', e.wall), L = M.wallVec(w).L;
        wrap.append(el('div', { class: 'row2' },
          field('Height', numInput(e.h, (v) => edit(() => { e.h = Math.max(0.05, Math.min(p.settings.wallH - 0.05, v)); E.pinDevice(p, e); }))),
          field('From wall start', numInput(Math.min(e.pos, L), (v) => edit(() => { e.pos = Math.max(0.08, Math.min(L - 0.08, v)); E.pinDevice(p, e); })))),
        note('Fixed to a stud, so it sits at the nearest one to what you type (the faded wood in the 3D view).'),
        el('div', { class: 'actions' }, btn('Other side of the wall', () => edit(() => { e.side = -e.side; }), '', 'flip'), e.kind === 'panel' ? null : btn('Duplicate', () => A().duplicate(), '', 'copy'), del(sel)));
      } else {
        wrap.append(el('div', { class: 'row2' },
          field('Position x', numInput(e.x, (v) => edit(() => { e.x = v; }))), field('Position y', numInput(e.y, (v) => edit(() => { e.y = v; })))),
        el('div', { class: 'actions' }, btn('Duplicate', () => A().duplicate(), '', 'copy'), del(sel)));
      }
      if (e.kind === 'switch') wrap.append(note('A switch is wired to the nearest light of the room it faces, on the same circuit.'));
      return wrap;
    }
    const s = E.summary(p, { floor: FLOOR });
    wrap.append(head('elec', 'Electrical', p.elec.length ? p.elec.length + ' devices · ' + s.circuits.length + (s.circuits.length === 1 ? ' circuit' : ' circuits') + ' · ' + (s.watts / 1000).toFixed(1) + ' kW' : 'Nothing placed yet'));
    for (const t of s.warnings) wrap.append(note(t, true));
    if (!p.elec.length) wrap.append(note('Start with the breaker panel, then add outlets, switches and lights: pick one in the bar above and click a wall (or the floor, for a ceiling light). Cables are drawn for you.'));
    for (const r of s.circuits) {
      const c = r.c, parts = Object.entries(r.count).map(([k, n]) => n + ' ' + E.DEVICES[k].label.toLowerCase() + (n === 1 ? '' : k === 'switch' ? 'es' : 's'));
      wrap.append(el('div', { class: 'sys-card' },
        el('div', { class: 'sys-card-head' }, el('i', { style: 'background:' + c.color }), textInput(c.name, (v) => edit(() => { c.name = v || 'Circuit'; })),
          el('button', { class: 'icon-btn', title: 'Remove this circuit', 'aria-label': 'Remove ' + c.name, html: FP.icons.trash, onclick: () => edit((q) => E.removeCircuit(q, c.id)) })),
        el('div', { class: 'row2' },
          field('Breaker', selectInput(String(c.amps), E.BREAKERS.map((a) => [String(a), a + ' A']).concat(E.BREAKERS.includes(c.amps) ? [] : [[String(c.amps), c.amps + ' A']]), (v) => edit(() => { c.amps = +v; }))),
          field('For', selectInput(c.use, Object.entries(E.USES).map(([k, d]) => [k, d.label]), (v) => edit((q) => { c.use = v; })))),
        block('Colour', swatchInput(c.color, E.COLORS.map((x) => [x, x]), (v) => edit(() => { if (v) c.color = v; }))),
        el('div', { class: 'sys-load' + (r.over ? ' over' : '') }, el('i', { style: 'width:' + Math.min(100, (r.amps / c.amps) * 100).toFixed(0) + '%' })),
        el('div', { class: 'note', style: 'margin:4px 0 0' }, (parts.join(', ') || 'No devices') + ' · ' + r.watts + ' W · ' + r.amps.toFixed(1) + ' of ' + c.amps + ' A · ' + m1(r.length) + ' of cable')));
    }
    wrap.append(el('div', { class: 'actions' }, btn('Add a circuit', () => edit((q) => { E.addCircuit(q, 'outlets'); }), '', null)),
      field('Supply voltage', selectInput(String(p.settings.volts), [['110', '110 V'], ['120', '120 V'], ['220', '220 V'], ['230', '230 V'], ['240', '240 V']].concat(['110', '120', '220', '230', '240'].includes(String(p.settings.volts)) ? [] : [[String(p.settings.volts), p.settings.volts + ' V']]), (v) => edit((q) => { q.settings.volts = +v; }))),
      note('Loads are design figures (200 W an outlet, 2,500 W an appliance outlet unless you set it). A circuit shows a warning past 80% of its breaker. Cable lengths follow the drawn routes through the ceiling space. This is a planning aid: have an electrician check the design against your local code.'));
    return wrap;
  }

  function water(sel, e) {
    const { el, head, field, numInput, btn } = K(), p = P(), W = FP.plumbing, wrap = el('div');
    const edit = (fn) => A().mutate(fn);
    if (e && sel.k === 'plumb') {
      const def = W.PARTS[e.kind];
      wrap.append(head('plumb', def.label, def.hint),
        el('div', { class: 'row2' }, field('Position x', numInput(e.x, (v) => edit(() => { e.x = v; }))), field('Position y', numInput(e.y, (v) => edit(() => { e.y = v; })))),
        el('div', { class: 'actions' }, e.kind === 'tap' ? btn('Duplicate', () => A().duplicate(), '', 'copy') : null, del(sel)),
        note('Drag it in the 3D view to move it. The pipes are routed again each time.'));
      return wrap;
    }
    const s = W.summary(p), L = s.length;
    wrap.append(head('plumb', 'Water', s.fixtures + (s.fixtures === 1 ? ' fixture' : ' fixtures') + ' · ' + (L.cold + L.hot + L.drain50 + L.drain110).toFixed(0) + ' m of pipe'));
    for (const t of s.notes) wrap.append(note(t, true));
    if (!s.fixtures) wrap.append(note('There are no fixtures yet. Add toilets, basins, showers, baths, a kitchen sink or a washing machine with the Furniture tool; they are plumbed in automatically.'));
    wrap.append(el('div', { class: 'sec-title' }, 'Parts'),
      el('div', { class: 'list' }, ['main', 'heater', 'sewer'].map((k) => row(W.PARTS[k].label, s.parts[k] ? 'Placed' : 'Not placed', W.PARTS[k].hint)).concat(
        p.plumb.some((q) => q.kind === 'tap') ? [row('Garden taps', String(p.plumb.filter((q) => q.kind === 'tap').length))] : [])),
      el('div', { class: 'sec-title', style: 'margin-top:16px' }, 'Pipe'),
      el('div', { class: 'list' },
        row('Cold supply, 20 mm', m1(L.cold)), row('Hot supply, 20 mm', m1(L.hot)), row('Drain, 50 mm', m1(L.drain50)), row('Drain, 110 mm', m1(L.drain110))),
      el('div', { class: 'sec-title', style: 'margin-top:16px' }, 'Fixtures'),
      el('div', { class: 'list' }, Object.entries(s.count).map(([k, n]) => row(W.FIXTURES[k].label, String(n)))),
      note('Fixtures come from the furniture in the design. Supply pipes run under the floor and rise at the back of each fixture; drains fall 1.5 cm per metre to the sewer connection and are 110 mm wherever a toilet drains through them. This is a planning aid: have a plumber check the design against your local code.'));
    return wrap;
  }

  // The inspector for one of the three tools, or null when it is not theirs.
  function inspector(st, sel, e) {
    const mine = sel && FP.systems3d.KINDS.has(sel.k);
    const tool = FP.systems3d.TOOLS.includes(st.tool) ? st.tool : mine ? { member: 'structure', elec: 'electric', plumb: 'water' }[sel.k] : null;
    if (!tool) return null;
    return tool === 'structure' ? structure(sel, mine ? e : null) : tool === 'electric' ? electrical(sel, mine ? e : null) : water(sel, mine ? e : null);
  }

  FP.systemsPanel = { bar, inspector };
})();
