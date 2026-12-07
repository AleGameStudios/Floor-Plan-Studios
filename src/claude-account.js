// Claude Code connection, shared by the home screen and the chat: is it installed, is it signed in to a Claude
// subscription, and the two ways to fix that from inside the app (install it, sign in). The main process does
// the work (main.js: claude:status, claude:install, claude:login); this keeps one state and tells listeners.
window.FP = window.FP || {};

(function () {
  const api = window.api || null;
  const listeners = new Set();
  // status: last claude:status answer ({ found, subscription, plan, email, version, path, error }) or null while unknown
  const state = { status: null, checking: false, login: false, loginUrl: null, installing: false, error: '' };
  const emit = () => { for (const f of listeners) { try { f(state); } catch (e) { console.error(e); } } };

  const ready = () => !!(state.status && state.status.found && state.status.subscription);

  let pending = null;
  // force: ask again even if the last answer was "ready" (and forget the old answer meanwhile).
  function check(force) {
    if (!api) { state.status = { found: false, error: 'Claude features need the desktop app.' }; emit(); return Promise.resolve(state.status); }
    if (!force && ready()) return Promise.resolve(state.status);
    if (pending) return pending;
    state.checking = true;
    if (force) state.status = null;
    emit();
    pending = api.claudeStatus()
      .catch((e) => ({ found: false, error: String((e && e.message) || e) }))
      .then((s) => { state.status = s; state.checking = false; pending = null; emit(); return s; });
    return pending;
  }

  // Runs "claude auth login" (subscription only); the CLI opens the browser and returns once you approve.
  async function signIn() {
    if (!api || state.login) return ready();
    state.login = true; state.loginUrl = null; state.error = '';
    emit();
    let r;
    try { r = await api.claudeLogin(); } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
    state.login = false; state.loginUrl = null;
    if (!r.ok && r.error !== 'Cancelled.') state.error = r.error;
    await check(true);
    return ready();
  }
  function cancel() { if (api && state.login) api.claudeLoginCancel(); }

  async function install() {
    if (!api || state.installing) return false;
    state.installing = true; state.error = '';
    emit();
    let r;
    try { r = await api.claudeInstall(); } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
    state.installing = false;
    if (!r.ok) state.error = r.error;
    await check(true);
    return !!(state.status && state.status.found);
  }

  // Not installed: install, then sign in. Installed: sign in. Returns true once Claude is ready to use.
  async function connect() {
    if (ready()) return true;
    if (!state.status) await check(false);
    if (state.status && !state.status.found && !(await install())) return false;
    return ready() || signIn();
  }

  if (api && api.onLoginUrl) api.onLoginUrl((u) => { state.loginUrl = u; if (state.login) emit(); });

  FP.claudeAccount = {
    state, ready, check, signIn, cancel, install, connect,
    openLoginPage() { if (api && state.loginUrl) api.openExternal(state.loginUrl); },
    subscribe(f) { listeners.add(f); return () => listeners.delete(f); }
  };
})();
