// Design files for moving a design to another computer (.fpstudio).
//
// One JSON file holds the whole design exactly as it is stored: walls, openings, rooms, surfaces, plants, fences,
// gates, furniture, irrigation, framing, electrical, plumbing, groups, lot shape, style, roof and every setting.
// Nothing is regenerated on import and Claude is never involved: the importing app runs the same normalize()
// it runs on every load and checks that the result is identical to what was exported.
//
//   {
//     "format": "floorplan-studio-design", "formatVersion": 1,
//     "app": { "name": "Floorplan Studio", "version": "0.1.0" },
//     "exportedAt": "2026-12-06T21:00:00.000Z",
//     "name": "My house",
//     "summary": { "walls": 24, "rooms": 9, ... },   // for people reading the file; ignored on import
//     "view": { "fp.time": "14.75", ... },             // 3D look (sun, detail, lens, eye height); optional
//     "checksum": "sha256-<hex of JSON.stringify(project)>",
//     "project": { ... }                               // the design itself
//   }
//
// The checksum is over the compact JSON of "project", so indenting or re-wrapping the file does not matter, but any
// change to the design data (a damaged download, a hand edit) is caught before anything is imported.
window.FP = window.FP || {};

(function () {
  const FORMAT = 'floorplan-studio-design';
  const VERSION = 1;
  const EXT = 'fpstudio';
  // View preferences that change how the plan looks in 3D. Input preferences (mouse speed, walking pace, wheel)
  // belong to the computer and its mouse, so they are not carried over.
  const VIEW_KEYS = ['fp.time', 'fp.detail', 'fp.lens', 'fp.fovw', 'fp.fov', 'fp.feel', 'fp.straight', 'fp.height'];

  const clone = (o) => JSON.parse(JSON.stringify(o));

  // Same data, same string, whatever order the keys were written in.
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
    }
    return JSON.stringify(v);
  }

  async function checksum(text) {
    const subtle = globalThis.crypto && globalThis.crypto.subtle;
    if (!subtle) return null;
    const buf = await subtle.digest('SHA-256', new TextEncoder().encode(text));
    return 'sha256-' + Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function summary(p) {
    const out = {};
    for (const k of Object.values(FP.model.LISTS)) if (p[k] && p[k].length) out[k] = p[k].length;
    if (p.groups && p.groups.length) out.groups = p.groups.length;
    try { const s = FP.model.stats(p); out.indoorM2 = +(+s.indoor).toFixed(2); out.coveredM2 = +(+s.covered).toFixed(2); } catch (e) { /* stats are informative only */ }
    out.lotM2 = +FP.model.lotArea(p).toFixed(2);
    return out;
  }

  function readView(storage) {
    const v = {};
    for (const k of VIEW_KEYS) {
      let x = null;
      try { x = storage.getItem(k); } catch (e) { x = null; }
      if (x != null && x !== '') v[k] = String(x);
    }
    return Object.keys(v).length ? v : null;
  }

  // project: the design as stored (already normalized). opts: { appVersion, view }
  async function pack(project, opts) {
    opts = opts || {};
    const p = clone(project);
    return {
      format: FORMAT,
      formatVersion: VERSION,
      app: { name: 'Floorplan Studio', version: opts.appVersion || null },
      exportedAt: new Date().toISOString(),
      name: p.name,
      summary: summary(p),
      view: opts.view || null,
      checksum: await checksum(JSON.stringify(p)),
      project: p
    };
  }

  function fail(msg) { const e = new Error(msg); e.userFacing = true; throw e; }

  // Reads a .fpstudio file, or an older .fplan / .fpdesign. Returns
  //   { project, view, name, kind, exact, verified, appVersion }
  // exact: normalizing the design on this computer changed nothing, so it rebuilds identically.
  // verified: the checksum matched (only .fpstudio files carry one).
  async function unpack(text) {
    let data;
    try { data = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { fail('That file is not a Floorplan Studio design (it is not valid JSON).'); }
    if (!data || typeof data !== 'object') fail('That file is not a Floorplan Studio design.');

    let project, kind, view = null, verified = false, appVersion = null;
    if (data.format === FORMAT) {
      kind = 'fpstudio';
      if (!(data.formatVersion >= 1)) fail('This design file has no format version, so it cannot be read safely.');
      if (data.formatVersion > VERSION) {
        fail('This design was exported by a newer Floorplan Studio' + (data.app && data.app.version ? ' (' + data.app.version + ')' : '') + '. Update the app on this computer, then import it again.');
      }
      project = data.project;
      if (!project || typeof project !== 'object' || !Array.isArray(project.walls)) fail('This design file has no design inside it.');
      if (data.checksum) {
        const got = await checksum(JSON.stringify(project));
        if (got && got !== data.checksum) fail('This design file is damaged or was edited after it was exported, so it was not imported. Export it again on the other computer.');
        verified = !!got;
      }
      if (data.view && typeof data.view === 'object') {
        view = {};
        for (const k of VIEW_KEYS) {
          const val = data.view[k];
          const ok = k === 'fp.lens' ? /^(wide|normal)$/.test(String(val)) : val != null && val !== '' && isFinite(+val);
          if (ok) view[k] = String(val);
        }
        if (!Object.keys(view).length) view = null;
      }
      appVersion = data.app && data.app.version || null;
    } else if (data.kind === 'floorplan-design' && data.project && Array.isArray(data.project.walls)) {
      kind = 'fpdesign'; project = data.project;
    } else if (Array.isArray(data.walls)) {
      kind = 'fplan'; project = data;
    } else {
      fail('That file is not a Floorplan Studio design.');
    }

    const original = stable(project);
    const rebuilt = FP.model.normalize(clone(project));
    return { project: rebuilt, view, name: rebuilt.name, kind, exact: stable(rebuilt) === original, verified, appVersion };
  }

  FP.transfer = { FORMAT, VERSION, EXT, VIEW_KEYS, pack, unpack, readView, checksum, stable };
})();
