// Floorplan Studio: Electron main process.
// Owns windows, menus, file dialogs and the bridge to the local Claude Code CLI.
const { app, BrowserWindow, ipcMain, dialog, Menu, nativeTheme, shell, safeStorage, net } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile } = require('child_process');
const { createCloud, readConfig } = require('./cloud');

let win = null;
let dirty = false;
let claudeChild = null;

/* ---------- settings ---------- */
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch (e) { return {}; }
}
function writeSettings(s) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2));
}

/* ---------- window + menu ---------- */
function send(cmd) { if (win) win.webContents.send('menu', cmd); }

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Home', accelerator: 'Shift+CmdOrCtrl+H', click: () => send('home') },
        { label: 'New Design…', accelerator: 'CmdOrCtrl+N', click: () => send('new') },
        { label: 'Open Sample House', click: () => send('sample') },
        { label: 'Open File…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
        { label: 'Import Design File…', accelerator: 'Shift+CmdOrCtrl+O', click: () => send('importDesign') },
        { type: 'separator' },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
        { label: 'Export Copy As .fplan…', accelerator: 'Shift+CmdOrCtrl+S', click: () => send('saveAs') },
        { label: 'Export Design File (.fpstudio)…', accelerator: 'Shift+CmdOrCtrl+E', click: () => send('exportDesign') },
        { type: 'separator' },
        { label: 'Export Render as PNG…', accelerator: 'CmdOrCtrl+E', click: () => send('exportPng') },
        { label: 'Export Render as SVG…', click: () => send('exportSvg') },
        ...(isMac ? [] : [{ type: 'separator' }, { role: 'quit' }])
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: () => send('undo') },
        { label: 'Redo', accelerator: 'Shift+CmdOrCtrl+Z', click: () => send('redo') },
        { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' },
        { label: 'Duplicate', accelerator: 'CmdOrCtrl+D', click: () => send('duplicate') },
        { type: 'separator' },
        { label: 'Select all', accelerator: 'CmdOrCtrl+A', click: () => send('selectAll') },
        { label: 'Group', accelerator: 'CmdOrCtrl+G', click: () => send('group') },
        { label: 'Ungroup', accelerator: 'Shift+CmdOrCtrl+G', click: () => send('ungroup') }
      ]
    },
    {
      label: 'View',
      submenu: [
        { label: 'Plan View', accelerator: 'CmdOrCtrl+1', click: () => send('viewPlan') },
        { label: 'Render View', accelerator: 'CmdOrCtrl+2', click: () => send('viewRender') },
        { label: '3D View', accelerator: 'CmdOrCtrl+3', click: () => send('view3d') },
        { label: 'Walk Through (First Person)', accelerator: 'CmdOrCtrl+4', click: () => send('walk') },
        { label: 'Zoom to Fit', accelerator: 'CmdOrCtrl+0', click: () => send('zoomFit') },
        { type: 'separator' },
        { role: 'reload' }, { role: 'toggleDevTools' }, { role: 'togglefullscreen' }
      ]
    },
    { role: 'windowMenu' }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 940, minWidth: 1024, minHeight: 640,
    title: 'Floorplan Studio',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#111315' : '#f4f5f7',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    // Linux takes the window icon from here (Windows and macOS read it from the installed app).
    ...(process.platform === 'linux' ? { icon: path.join(__dirname, 'build', 'icon.png') } : {}),
    trafficLightPosition: { x: 16, y: 17 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.on('close', (e) => {
    if (!dirty) return;
    const r = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Discard changes', 'Cancel'], defaultId: 1, cancelId: 1,
      message: 'This project has unsaved changes.', detail: 'Closing the window discards them.'
    });
    if (r !== 0) e.preventDefault();
  });
  win.on('closed', () => { win = null; });
}

