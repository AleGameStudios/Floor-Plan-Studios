// Home screen: start a new design three ways, or reopen one of your saved designs. With sign-in set up, it also
// shows whose designs these are (Guest on this computer, or a Google account) and copies Guest designs across.
window.FP = window.FP || {};

(function () {
  const I = FP.icons;
  const A = () => FP.app;
  const $ = (id) => document.getElementById(id);

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c));
    return e;
  }

  function ago(t) {
    const s = (Date.now() - (t || 0)) / 1000;
    if (s < 60) return 'edited just now';
    if (s < 3600) return 'edited ' + Math.round(s / 60) + ' min ago';
    if (s < 86400) return 'edited ' + Math.round(s / 3600) + ' h ago';
    if (s < 7 * 86400) { const d = Math.round(s / 86400); return 'edited ' + d + (d === 1 ? ' day' : ' days') + ' ago'; }
    return 'edited ' + new Date(t).toLocaleDateString();
  }

  const STARTERS = [
    { mode: 'scratch', icon: 'room', title: 'Start from scratch', text: 'An empty lot. Draw the walls, rooms and garden yourself.' },
    { mode: 'describe', icon: 'sparkle', title: 'Describe it', text: 'Tell Claude about the house in your own words. Preview its draft, then apply it.' },
    { mode: 'image', icon: 'image', title: 'From a floor-plan image', text: 'Drop a drawing, photo or screenshot of a plan. Claude rebuilds it to scale.' }
  ];

  let signing = false, syncEl = null, shown = 0;
  async function show() {
    const root = $('home'), n = ++shown;
    root.hidden = false;
    render(root, null, null);
    FP.claudeAccount.check(false);
    let list = [], guest = null;
    try { list = await A().listDesigns(); } catch (e) { list = []; }
    if (A().state.account && A().profiles.available()) { try { guest = await A().profiles.guestDesigns(); } catch (e) { guest = null; } }
    if (!root.hidden && n === shown) render(root, list || [], guest);
  }
  function hide() { $('home').hidden = true; }
  const isOpen = () => !$('home').hidden;

  /* ---------- profile ---------- */
  function syncText() {
    const st = A().state.profiles.sync || {};
    if (st.error) return st.error;
    if (st.pending) return st.pending === 1 ? 'Uploading 1 change…' : 'Uploading ' + st.pending + ' changes…';
    return 'Everything is uploaded.';
  }
  function syncChanged() {
    if (!syncEl) return;
    const st = A().state.profiles.sync || {};
    syncEl.textContent = syncText();
    syncEl.classList.toggle('warn', !!st.error);
  }
  async function signIn() {
    signing = true;
    render($('home'), lastList, lastGuest);
    try { await A().profiles.signIn(); } finally { signing = false; if (isOpen()) show(); }
  }
  function account() {
    const P = A().profiles, acc = A().state.account;
    if (!P.available()) return null;
    if (signing) return h('div', { class: 'account' }, h('span', { class: 'spinner' }), h('span', { class: 'account-wait' }, 'Finish signing in with Google in your browser'), h('button', { class: 'ghost-btn', onclick: () => P.cancel() }, 'Cancel'));
    if (!acc) return h('button', { class: 'ghost-btn google-btn', onclick: signIn }, h('span', { class: 'google-g' }, 'G'), 'Sign in with Google');
    const who = acc.name || acc.email || 'Signed in';
    return h('div', { class: 'account' },
      h('span', { class: 'avatar', 'aria-hidden': 'true' }, (who.trim()[0] || '?').toUpperCase()),
      h('span', { class: 'account-who' }, h('b', {}, who), acc.name && acc.email ? h('small', {}, acc.email) : null),
      h('button', { class: 'ghost-btn', onclick: async () => { await P.signOut(); A().toast('Signed out. These are the designs saved on this computer as Guest.'); } }, 'Sign out'));
  }

  /* ---------- Claude: install Claude Code if needed, then sign in, and the app uses it from then on ---------- */
  const CA = FP.claudeAccount;
  async function connectClaude() {
    const st = CA.state;
    if (st.status && !st.status.found) {
      const go = window.confirm('Claude Code is not installed on this computer.\n\nFloorplan Studio will install it with Anthropic\'s official installer (from claude.ai), then open your browser so you can sign in to your Claude account. It takes about a minute.\n\nContinue?');
      if (!go) return;
    }
    if (await CA.connect()) {
      const s = CA.state.status;
      A().toast('Claude is connected' + (s && s.plan ? ' (' + s.plan + ' plan)' : '') + '. Describe it, floor-plan images, Chat and Ask Claude are ready.', 6000);
    } else if (CA.state.error) {
      A().toast(CA.state.error, 9000);
    }
  }
  function claudeChip() {
    if (!window.api) return null;
    const st = CA.state, s = st.status;
    const icon = h('span', { class: 'i', html: I.sparkle });
    if (st.installing) return h('div', { class: 'account claude-acc' }, h('span', { class: 'spinner' }), h('span', { class: 'account-wait' }, 'Installing Claude Code…'));
    if (st.login) {
      return h('div', { class: 'account claude-acc' },
        h('span', { class: 'spinner' }), h('span', { class: 'account-wait' }, 'Finish signing in to Claude in your browser'),
        st.loginUrl ? h('button', { class: 'ghost-btn', onclick: () => CA.openLoginPage() }, 'Open page') : null,
        h('button', { class: 'ghost-btn', onclick: () => CA.cancel() }, 'Cancel'));
    }
    if (!s) return h('span', { class: 'pill claude-pill' }, 'Checking Claude…');
    if (CA.ready()) {
      return h('span', { class: 'pill ok claude-pill', title: 'Signed in to Claude' + (s.email ? ' as ' + s.email : '') + '. Floorplan Studio uses it for Describe it, floor-plan images, Chat and Ask Claude.' }, 'Claude · ' + (s.plan || 'connected'));
    }
    const label = s.found ? 'Sign in to Claude' : 'Set up Claude';
    const tip = s.found ? 'Sign in to your Claude account (Pro or Max) to use the Claude features.' : 'Install Claude Code and sign in to your Claude account (Pro or Max) to use the Claude features.';
    return h('button', { class: 'accent-btn claude-btn', title: tip, onclick: connectClaude }, icon, label);
  }
  CA.subscribe(() => { if (isOpen()) render($('home'), lastList, lastGuest); });

  let lastList = null, lastGuest = null;
  function render(root, list, guest) {
    lastList = list; lastGuest = guest;
    root.innerHTML = '';
    syncEl = null;
    const open = A().hasOpenDesign(), acc = A().state.account, P = A().profiles;
    root.append(h('div', { class: 'home-bar' },
      h('span', { class: 'home-logo', html: I.house }),
      h('span', { class: 'home-title' }, 'Floorplan Studio'),
      h('span', { class: 'grow' }),
      open ? h('button', { class: 'ghost-btn', onclick: hide }, h('span', { class: 'i', html: I.arrowLeft }), 'Back to ' + A().state.project.name) : null,
      claudeChip(),
      account()));

    const body = h('div', { class: 'home-body' });
    body.append(h('h1', {}, 'Start a new design'));
    body.append(h('div', { class: 'starters' }, STARTERS.map((s) => h('button', { class: 'starter', onclick: () => FP.panels.openStart(true, s.mode) },
      h('span', { class: 'starter-icon', html: I[s.icon] }),
      h('span', { class: 'starter-title' }, s.title),
      h('span', { class: 'starter-text' }, s.text)))));

    body.append(h('div', { class: 'home-row' },
      h('h2', {}, 'Your designs'),
      list && list.length ? h('span', { class: 'count' }, String(list.length)) : null,
      h('span', { class: 'grow' }),
      h('button', { class: 'btn', title: 'Bring in a design exported from another computer (.fpstudio)', onclick: () => A().importDesignFile() }, h('span', { class: 'i', html: I.upload }), 'Import design…'),
      h('button', { class: 'btn', onclick: () => A().openFile() }, h('span', { class: 'i', html: I.folder }), 'Open file…'),
      h('button', { class: 'btn', onclick: () => A().loadSample() }, h('span', { class: 'i', html: I.house }), 'Sample house')));
    if (acc) {
      syncEl = h('span', { class: 'sync-note' });
      body.append(h('p', { class: 'note profile-note' }, 'Saved to your account' + (acc.email ? ' (' + acc.email + ')' : '') + ', with a copy on this computer. ', syncEl));
      syncChanged();
    } else if (P.available()) {
      body.append(h('p', { class: 'note profile-note' }, 'Saved on this computer as Guest. Sign in with Google to keep your designs in your own account.'));
    }

    if (!list) body.append(h('p', { class: 'note' }, 'Loading your designs…'));
    else if (!list.length) body.append(h('div', { class: 'empty-designs' }, h('div', { class: 'empty-title' }, 'No designs yet'), h('div', { class: 'note' }, 'Start one above, or open the sample house to look around. Every design saves itself as you work.')));
    else body.append(h('div', { class: 'designs' }, list.map(card)));
    if (acc && guest && guest.length) {
      const copy = async (ids) => {
        const n = await P.copyFromGuest(ids);
        A().toast(n === 1 ? 'Copied to your account.' : n + ' designs copied to your account.');
        show();
      };
      body.append(h('div', { class: 'home-row guest-row' },
        h('h2', {}, 'On this computer as Guest'),
        h('span', { class: 'count' }, String(guest.length)),
        h('span', { class: 'grow' }),
        guest.length > 1 ? h('button', { class: 'btn', onclick: () => copy(guest.map((m) => m.id)) }, 'Copy all to my account') : null));
      body.append(h('p', { class: 'note profile-note' }, 'Designs made before you signed in. Copy one into your account to keep working on it there; the Guest version stays as it is.'));
      body.append(h('div', { class: 'designs guest' }, guest.map((m) => guestCard(m, copy))));
    }
    root.append(body);
  }

  // A Guest design seen while signed in: it can only be copied into the account (opening it would edit Guest).
  function guestCard(m, copy) {
    const area = (m.indoor || 0).toFixed(1) + ' m² indoor';
    return h('div', { class: 'design' },
      h('div', { class: 'thumb' }, m.thumb ? h('img', { src: m.thumb, alt: '' }) : h('span', { class: 'thumb-empty', html: I.house })),
      h('div', { class: 'design-name' }, m.name || 'Untitled'),
      h('div', { class: 'design-meta' }, area + ' · ' + ago(m.updatedAt)),
      h('button', { class: 'btn small copy-btn', onclick: () => copy([m.id]) }, 'Copy to my account'));
  }

  function card(m) {
    const del = h('button', { class: 'card-del', title: window.api ? 'Move to Trash' : 'Delete', 'aria-label': 'Delete ' + m.name, html: I.trash });
    let armed = 0;
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!armed) {
        del.classList.add('armed');
        del.textContent = window.api ? 'Move to Trash?' : 'Delete?';
        armed = setTimeout(() => { armed = 0; del.classList.remove('armed'); del.innerHTML = I.trash; }, 3500);
        return;
      }
      clearTimeout(armed);
      if (await A().deleteDesign(m.id)) {
        A().toast('"' + m.name + '" ' + (window.api ? 'moved to the Trash' : 'deleted'));
        show();
      }
    });
    const exp = h('button', {
      class: 'card-del card-export', title: 'Export design file, to open it on another computer', 'aria-label': 'Export ' + m.name, html: I.download,
      onclick: (e) => { e.stopPropagation(); A().exportDesignFile(m.id); }
    });
    const open = () => A().openDesign(m.id);
    const area = (m.indoor || 0).toFixed(1) + ' m² indoor' + (m.covered ? ' · ' + m.covered.toFixed(1) + ' m² covered' : '');
    return h('div', { class: 'design', role: 'button', tabindex: 0, onclick: open, onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open(); } },
      h('div', { class: 'thumb' }, m.thumb ? h('img', { src: m.thumb, alt: '' }) : h('span', { class: 'thumb-empty', html: I.house }), exp, del),
      h('div', { class: 'design-name' }, m.name || 'Untitled'),
      h('div', { class: 'design-meta' }, area),
      h('div', { class: 'design-meta' }, ago(m.updatedAt)));
  }

  FP.home = { show, hide, isOpen, syncChanged };
})();
