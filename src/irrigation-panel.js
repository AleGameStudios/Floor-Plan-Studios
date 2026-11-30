// The Irrigation tool's panels: options bar, parts library, the system overview (water source, zones, checks,
// coverage, materials), the zone, sprinkler and drip line inspectors, the well fields, and the
// "Design irrigation with Claude" dialog. Built from the shared pieces in FP.panels.kit.
window.FP = window.FP || {};

(function () {
  const C = FP.catalog, M = FP.model, I = FP.icons;
  const A = () => FP.app;
  const S = () => FP.app.state;
  const P = () => FP.app.state.project;
  const K = () => FP.panels.kit;
  const IR = () => FP.irrigation;
  const CI = () => C.irrigation;
  const fm = (v) => v.toFixed(2);
  const lpm = (v) => v.toFixed(1) + ' L/min';
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');

  const PARTS = [
    { id: 'select', label: 'Select', sub: 'Move and edit' },
    { id: 'spray', label: 'Spray head', sub: '1.5–5.5 m throw' },
    { id: 'rotor', label: 'Rotor', sub: '5–15 m throw' },
    { id: 'drip', label: 'Drip line', sub: 'Hedges, beds, trees' },
    { id: 'valve', label: 'Valve', sub: 'One per zone' },
    { id: 'well', label: 'Water well', sub: 'Where water starts' }
  ];
  const HINT = {
    select: 'Click or box-select · drag to move · square handle sets the throw',
    spray: 'Click the lawn · the arc fits itself',
    rotor: 'Click the lawn · the arc fits itself',
    drip: 'Click along the plants · double-click or Enter ends',
    valve: 'Click to move this zone\'s valve',
    well: 'Click to place or move the well'
  };

  const zoneLabel = (z, i) => (i + 1) + ' · ' + z.name + ' (' + CI().zoneKinds[z.kind].label.toLowerCase() + ')';
  function zoneSelect(value, onSet, current) {
    const p = P(), opts = p.zones.map((z, i) => [z.id, zoneLabel(z, i)]);
    if (!current) opts.unshift(['', 'No zone']);
    return K().selectInput(value || '', opts, onSet);
  }

  /* ---------- options bar ---------- */
  function bar(b) {
    const { el, numInput } = K();
    const o = S().opts.irr, p = P(), part = PARTS.find((q) => q.id === o.part) || PARTS[0];
    if (o.zone && !p.zones.some((z) => z.id === o.zone)) o.zone = p.zones.length ? p.zones[p.zones.length - 1].id : null;
    b.append(el('span', { class: 'i', html: I.drop, style: 'color:var(--accent)' }), el('span', { class: 'title' }, 'Irrigation · ' + part.label));
    if (['spray', 'rotor', 'drip', 'valve'].includes(o.part) && p.zones.length) {
      b.append(el('label', {}, 'Zone', zoneSelect(o.zone, (v) => { o.zone = v; FP.panels.updateTool(); }, true)));
    }
    if (o.part === 'spray' || o.part === 'rotor') {
      const d = CI().heads[o.part];
      b.append(el('label', { title: 'Throw radius of the next ' + d.label.toLowerCase() }, 'Throw', numInput(o.r[o.part], (v) => { o.r[o.part] = clamp(v, d.rMin, d.rMax); FP.panels.updateTool(); }, { step: 0.5, min: d.rMin, max: d.rMax }), 'm'));
    }
    const redraw = () => A().refresh({ canvasOnly: true });
    b.append(el('label', { title: 'Show the area each sprinkler waters' }, el('input', { type: 'checkbox', checked: o.coverage, onchange: (e) => { o.coverage = e.target.checked; redraw(); } }), 'Coverage'));
    b.append(el('label', { title: 'Show lawn no sprinkler reaches, in red' }, el('input', { type: 'checkbox', checked: o.dry, onchange: (e) => { o.dry = e.target.checked; redraw(); } }), 'Dry spots'));
    const out = el('b', { class: 'detail-val', style: 'min-width:34px' }, Math.round(o.fade * 100) + '%');
    const range = el('input', { type: 'range', min: 0.05, max: 1, step: 0.05, value: o.fade, class: 'detail', 'aria-label': 'How much of the rest of the plan shows' });
    range.addEventListener('input', () => { o.fade = +range.value; out.textContent = Math.round(o.fade * 100) + '%'; redraw(); });
    range.addEventListener('change', () => range.blur());
    b.append(el('label', { title: 'How much of the house and garden shows behind the irrigation' }, 'Plan', range, out));
    b.append(el('button', { class: 'accent-btn', onclick: openDesign }, el('span', { class: 'i', html: I.sparkle }), 'Design with Claude'));
    b.append(el('span', { class: 'hint' }, HINT[o.part]));
  }

  /* ---------- parts library ---------- */
  function thumb(id) {
    const D = FP.draw, c = CI().zoneColors[0];
    const svg = (inner, vb) => '<svg viewBox="' + (vb || '-1.7 -1.2 3.4 2.4') + '" style="background:#dfeacf;border-radius:6px">' + inner + '</svg>';
    if (id === 'select') return svg('<g transform="translate(-0.75 -0.75) scale(.0625)" fill="none" stroke="#4a4f57" stroke-width="1.7" stroke-linejoin="round"><path d="M5 3.5 18.5 10l-6 1.7-2.2 6.3z"/></g>');
    if (id === 'spray' || id === 'rotor') {
      const h = { kind: id, x: id === 'spray' ? -1.4 : -1.6, y: id === 'spray' ? 1.0 : 1.1, r: id === 'spray' ? 2.1 : 2.6, dir: 270, arc: 90 };
      return svg('<path d="' + D.sectorD(h) + '" fill="' + c + '" fill-opacity=".2" stroke="' + c + '" stroke-width=".04" stroke-dasharray=".14 .1"/><g transform="translate(' + h.x + ' ' + h.y + ') scale(1.8)">' + D.headSvg(h, c, '#ffffff') + '</g>');
    }
    if (id === 'drip') {
      const d = 'M-1.4 -.45H1.4M1.4 .45H-1.4';
      return svg('<rect x="-1.6" y="-.85" width="3.2" height="1.7" rx=".2" fill="#6f9a55"/><path d="' + d + 'M1.4 -.45V.45" fill="none" stroke="#fff" stroke-width=".14"/><path d="' + d + 'M1.4 -.45V.45" fill="none" stroke="' + c + '" stroke-width=".06"/><path d="' + d + '" fill="none" stroke="' + c + '" stroke-width=".16" stroke-linecap="round" stroke-dasharray="0 .4"/>');
    }
    if (id === 'valve') return svg('<path d="M-1.7 0H-.4" stroke="#0b4fb3" stroke-width=".12"/><path d="M.4 0H1.7" stroke="' + c + '" stroke-width=".08"/><g transform="scale(1.9)"><rect x="-.22" y="-.22" width=".44" height=".44" rx=".07" fill="' + c + '" stroke="#fff" stroke-width=".05"/><text y=".09" font-size=".26" font-weight="700" text-anchor="middle" fill="#fff" font-family="Arial, sans-serif">1</text></g>');
    return svg('<g transform="scale(1.6)">' + D.wellSvg(null, '#ffffff') + '</g>');
  }
  function addZone(kind) {
    let z = null;
    A().mutate((q) => { z = IR().addZone(q, kind); });
    if (!z) return;
    const o = S().opts.irr;
    o.zone = z.id;
    if (o.part === 'select' || o.part === 'well' || (kind === 'drip') !== (o.part === 'drip')) o.part = kind === 'drip' ? 'drip' : kind;
    FP.panels.updateTool();
    A().toast(z.name + ' added. Its valve sits with the others; click to place its ' + (kind === 'drip' ? 'drip lines.' : 'sprinklers.'));
  }
  const zoneAdders = () => [
    K().btn('+ Spray zone', () => addZone('spray'), ''),
    K().btn('+ Rotor zone', () => addZone('rotor'), ''),
    K().btn('+ Drip zone', () => addZone('drip'), '')
  ];
  function zoneRows(onPick, compact) {
    const { el } = K(), p = P(), o = S().opts.irr, cap = IR().capacity(p);
    return el('div', { class: 'list' }, p.zones.map((z, i) => {
      const info = IR().zoneInfo(p, z), over = cap && info.flow > cap + 0.05;
      return el('button', { class: 'li zone-li' + (o.zone === z.id ? ' sel' : ''), title: 'Valve ' + (i + 1) + ' · ' + lpm(info.flow) + (cap ? ' of ' + lpm(cap) : ''), onclick: () => onPick(z) },
        el('span', { class: 'zone-dot', style: 'background:' + z.color }, String(i + 1)),
        el('span', { class: 'n' }, z.name),
        el('span', { class: 'a' + (over ? ' over' : '') }, (compact ? '' : CI().zoneKinds[z.kind].label + ' · ') + info.flow.toFixed(0) + (cap ? '/' + cap.toFixed(0) : '') + ' L/min'));
    }));
  }
  function drawer(d) {
    const { el } = K(), st = S(), o = st.opts.irr, p = P();
    d.append(el('h3', {}, 'Irrigation parts'));
    d.append(el('div', { class: 'lib' }, PARTS.map((pt) => el('button', {
      class: 'lib-item' + (o.part === pt.id ? ' active' : ''), title: pt.label + ' · ' + pt.sub,
      html: thumb(pt.id) + '<span>' + pt.label + '<br>' + pt.sub + '</span>', onclick: () => FP.editor.setPart(pt.id)
    }))));
    d.append(el('h3', {}, 'Zones'));
    if (!p.zones.length) d.append(el('p', { class: 'note', style: 'margin:0 4px 8px' }, 'No zones yet. Placing a sprinkler or a drip line starts one, or add one here.'));
    else d.append(zoneRows((z) => { o.zone = z.id; A().select({ k: 'zone', id: z.id }); FP.panels.updateTool(); }, true));
    d.append(el('div', { class: 'actions', style: 'margin:8px 0 0' }, zoneAdders()));
    d.append(el('p', { class: 'note', style: 'margin:14px 4px 0' }, 'Pipes lay themselves: the main line runs from the well to the valves, and each zone\'s pipe from its valve to its sprinklers and drip lines, around the house and the pool. Move a sprinkler and its pipe follows.'));
  }
  let synced = '';
  function sync() {
    const p = P(), o = S().opts.irr;
    const sig = JSON.stringify([p.zones.map((z) => [z.id, z.name, z.kind, z.color]), o.zone, o.part, !!IR().well(p)]);
    if (sig === synced) return;
    synced = sig;
    FP.panels.updateTool();
  }

  /* ---------- inspectors ---------- */
  function inspector(sel, e) {
    if (!sel || !e) return overview();
    if (sel.k === 'sprinkler') return headPanel(e);
    if (sel.k === 'drip') return dripPanel(e);
    if (sel.k === 'zone') return zonePanel(e);
    return null; // the well uses the normal inspector, which adds wellFields
  }

  function overview() {
    const { el, head, btn } = K(), p = P(), w = IR().well(p), cap = IR().capacity(p);
    const wrap = el('div');
    const drip = p.drips.reduce((a, d) => a + IR().polyLen(d.pts, d.closed), 0);
    wrap.append(head('well', 'Irrigation', p.zones.length ? plural(p.zones.length, 'zone') + ' · ' + plural(p.sprinklers.length, 'sprinkler') + (drip ? ' · ' + drip.toFixed(0) + ' m drip' : '') : 'No zones yet'));
    const runnable = p.sprinklers.some((h) => h.zone) || p.drips.some((d) => d.zone);
    wrap.append(el('div', { class: 'actions', style: 'margin:0 0 16px' },
      el('button', { class: 'accent-btn', onclick: openDesign }, el('span', { class: 'i', html: I.sparkle }), 'Design with Claude'),
      runnable ? btn('Watch it run in 3D', () => FP.irrigation3d.watch({}), '', 'drop') : null,
      runnable ? btn('Walk through it', () => FP.irrigation3d.watch({ walk: true }), '', 'walk') : null));

    wrap.append(el('div', { class: 'sec-title' }, 'Water source'));
    if (w) wrap.append(wellFields(w));
    else wrap.append(el('p', { class: 'note', style: 'margin:0 0 6px' }, 'No well yet. The water comes from the well: place it where it is (or will be) drilled, and give the pump\'s flow and pressure. Claude can also suggest a spot.'),
      el('div', { class: 'actions', style: 'margin:0' }, btn('Place the well', () => FP.editor.setPart('well'), '', 'drop')));

    wrap.append(el('div', { class: 'sec-title', style: 'margin-top:18px' }, 'Zones'));
    if (p.zones.length) wrap.append(zoneRows((z) => { S().opts.irr.zone = z.id; A().select({ k: 'zone', id: z.id }); }));
    else wrap.append(el('p', { class: 'note', style: 'margin:0' }, 'Each zone has one valve and runs on its own, so it can only use what the well gives' + (cap ? ' (' + lpm(cap) + ')' : '') + '. Keep sprays, rotors and drip in separate zones.'));
    wrap.append(el('div', { class: 'actions', style: 'margin-top:8px' }, zoneAdders()));

    const checks = IR().checks(p);
    if (p.zones.length || p.sprinklers.length || p.drips.length) {
      wrap.append(el('div', { class: 'sec-title', style: 'margin-top:18px' }, 'Checks'));
      wrap.append(checks.length ? el('ul', { class: 'checks' }, checks.map((t) => el('li', {}, t))) : el('p', { class: 'note ok', style: 'margin:0' }, '✓ Every zone fits the well, the pipes stay clear of the house and the pool, and the lawn is covered.'));
    }
    if (p.sprinklers.length) {
      const c = IR().coverage(p), pct = (v) => (c.lawn > 0 ? Math.round((v / c.lawn) * 100) : 0) + '%';
      const kpi = (k, v, sub) => el('div', { class: 'kpi' }, el('div', { class: 'k' }, k), el('div', { class: 'v', html: v + (sub ? ' <small>' + sub + '</small>' : '') }));
      wrap.append(el('div', { class: 'kpis', style: 'margin-top:14px' },
        kpi('Lawn watered', pct(c.covered), 'of ' + c.lawn.toFixed(0) + ' m²'),
        kpi('Reached twice', pct(c.twice), 'head to head'),
        kpi('Spray on paving', c.over.toFixed(1), 'm²'),
        kpi('One full cycle', p.zones.reduce((a, z) => a + z.minutes, 0).toFixed(0), 'min')));
    }
    const rows = IR().materials(p);
    if (rows.length) {
      wrap.append(el('div', { class: 'sec-title', style: 'margin-top:18px' }, 'Materials'));
      wrap.append(el('div', { class: 'list' }, rows.map(([n, v]) => el('div', { class: 'li', style: 'cursor:default' }, el('span', { class: 'n' }, n), el('span', { class: 'a' }, v)))));
      wrap.append(el('p', { class: 'note', style: 'margin:6px 0 0' }, 'Pipe lengths follow the routes on the plan; add about 10% for bends and fittings.'));
    }
    const hedges = p.areas.filter((a) => (a.material === 'hedge' || a.material === 'mulch') && !IR().hasDrip(p, a)).length;
    const over = cap && p.zones.some((z) => IR().zoneInfo(p, z).flow > cap + 0.05);
    wrap.append(el('div', { class: 'actions', style: 'margin-top:16px' },
      hedges ? btn('Drip on hedges & beds (' + hedges + ')', () => {
        let made = [];
        A().mutate((q) => { made = IR().dripAreas(q, { beds: true, zone: S().opts.irr.zone }); });
        A().toast(made.length ? 'Added ' + plural(made.length, 'drip line') + '.' : 'Every hedge and bed already has a drip line.');
      }, '', 'drip') : null,
      p.sprinklers.length ? btn('Fit all arcs', () => A().mutate((q) => { for (const h of q.sprinklers) h.fit = true; IR().refit(q); }), '', 'sprinkler') : null,
      over ? btn('Split busy zones', () => { let n = 0; A().mutate((q) => { n = IR().splitZones(q); }); A().toast(n ? 'Added ' + plural(n, 'zone') + ' so each one fits the well.' : 'Nothing to split.'); }, '', 'group') : null,
      p.zones.length || p.sprinklers.length || p.drips.length ? btn('Clear irrigation', () => {
        A().mutate((q) => { q.zones = []; q.sprinklers = []; q.drips = []; });
        A().select(null);
        A().toast('Irrigation cleared. ⌘Z brings it back.');
      }, 'danger', 'trash') : null));
    wrap.append(el('p', { class: 'note', style: 'margin-top:14px' }, 'Everything else on the plan is faded so the zones and pipes stand out; set how much shows with Plan in the bar. Coverage shows what each sprinkler waters, Dry spots the lawn nobody reaches. Export saves this irrigation plan as a picture.'));
    return wrap;
  }

  function headPanel(h) {
    const { el, head, field, numInput, selectInput, checkInput, btn, edit } = K(), p = P(), d = CI().heads[h.kind] || CI().heads.spray;
    const z = p.zones.find((q) => q.id === h.zone);
    const refit = (q) => IR().refit(q, [h]);
    const wrap = el('div');
    wrap.append(head('sprinkler', d.label, (z ? z.name : 'No zone') + ' · ' + fm(h.r) + ' m · ' + h.arc + '°'));
    const arcs = [[90, '90° · corner'], [180, '180° · edge'], [270, '270°'], [360, '360° · full circle']];
    if (!arcs.some(([a]) => a === h.arc)) arcs.unshift([h.arc, h.arc + '°']);
    wrap.append(
      field('Type', selectInput(h.kind, Object.entries(CI().heads).map(([k, v]) => [k, v.label]), (v) => edit((q) => { const n = CI().heads[v]; h.kind = v; h.r = clamp(h.r, n.rMin, n.rMax); refit(q); }))),
      field('Zone', zoneSelect(h.zone, (v) => edit(() => { h.zone = v || null; }))),
      field('Throw', numInput(h.r, (v) => edit((q) => { h.r = clamp(v, d.rMin, d.rMax); refit(q); }), { step: 0.25, min: d.rMin, max: d.rMax })),
      el('div', { class: 'row2' },
        field('Arc', selectInput(String(h.arc), arcs, (v) => edit(() => { h.arc = +v; h.fit = false; }))),
        field('Starts at (°)', numInput(h.dir, (v) => edit(() => { h.dir = ((Math.round(v) % 360) + 360) % 360; h.fit = false; }), { step: 15, dec: 0 }))),
      checkInput('Arc follows the lawn (turns away from the house, pool and paving)', h.fit, (v) => edit((q) => { h.fit = v; if (v) refit(q); })),
      el('div', { class: 'row2' },
        field('X', numInput(h.x, (v) => edit((q) => { h.x = v; refit(q); }))),
        field('Y', numInput(h.y, (v) => edit((q) => { h.y = v; refit(q); })))),
      field('Flow', el('span', { class: 'ro' }, lpm(IR().headFlow(h)) + ' · ' + d.pr + ' mm/h')));
    wrap.append(el('div', { class: 'actions' },
      btn('Fit arc to the lawn', () => edit((q) => { h.fit = true; refit(q); }), '', 'sprinkler'),
      btn('Duplicate', () => A().duplicate(), '', 'copy'),
      btn('Delete', () => { edit((q) => M.remove(q, 'sprinkler', h.id)); A().select(null); }, 'danger', 'trash')));
    wrap.append(el('p', { class: 'note', style: 'margin-top:14px' }, 'The arc opens clockwise from its start: 0° points right (east), 90° down (south). [ and ] turn it 15° at a time. Drag the square handle to change the throw; neighbouring sprinklers should reach each other.'));
    return wrap;
  }

  function dripPanel(dl) {
    const { el, head, field, checkInput, btn, edit } = K(), p = P(), z = p.zones.find((q) => q.id === dl.zone);
    const len = IR().polyLen(dl.pts, dl.closed);
    const wrap = el('div');
    wrap.append(head('drip', 'Drip line', (z ? z.name : 'No zone') + ' · ' + fm(len) + ' m'));
    wrap.append(
      field('Zone', zoneSelect(dl.zone, (v) => edit(() => { dl.zone = v || null; }))),
      field('Length', el('span', { class: 'ro' }, fm(len) + ' m · about ' + Math.round(len / 0.33) + ' emitters')),
      field('Flow', el('span', { class: 'ro' }, lpm(IR().dripFlow(dl)) + ' · ' + CI().drip.lph + ' L/h per metre')),
      dl.pts.length > 2 ? checkInput('Closed loop', dl.closed, (v) => edit(() => { dl.closed = v; })) : null);
    wrap.append(el('div', { class: 'actions' },
      btn('Duplicate', () => A().duplicate(), '', 'copy'),
      btn('Delete', () => { edit((q) => M.remove(q, 'drip', dl.id)); A().select(null); }, 'danger', 'trash')));
    wrap.append(el('p', { class: 'note', style: 'margin-top:14px' }, 'Drag the line to move it, or a square handle to move one point. Lay it along the plants\' roots: one line down a narrow hedge, two in a wide one.'));
    return wrap;
  }

  function zonePanel(z) {
    const { el, head, field, numInput, textInput, selectInput, swatchInput, block, btn, edit } = K(), p = P();
    const i = p.zones.indexOf(z), info = IR().zoneInfo(p, z), cap = IR().capacity(p), over = cap && info.flow > cap + 0.05;
    const o = S().opts.irr;
    const wrap = el('div');
    wrap.append(head('zone', z.name, 'Valve ' + (i + 1) + ' · ' + CI().zoneKinds[z.kind].label + ' · ' + lpm(info.flow)));
    wrap.append(
      field('Name', textInput(z.name, (v) => edit(() => { z.name = v || 'Zone ' + (i + 1); }))),
      field('Type', selectInput(z.kind, Object.entries(CI().zoneKinds).map(([k, v]) => [k, v.label]), (v) => edit(() => { z.kind = v; }))),
      block('Colour', swatchInput(z.color, CI().zoneColors.map((c, k) => [c, 'Colour ' + (k + 1)]), (c) => edit(() => { if (c) z.color = c; }))),
      field('Run time', numInput(z.minutes, (v) => edit(() => { z.minutes = Math.round(clamp(v, 1, 240)); }), { step: 1, dec: 0, min: 1 })),
      el('div', { class: 'row2' },
        field('Valve x', numInput(z.valve.x, (v) => edit(() => { z.valve = { x: v, y: z.valve.y }; }))),
        field('Valve y', numInput(z.valve.y, (v) => edit(() => { z.valve = { x: z.valve.x, y: v }; })))));
    if (cap) {
      wrap.append(el('div', { class: 'flowbar' + (over ? ' over' : '') }, el('i', { style: 'width:' + Math.min(100, (info.flow / cap) * 100).toFixed(1) + '%' })),
        el('p', { class: 'note', style: 'margin:4px 0 0' + (over ? ';color:var(--danger)' : '') }, 'Uses ' + lpm(info.flow) + ' of the ' + lpm(cap) + ' the well gives one zone.' + (over ? ' Too much: split the zone, shorten throws or use smaller arcs.' : '')));
    }
    const row = (n, v) => el('div', { class: 'li', style: 'cursor:default' }, el('span', { class: 'n' }, n), el('span', { class: 'a' }, v));
    wrap.append(el('div', { class: 'list', style: 'margin-top:12px' },
      info.sprays ? row('Spray heads', String(info.sprays)) : null,
      info.rotors ? row('Rotors', String(info.rotors)) : null,
      info.drips.length ? row('Drip line', info.dripLen.toFixed(1) + ' m') : null,
      row('Water per run', info.mm.toFixed(1) + ' mm' + (z.kind === 'drip' ? ' at the roots' : ''))));
    if (info.mixed) wrap.append(el('p', { class: 'note', style: 'color:var(--warn);margin:8px 0 0' }, 'This zone mixes sprinklers that water at different rates. Move some to their own zone.'));
    wrap.append(el('div', { class: 'actions' },
      btn('Place parts in this zone', () => { o.zone = z.id; FP.editor.setPart(z.kind === 'drip' ? 'drip' : z.kind); }, '', z.kind === 'drip' ? 'drip' : 'sprinkler'),
      info.heads.length + info.drips.length ? btn('Run in 3D', () => FP.irrigation3d.watch({ zone: z.id }), '', 'drop') : null,
      info.heads.length + info.drips.length ? btn('Walk in this zone', () => FP.irrigation3d.watch({ zone: z.id, walk: true }), '', 'walk') : null,
      info.heads.length + info.drips.length > 1 ? btn('Select its parts', () => A().selectMany(info.heads.map((h) => ({ k: 'sprinkler', id: h.id })).concat(info.drips.map((d) => ({ k: 'drip', id: d.id })))), '', 'group') : null,
      btn('Delete zone', () => {
        const n = info.heads.length + info.drips.length;
        edit((q) => M.remove(q, 'zone', z.id));
        A().select(null);
        A().toast(z.name + ' deleted' + (n ? ' with its ' + plural(n, 'part') : '') + '. ⌘Z brings it back.');
      }, 'danger', 'trash')));
    wrap.append(el('p', { class: 'note', style: 'margin-top:14px' }, 'Drag the numbered valve on the plan to move it; the pipes follow. Valves usually share one valve box near the well or the house.'));
    return wrap;
  }

  // Flow and pressure of a well, shown in the overview and when the well is selected.
  function wellFields(w) {
    const { el, field, numInput, checkInput, edit } = K(), p = P(), use = CI().use;
    const box = el('div');
    box.append(el('div', { class: 'row2' },
      field('Flow (L/min)', numInput(w.flow, (v) => edit(() => { w.flow = clamp(v, 5, 2000); }), { step: 5, dec: 0, min: 5 })),
      field('Pressure (bar)', numInput(w.pressure, (v) => edit(() => { w.pressure = clamp(v, 0.5, 10); }), { step: 0.1, dec: 1, min: 0.5 }))));
    if (p.items.filter(IR().isWell).length > 1) box.append(checkInput('This well feeds the irrigation', IR().well(p) === w, (v) => edit((q) => { if (v) q.settings.wellId = w.id; })));
    box.append(el('p', { class: 'note', style: 'margin:0' }, 'One zone may use up to ' + lpm(w.flow * use) + ' (' + Math.round(use * 100) + '% of the pump). Ask the well driller for the pump\'s flow and pressure: 3 m³/h is 50 L/min.'));
    return box;
  }

  // "Add drip line" on a hedge or bed in the normal inspector.
  function dripButton(a) {
    return K().btn('Add drip line', () => {
      let made = null;
      A().mutate((q) => {
        const area = M.find(q, 'area', a.id);
        if (!area) return;
        const z = q.zones.find((x) => x.kind === 'drip') || IR().addZone(q, 'drip', area.material === 'hedge' ? 'Hedges' : 'Beds');
        made = Object.assign({ id: M.uid('d'), zone: z.id }, IR().dripFor(area));
        q.drips.push(made);
      });
      if (!made) return;
      A().setTool('irrigation');
      S().opts.irr.zone = made.zone;
      A().select({ k: 'drip', id: made.id });
      A().toast('Drip line added. Its pipe runs from the zone\'s valve.');
    }, '', 'drip');
  }

  // Several sprinklers or drip lines selected: move them all to one zone.
  function multiZone(refs) {
    const { field, edit } = K(), p = P();
    const parts = refs.filter((r) => r.k === 'sprinkler' || r.k === 'drip').map((r) => M.find(p, r.k, r.id)).filter(Boolean);
    const zs = new Set(parts.map((e) => e.zone));
    return field('Zone', zoneSelect(zs.size === 1 ? [...zs][0] : '', (v) => edit(() => { for (const e of parts) e.zone = v || null; })));
  }

  /* ---------- Design with Claude ---------- */
  function openDesign() {
    const st = S();
    if (st.preview) { A().toast('Apply or discard the current suggestion first.'); return; }
    const { el, field, numInput, choice, runJob, statusPill, modelPicker, openModal } = K();
    const p = P(), w = IR().well(p);
    const hedges = p.areas.filter((a) => a.material === 'hedge').length, beds = p.areas.filter((a) => a.material === 'mulch').length;
    const has = p.zones.length + p.sprinklers.length + p.drips.length > 0;
    const o = st.irrOpts = Object.assign({ hedges: true, beds: true, trees: false, split: true, wishes: '' }, st.irrOpts || {});
    o.replace = o.replace === undefined ? true : o.replace;
    const spec = { flow: w ? w.flow : CI().well.flow, pressure: w ? w.pressure : CI().well.pressure };
    const err = el('div', { class: 'err-box', hidden: true });
    const pill = el('span', { class: 'pill' }, 'Checking Claude Code…');
    const go = el('button', { class: 'accent-btn' }, el('span', { class: 'i', html: I.sparkle }), 'Design it');
    const cancel = el('button', { class: 'btn' }, 'Close');
    const foot = el('span', { class: 'grow' }, 'Nothing changes until you apply the suggestion.');
    const ui = { go, err, foot, cancel, running: false, busyLabel: 'Designing…' };
    const wishes = el('textarea', { rows: 3, oninput: (e) => { o.wishes = e.target.value; }, placeholder: 'Optional. For example: the valve box next to the garage, the front lawn on its own zone, no sprinklers near the pool, water early in the morning.' });
    wishes.value = o.wishes;
    const capNote = el('p', { class: 'note', style: 'margin:0' });
    const showCap = () => { capNote.textContent = 'Each zone may use up to ' + lpm(spec.flow * CI().use) + '; more zones are added where the garden needs more.'; };
    showCap();
    const body = el('div', { class: 'body' },
      el('p', { class: 'note', style: 'margin:0 0 12px' }, 'Claude lays out zones, valves, sprinklers and drip lines around your lawn, house, pool and paving. The app then routes every pipe from the well, turns each sprinkler\'s arc away from walls and paving, and checks each zone against what the well gives. You preview the result before applying it.'),
      el('div', { class: 'sec-title' }, 'Water source'),
      w ? el('p', { class: 'note', style: 'margin:0 0 8px' }, 'Water well at ' + fm(w.x) + ', ' + fm(w.y) + ' m.')
        : el('p', { class: 'note', style: 'margin:0 0 8px;color:var(--warn)' }, 'There is no well on the plan yet, so Claude will suggest where to drill it. To choose the spot yourself, close this and use Irrigation → Water well.'),
      el('div', { class: 'row2' },
        field('Pump flow (L/min)', numInput(spec.flow, (v) => { spec.flow = clamp(v, 5, 2000); showCap(); }, { step: 5, dec: 0, min: 5 })),
        field('Pressure (bar)', numInput(spec.pressure, (v) => { spec.pressure = clamp(v, 0.5, 10); }, { step: 0.1, dec: 1, min: 0.5 }))),
      capNote,
      el('div', { class: 'sec-title', style: 'margin-top:14px' }, 'What to water'),
      el('p', { class: 'note', style: 'margin:0 0 6px' }, 'The lawn always gets sprays or rotors. Undrawn ground counts as lawn; the house, pool and paving stay dry.'),
      choice(o, 'hedges', 'Drip line on hedges (living fences)', hedges ? plural(hedges, 'hedge') + ' drawn; rows of shrubs count too' : 'No hedge drawn yet; rows of shrubs or conifers count as a hedge'),
      choice(o, 'beds', 'Drip line in garden beds', beds ? plural(beds, 'bed') + ' drawn' : 'No garden bed drawn yet'),
      choice(o, 'trees', 'Drip rings around trees and shrubs', 'Trees standing outside the lawn'),
      choice(o, 'split', 'Split zones the well cannot supply', 'The app adds zones until each one fits'),
      has ? choice(o, 'replace', 'Replace the current irrigation', 'Off keeps what is there and adds what is missing') : null,
      el('div', { class: 'sec-title', style: 'margin-top:14px' }, 'Wishes'), wishes,
      modelPicker(), err);
    const modal = el('div', { class: 'modal', role: 'dialog', 'aria-label': 'Design irrigation with Claude' },
      el('header', {}, el('span', { class: 'i', html: I.drop, style: 'color:var(--accent)' }), el('h2', {}, 'Design irrigation'), pill),
      body, el('footer', {}, foot, cancel, go));
    openModal(modal, () => ui.running);
    statusPill(pill, go, err);
    cancel.onclick = () => { if (ui.running) window.api.claudeCancel(); else FP.panels.closeModal(); };
    go.onclick = async () => {
      const opts = Object.assign({}, o, spec, { replace: has ? o.replace : true });
      const res = await runJob(FP.claude.buildIrrigationRequest(P(), opts), ui);
      if (!res) return;
      let r;
      try { r = FP.claude.irrigationProposal(P(), res.data, opts); } catch (e) { err.hidden = false; err.textContent = 'Claude\'s answer could not be used: ' + (e && e.message || e); return; }
      if (!r.counts.zones && !r.counts.heads && !r.counts.drips) { err.hidden = false; err.textContent = 'Claude did not place any sprinklers or drip lines. Try again, or add a wish that says what to water.'; return; }
      FP.panels.closeModal();
      if (S().tool !== 'irrigation') A().setTool('irrigation');
      const c = r.counts, bits = [plural(c.zones, 'zone'), plural(c.heads, 'sprinkler')];
      if (c.dripLen) bits.push(c.dripLen.toFixed(0) + ' m of drip line');
      let sum = (res.data.summary ? res.data.summary.trim() + ' ' : '') + 'In all: ' + bits.join(', ') + '.';
      if (c.well) sum += ' Suggests drilling the well at ' + fm(c.well.x) + ', ' + fm(c.well.y) + ' m.';
      if (c.split) sum += ' Added ' + plural(c.split, 'zone') + ' so each one fits the well.';
      if (c.moved) sum += ' Nudged ' + plural(c.moved, 'sprinkler') + ' onto the lawn.';
      if (c.skipped) sum += ' Left out ' + plural(c.skipped, 'part') + ' that fell on paving, a building or the pool.';
      if (res.data.notes) sum += ' ' + res.data.notes.trim();
      A().propose(r.project, sum, 'Irrigation design');
    };
  }

  FP.irrigationPanel = { bar, drawer, sync, inspector, wellFields, dripButton, multiZone, openDesign };
})();