/* ---------- bundled designs, settings and preferences ---------- */
// my-data/ (in the project; resources/my-data in an installed app) carries designs, settings and view
// preferences to another computer. Each new bundle (my-data/bundle.json "stamp") is imported once: designs
// that are missing here, or older here than in the bundle, are copied in; nothing newer is overwritten.
const bundleDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'my-data') : path.join(__dirname, 'my-data'));
function readJson(f, fallback) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return fallback; } }
function importBundledData() {
  const dir = bundleDir(), info = readJson(path.join(dir, 'bundle.json'), null);
  if (!info || !info.stamp) return;
  const marker = path.join(app.getPath('userData'), 'imported-bundle.txt');
  try { if (fs.readFileSync(marker, 'utf8') === String(info.stamp)) return; } catch (e) { /* first import */ }
  const src = path.join(dir, 'designs');
  fs.mkdirSync(designsDir(), { recursive: true });
  for (const f of fs.existsSync(src) ? fs.readdirSync(src).filter((n) => n.endsWith('.fpdesign')) : []) {
    const theirs = readJson(path.join(src, f), null), mine = readJson(path.join(designsDir(), f), null);
    if (!theirs || !theirs.meta) continue;
    if (!mine || !mine.meta || (mine.meta.updatedAt || 0) < (theirs.meta.updatedAt || 0)) fs.copyFileSync(path.join(src, f), path.join(designsDir(), f));
  }
  // settings already chosen on this computer win over the bundled ones
  writeSettings(Object.assign({}, readJson(path.join(dir, 'settings.json'), {}), readSettings()));
  fs.writeFileSync(marker, String(info.stamp));
}
// The preload asks once, before the page runs, for preferences it hasn't applied yet.
ipcMain.on('prefs:bundled', (e) => {
  const info = readJson(path.join(bundleDir(), 'bundle.json'), null);
  e.returnValue = info && info.stamp ? { stamp: String(info.stamp), prefs: readJson(path.join(bundleDir(), 'preferences.json'), {}) } : null;
});

app.whenReady().then(() => {
  try { importBundledData(); } catch (e) { console.error('Could not import bundled designs:', e); }
  initProfiles();
  buildMenu();
  createWindow();
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

/* ---------- files ---------- */
const PROJECT_FILTERS = [{ name: 'Floorplan project', extensions: ['fplan', 'json'] }];

ipcMain.on('app:dirty', (_e, d) => { dirty = !!d; if (win) win.setDocumentEdited(dirty); });
ipcMain.on('app:title', (_e, t) => { if (win) win.setTitle(String(t)); });
ipcMain.on('app:theme', (_e, t) => { nativeTheme.themeSource = ['light', 'dark'].includes(t) ? t : 'system'; });

ipcMain.handle('file:open', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: PROJECT_FILTERS });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0];
  return { path: p, content: fs.readFileSync(p, 'utf8') };
});

