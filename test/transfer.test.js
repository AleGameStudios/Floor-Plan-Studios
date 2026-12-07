// Round-trip tests for .fpstudio design files: export on one computer, import on another, same design.
// Run with: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// The renderer scripts are plain browser scripts on window.FP; load the data-only ones into a sandbox.
function loadFP() {
  const sandbox = { console, crypto: globalThis.crypto, TextEncoder, Math, JSON, Date };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of ['catalog.js', 'geom.js', 'model.js', 'irrigation.js', 'framing.js', 'electrical.js', 'plumbing.js', 'sample.js', 'transfer.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8'), sandbox, { filename: f });
  }
  return sandbox.FP;
}

const FP = loadFP();
const T = FP.transfer;
const plain = (o) => JSON.parse(JSON.stringify(o));
const exportText = async (project, opts) => JSON.stringify(await T.pack(project, opts), null, 1);

test('normalize is idempotent on the sample house', () => {
  const once = FP.model.normalize(FP.sample());
  const twice = FP.model.normalize(plain(once));
  assert.equal(T.stable(twice), T.stable(once));
});

test('sample house survives export and import exactly', async () => {
  const project = FP.model.normalize(FP.sample());
  const r = await T.unpack(await exportText(project, { appVersion: '0.1.0' }));
  assert.equal(r.kind, 'fpstudio');
  assert.equal(r.verified, true);
  assert.equal(r.exact, true);
  assert.deepEqual(plain(r.project), plain(project));
});

test('a design using every list, groups, an irregular lot and custom settings survives exactly', async () => {
  const p = FP.model.normalize(FP.sample());
  p.lot.pts = [{ x: 0, y: 0 }, { x: 32.5, y: 1.2 }, { x: 30, y: 41 }, { x: -0, y: 38.75 }];
  p.settings.wallH = 2.85;
  p.settings.roof.type = 'gable';
  p.settings.roof.color = '#884422';
  const ids = (k) => p[k].slice(0, 2).map((e) => ({ k: Object.keys(FP.model.LISTS).find((s) => FP.model.LISTS[s] === k), id: e.id }));
  p.groups = [{ id: 'grp_test', name: 'Front', members: ids('items').concat(ids('plants')) }];
  const project = FP.model.normalize(p);
  const r = await T.unpack(await exportText(project));
  assert.equal(r.exact, true);
  assert.deepEqual(plain(r.project), plain(project));
  assert.equal(r.project.groups.length, project.groups.length);
});

test('view settings travel with the design', async () => {
  const project = FP.model.normalize(FP.sample());
  const view = { 'fp.time': '17.5', 'fp.lens': 'normal', 'fp.detail': '2', 'fp.look': '3' };
  const r = await T.unpack(await exportText(project, { view }));
  assert.deepEqual(plain(r.view), { 'fp.time': '17.5', 'fp.lens': 'normal', 'fp.detail': '2' });
});

test('a damaged or edited file is refused', async () => {
  const project = FP.model.normalize(FP.sample());
  const pkg = JSON.parse(await exportText(project));
  pkg.project.walls[0].x1 += 0.01;
  await assert.rejects(T.unpack(JSON.stringify(pkg)), /damaged or was edited/);
});

test('a file from a newer format version is refused with a clear message', async () => {
  const project = FP.model.normalize(FP.sample());
  const pkg = JSON.parse(await exportText(project, { appVersion: '9.0.0' }));
  pkg.formatVersion = T.VERSION + 1;
  await assert.rejects(T.unpack(JSON.stringify(pkg)), /newer Floorplan Studio \(9\.0\.0\)/);
});

test('older .fplan and .fpdesign files still import', async () => {
  const project = FP.model.normalize(FP.sample());
  const a = await T.unpack(JSON.stringify(project));
  assert.equal(a.kind, 'fplan');
  assert.equal(a.exact, true);
  const b = await T.unpack(JSON.stringify({ kind: 'floorplan-design', version: 1, meta: {}, project }));
  assert.equal(b.kind, 'fpdesign');
  assert.equal(b.exact, true);
});

test('files that are not designs are refused', async () => {
  await assert.rejects(T.unpack('not json'), /not valid JSON/);
  await assert.rejects(T.unpack('{"hello":1}'), /not a Floorplan Studio design/);
});