async function saveAs(content, name) {
  const r = await dialog.showSaveDialog(win, {
    defaultPath: (name || 'My house').replace(/[\\/:*?"<>|]/g, '-') + '.fplan', filters: PROJECT_FILTERS
  });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, content);
  return r.filePath;
}
ipcMain.handle('file:save', async (_e, p, content, name) => {
  if (!p) return saveAs(content, name);
  fs.writeFileSync(p, content);
  return p;
});
ipcMain.handle('file:saveAs', (_e, content, name) => saveAs(content, name));

// Design files (.fpstudio): one file that rebuilds a design exactly on another computer (src/transfer.js).
// Both sides only ever use paths the person picked in a system dialog.
const DESIGN_EXT = 'fpstudio';
const MAX_IMPORT_BYTES = 64 * 1024 * 1024;
ipcMain.handle('file:exportDesign', async (_e, content, name) => {
  if (typeof content !== 'string') return null;
  const r = await dialog.showSaveDialog(win, {
    title: 'Export design file',
    defaultPath: path.join(app.getPath('documents'), String(name || 'My house').replace(/[\\/:*?"<>|]/g, '-') + '.' + DESIGN_EXT),
    filters: [{ name: 'Floorplan Studio design', extensions: [DESIGN_EXT] }]
  });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, content);
  return r.filePath;
});
ipcMain.handle('file:importDesign', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Import design file', properties: ['openFile'],
    filters: [{ name: 'Floorplan Studio designs', extensions: [DESIGN_EXT, 'fplan', 'fpdesign', 'json'] }]
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0];
  if (fs.statSync(p).size > MAX_IMPORT_BYTES) return { path: p, error: 'That file is too large to be a design (over 64 MB).' };
  return { path: p, content: fs.readFileSync(p, 'utf8') };
});
ipcMain.handle('app:version', () => app.getVersion());

ipcMain.handle('file:exportPng', async (_e, dataUrl, name) => {
  const r = await dialog.showSaveDialog(win, {
    defaultPath: (name || 'render') + '.png', filters: [{ name: 'PNG image', extensions: ['png'] }]
  });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, Buffer.from(String(dataUrl).split(',')[1], 'base64'));
  return r.filePath;
});
ipcMain.handle('file:exportSvg', async (_e, svg, name) => {
  const r = await dialog.showSaveDialog(win, {
    defaultPath: (name || 'render') + '.svg', filters: [{ name: 'SVG image', extensions: ['svg'] }]
  });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, svg);
  return r.filePath;
});

/* ---------- design library: every design autosaves here ---------- */
// Signed out (the Guest profile), designs are files in the app's data folder. Signed in with Google, they belong
// to that account and live in Firebase, with a copy on this computer (cloud.js).
const designsDir = () => path.join(app.getPath('userData'), 'designs');
function designFile(id) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(id))) throw new Error('Invalid design id');
  return path.join(designsDir(), id + '.fpdesign');
}
function guestList() {
  let files = [];
  try { files = fs.readdirSync(designsDir()).filter((f) => f.endsWith('.fpdesign')); } catch (e) { return []; }
  const out = [];
  for (const f of files) {
    try {
      const d = JSON.parse(fs.readFileSync(path.join(designsDir(), f), 'utf8'));
      if (d && d.meta && d.meta.id) out.push(d.meta);
    } catch (e) { /* skip unreadable file */ }
  }
  return out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
function guestLoad(id) {
  try { return JSON.parse(fs.readFileSync(designFile(id), 'utf8')); } catch (e) { return null; }
}
function guestSave(id, payload) {
  fs.mkdirSync(designsDir(), { recursive: true });
  const f = designFile(id), tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(payload));
  fs.renameSync(tmp, f);
  return true;
}

let cloud = null;
const signedIn = () => !!(cloud && cloud.user());
function initProfiles() {
  // firebase.config.json next to the app (bundled into installers), or dropped into the app's data folder
  const config = readConfig([process.env.FP_FIREBASE_CONFIG, path.join(app.getPath('userData'), 'firebase.config.json'), path.join(__dirname, 'firebase.config.json')]);
  cloud = createCloud({
    config, dir: app.getPath('userData'),
    fetch: (url, init) => net.fetch(url, init), // Chromium's network stack: honours the system proxy
    openExternal: (url) => shell.openExternal(url),
    safeStorage, trash: (f) => shell.trashItem(f),
    focus: () => { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); if (process.platform === 'darwin') app.focus({ steal: true }); },
    onUser: (user, why) => { if (win) win.webContents.send('profile:changed', { user, why }); },
    onSync: (st) => { if (win) win.webContents.send('profile:sync', st); }
  });
}

ipcMain.handle('designs:list', () => (signedIn() ? cloud.list() : guestList()));
ipcMain.handle('designs:load', (_e, id) => (signedIn() ? cloud.load(id) : guestLoad(id)));
// The page says which profile a save is for ('guest' or an account id), so a save sent just as the profile
// changes still lands in the profile it came from, never in the one just switched to.
ipcMain.handle('designs:save', (_e, id, payload, profile) => {
  const to = profile == null ? (cloud ? cloud.activeKey() : 'guest') : String(profile);
  if (to === 'guest') return guestSave(id, payload);
  if (!cloud || !cloud.knows(to)) throw new Error('Unknown profile');
  return cloud.save(to, id, payload);
});
// Deleting moves the file to the Trash, so it can be recovered.
ipcMain.handle('designs:delete', async (_e, id) => {
  if (signedIn()) return cloud.remove(id);
  try { await shell.trashItem(designFile(id)); return true; } catch (e) { return false; }
});

ipcMain.handle('profile:status', () => ({ configured: !!(cloud && cloud.configured()), user: cloud ? cloud.user() : null, sync: cloud ? cloud.status() : { pending: 0, error: null } }));
ipcMain.handle('profile:signIn', () => cloud.signIn().then((user) => ({ ok: true, user }), (e) => ({ ok: false, error: e.message })));
ipcMain.handle('profile:cancel', () => { cloud.cancelSignIn(); return true; });
ipcMain.handle('profile:signOut', () => { cloud.signOut(); return true; });
ipcMain.handle('profile:guestList', () => guestList());
ipcMain.handle('profile:copyFromGuest', (_e, ids) => (signedIn() ? cloud.copyIn(Array.isArray(ids) ? ids : [], guestLoad) : 0));

ipcMain.handle('settings:get', () => readSettings());
ipcMain.handle('settings:set', (_e, patch) => {
  const s = Object.assign(readSettings(), patch || {});
  writeSettings(s);
  return s;
});

/* ---------- Claude Code CLI bridge ---------- */
const isWin = process.platform === 'win32';
// Apps opened from Finder or a Linux app menu get a minimal PATH, so borrow the login shell's PATH once.
// Windows apps already get the full user PATH.
let shellPath = null;
function loginShellPath() {
  if (shellPath) return Promise.resolve(shellPath);
  if (isWin) return Promise.resolve((shellPath = process.env.PATH || ''));
  return new Promise((resolve) => {
    const sh = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
    execFile(sh, ['-ilc', 'printf "__P__%s__E__" "$PATH"'], { timeout: 8000 }, (_err, out) => {
      const m = /__P__(.*)__E__/.exec(out || '');
      shellPath = (m ? m[1] : '') || process.env.PATH || '';
      resolve(shellPath);
    });
  });
}
function isExec(p) {
  try { if (!isWin) fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch (e) { return false; }
}
async function resolveClaude() {
  const s = readSettings();
  const home = os.homedir();
  const candidates = [s.claudePath].concat(isWin
    ? [path.join(home, '.local', 'bin', 'claude.exe'), path.join(process.env.APPDATA || '', 'npm', 'claude.cmd')]
    : [path.join(home, '.local/bin/claude'), path.join(home, '.claude/local/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude', '/usr/bin/claude']
  ).filter(Boolean);
  for (const c of candidates) if (isExec(c)) return c;
  const p = await loginShellPath();
  for (const dir of p.split(path.delimiter)) {
    for (const name of isWin ? ['claude.exe', 'claude.cmd'] : ['claude']) {
      const c = path.join(dir, name);
      if (dir && isExec(c)) return c;
    }
  }
  return null;
}
// How to start the CLI. An npm install on Windows is a .cmd shim, and Node refuses to start .cmd/.bat files
// without a shell (spawn EINVAL), where shell quoting would also mangle the JSON arguments. So read the shim,
// find what it really launches (a native claude.exe in newer installs, a cli.js in older ones) and start that.
function claudeCommand(bin) {
  if (isWin && /\.(cmd|bat)$/i.test(bin)) {
    const dir = path.dirname(bin);
    let text = '';
    try { text = fs.readFileSync(bin, 'utf8'); } catch (e) { /* unreadable shim: fall back to guesses below */ }
    const targets = [];
    const re = /%dp0%\\([^"\r\n]+?\.(?:exe|js))"/ig;
    let m;
    while ((m = re.exec(text))) if (!/(^|\\)node\.exe$/i.test(m[1])) targets.push(path.join(dir, m[1]));
    const pkg = path.join(dir, 'node_modules', '@anthropic-ai', 'claude-code');
    targets.push(path.join(pkg, 'bin', 'claude.exe'), path.join(pkg, 'cli.js'));
    for (const t of targets) {
      if (!fs.existsSync(t)) continue;
      if (/\.exe$/i.test(t)) return { file: t, pre: [], env: {} };
      return { file: process.execPath, pre: [t], env: { ELECTRON_RUN_AS_NODE: '1' } };
    }
  }
  return { file: bin, pre: [], env: {} };
}

// Subscription only: strip every variable that would make the CLI bill an API key,
// a custom endpoint or a cloud provider instead of the signed-in Claude account.
const BILLED_ENV = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY'
];
function childEnv(PATH) {
  const env = Object.assign({}, process.env, { PATH: PATH || process.env.PATH });
  for (const k of BILLED_ENV) delete env[k];
  return env;
}

function runProcess(bin, args, input, timeoutMs) {
  return loginShellPath().then((PATH) => new Promise((resolve) => {
    const cmd = claudeCommand(bin);
    let child;
    try {
      child = spawn(cmd.file, cmd.pre.concat(args), { cwd: os.tmpdir(), env: Object.assign(childEnv(PATH), cmd.env), windowsHide: true });
    } catch (e) {
      resolve({ code: -1, out: '', err: 'Could not start Claude Code (' + cmd.file + '): ' + e.message + '. Set its full path to claude.exe in Settings, or reinstall Claude Code.' });
      return;
    }
    claudeChild = child;
    let out = '', err = '', done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); claudeChild = null; resolve(r); };
    const timer = setTimeout(() => { child.kill('SIGTERM'); finish({ code: -1, out, err: 'Timed out after ' + Math.round(timeoutMs / 1000) + ' s.' }); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => finish({ code: -1, out, err: e.message }));
    child.on('close', (code, signal) => finish({ code, out, err: signal === 'SIGTERM' && !err ? 'Cancelled.' : err }));
    if (input != null) { child.stdin.write(input); }
    child.stdin.end();
  }));
}

// Ask the CLI how it is signed in, with the same stripped environment the requests use.
// Only a claude.ai subscription login is allowed, so requests count against the plan
// instead of being billed per token.
async function subscriptionCheck(bin) {
  const r = await runProcess(bin, ['auth', 'status'], null, 20000);
  let s = null;
  try { s = JSON.parse(r.out); } catch (e) { /* older CLI or not signed in */ }
  if (!s || !s.loggedIn) {
    return { ok: false, error: 'Claude Code is not signed in. Open a terminal (Terminal on Mac, PowerShell on Windows, any terminal on Linux), run "claude auth login", and sign in with your Claude account.' };
  }
  if (s.authMethod !== 'claude.ai' || !s.subscriptionType) {
    return { ok: false, error: 'Claude Code is signed in with ' + (s.authMethod || 'an API key') + ', which is billed per use, so Floorplan Studio will not use it. Run "claude auth logout", then "claude auth login" and choose your Claude account.' };
  }
  const tier = String(s.planTier || s.subscriptionType);
  const plan = tier.replace(/^max_(\d+)x$/, 'Max $1x').replace(/^max$/, 'Max').replace(/^pro$/, 'Pro');
  return { ok: true, plan, email: s.email };
}

ipcMain.handle('claude:status', async () => {
  const bin = await resolveClaude();
  if (!bin) return { found: false, error: 'Claude Code was not found. Install it, or set its path in Settings.' };
  const r = await runProcess(bin, ['--version'], null, 20000);
  if (r.code !== 0) return { found: false, path: bin, error: (r.err || 'Could not run claude --version').trim() };
  const sub = await subscriptionCheck(bin);
  return { found: true, path: bin, version: (r.out || '').trim(), subscription: sub.ok, plan: sub.plan, email: sub.email, error: sub.ok ? null : sub.error };
});

function extractJson(text) {
  if (!text) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fenced ? fenced[1] : text;
  const a = body.indexOf('{'), b = body.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(body.slice(a, b + 1)); } catch (e) { return null; }
}

ipcMain.handle('claude:run', async (_e, req) => {
  const bin = await resolveClaude();
  if (!bin) return { ok: false, error: 'Claude Code was not found. Install it, or set its path in Settings.' };
  const sub = await subscriptionCheck(bin);
  if (!sub.ok) return { ok: false, error: sub.error };
  const s = readSettings();
  const images = (Array.isArray(req.images) ? req.images : [])
    .filter((i) => i && /^image\/(png|jpeg|webp|gif)$/.test(i.mediaType) && typeof i.data === 'string');
  // Images travel as a stream-json user message; plain prompts go in as text.
  const streaming = images.length > 0;
  // --setting-sources '' also skips any apiKeyHelper configured in Claude Code settings.
  const args = [
    '-p', '--output-format', streaming ? 'stream-json' : 'json',
    '--tools', '',
    '--no-session-persistence',
    '--strict-mcp-config',
    '--setting-sources', '',
    '--system-prompt', req.system || ''
  ];
  if (streaming) args.push('--input-format', 'stream-json', '--verbose');
  if (req.schema) args.push('--json-schema', JSON.stringify(req.schema));
  if (s.claudeModel) args.push('--model', s.claudeModel);
  const input = streaming
    ? JSON.stringify({ type: 'user', message: { role: 'user', content: images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mediaType, data: i.data } })).concat([{ type: 'text', text: req.prompt || '' }]) } }) + '\n'
    : req.prompt || '';
  const r = await runProcess(bin, args, input, (req.timeoutSec || 600) * 1000);
  let env = null;
  if (streaming) {
    for (const line of (r.out || '').split('\n')) {
      try { const ev = JSON.parse(line); if (ev && ev.type === 'result') env = ev; } catch (e) { /* partial or non-JSON line */ }
    }
  } else {
    try { env = JSON.parse(r.out); } catch (e) { /* not JSON */ }
  }
  if (!env) {
    return { ok: false, error: (r.err || r.out || 'Claude Code returned no output.').trim().slice(0, 2000) };
  }
  if (env.is_error) {
    return { ok: false, error: String(env.result || env.error || 'Claude Code reported an error.').slice(0, 2000) };
  }
  const data = env.structured_output || extractJson(env.result);
  if (!data) return { ok: false, error: 'Claude replied, but not with the expected JSON.', raw: String(env.result || '').slice(0, 4000) };
  return { ok: true, data, ms: env.duration_ms };
});

// Sign in from inside the app: runs "claude auth login" (the CLI opens the browser and waits for the sign-in).
// Subscription login only (--claudeai), the same rule the status check enforces.
let loginChild = null;
const LOGIN_HOSTS = /(^|\.)(claude\.ai|claude\.com|anthropic\.com)$/i;
function safeExternal(u) {
  try { const x = new URL(u); return x.protocol === 'https:' && LOGIN_HOSTS.test(x.hostname) ? x.toString() : null; } catch (e) { return null; }
}
ipcMain.handle('claude:login', async () => {
  const bin = await resolveClaude();
  if (!bin) return { ok: false, error: 'Claude Code was not found. Install it, or set its path in Settings.' };
  if (loginChild) return { ok: false, error: 'A sign-in is already in progress.' };
  const PATH = await loginShellPath();
  const attempt = (args) => new Promise((resolve) => {
    const cmd = claudeCommand(bin);
    let child;
    try {
      child = spawn(cmd.file, cmd.pre.concat(args), { cwd: os.tmpdir(), env: Object.assign(childEnv(PATH), cmd.env), windowsHide: true });
    } catch (e) { resolve({ code: -1, out: '', err: 'Could not start Claude Code: ' + e.message }); return; }
    loginChild = child;
    let out = '', err = '', sent = false, done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); loginChild = null; resolve(r); };
    const timer = setTimeout(() => { child.kill('SIGTERM'); finish({ code: -1, out, err: 'Timed out waiting for the sign-in (5 minutes).' }); }, 5 * 60 * 1000);
    const watch = (d) => {
      out += d;
      if (sent || !win) return;
      const m = /https:\/\/[^\s"'<>]+/.exec(out);
      const u = m && safeExternal(m[0]);
      if (u) { sent = true; win.webContents.send('claude:loginUrl', u); }
    };
    child.stdout.on('data', watch);
    child.stderr.on('data', (d) => { err += d; watch(d); });
    child.on('error', (e) => finish({ code: -1, out, err: e.message }));
    child.on('close', (code, signal) => finish({ code, out, err: signal === 'SIGTERM' && !err ? 'Cancelled.' : err }));
    child.stdin.end();
  });
  let r = await attempt(['auth', 'login', '--claudeai']);
  if (r.code !== 0 && /unknown option|unrecognized|unexpected argument/i.test(r.err + r.out)) r = await attempt(['auth', 'login']);
  if (r.code === 0) return { ok: true };
  return { ok: false, error: (r.err || r.out || 'Sign-in did not finish.').trim().slice(0, 1200) };
});
ipcMain.handle('claude:loginCancel', () => {
  if (loginChild) { loginChild.kill('SIGTERM'); return true; }
  return false;
});

// Install Claude Code on a computer that does not have it yet, with Anthropic's official installer
// (the one-liners on claude.com/claude-code). It installs for this user only, into ~/.local/bin, which
// resolveClaude() already looks in. The command is fixed here; nothing from the page reaches it.
let installChild = null;
ipcMain.handle('claude:install', async () => {
  if (await resolveClaude()) return { ok: true, already: true };
  if (installChild) return { ok: false, error: 'Claude Code is already being installed.' };
  const PATH = await loginShellPath();
  const cmd = isWin
    ? { file: 'powershell.exe', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'irm https://claude.ai/install.ps1 | iex'] }
    // Some Linux systems ship wget but not curl.
    : { file: '/bin/bash', args: ['-c', 'set -o pipefail; u=https://claude.ai/install.sh; if command -v curl >/dev/null 2>&1; then curl -fsSL "$u"; elif command -v wget >/dev/null 2>&1; then wget -qO- "$u"; else echo "Install curl or wget first, then try again." >&2; exit 1; fi | bash'] };
  const r = await new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd.file, cmd.args, { cwd: os.homedir(), env: childEnv(PATH), windowsHide: true });
    } catch (e) { resolve({ code: -1, out: '', err: 'Could not start the installer: ' + e.message }); return; }
    installChild = child;
    let out = '', err = '', done = false;
    const finish = (x) => { if (done) return; done = true; clearTimeout(timer); installChild = null; resolve(x); };
    const timer = setTimeout(() => { child.kill('SIGTERM'); finish({ code: -1, out, err: 'The installer timed out after 10 minutes.' }); }, 10 * 60 * 1000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => finish({ code: -1, out, err: e.message }));
    child.on('close', (code) => finish({ code, out, err }));
    child.stdin.end();
  });
  shellPath = null; // the installer may have added a folder to PATH
  if (r.code === 0 && await resolveClaude()) return { ok: true };
  const tail = (r.err || r.out || '').trim().split(/\r?\n/).slice(-6).join('\n');
  return { ok: false, error: 'Claude Code could not be installed' + (tail ? ':\n' + tail : '.') };
});
ipcMain.handle('app:openExternal', (_e, u) => {
  const safe = safeExternal(u);
  if (!safe) return false;
  shell.openExternal(safe);
  return true;
});

ipcMain.handle('claude:cancel', () => {
  if (claudeChild) { claudeChild.kill('SIGTERM'); return true; }
  return false;
});
