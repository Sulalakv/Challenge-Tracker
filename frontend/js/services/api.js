/* API client + hardened offline-first sync.
   localStorage is always the immediate working copy; every save() stamps timestamps and tombstones
   synchronously so offline changes made immediately before refresh/close are NEVER lost. */
let TOKEN = localStorage.ct_tok || null, SNAP = {}, syncing = false, _st = null, lastSyncState = 'idle', lastSyncErr = '';

async function api(path, opt = {}) {
  if (DEMO) throw new Error('Demo mode does not contact the API.');
  const { timeoutMs, ...fetchOptions } = opt;
  const controller = timeoutMs && typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const r = await fetch(window.API_URL + '/api' + path, {
      ...fetchOptions,
      ...(controller ? {signal:controller.signal} : {}),
      headers: {
        'Content-Type': 'application/json',
        ...(TOKEN ? { Authorization: 'Bearer ' + TOKEN } : {}),
        ...(opt.headers || {}),
      },
    });
    if (!r.ok) {
      let d = null;
      try { d = (await r.json()).detail; } catch (_) {}
      const err = new Error(typeof d === 'string' ? d : 'Request failed. Please check your input.');
      err.status = r.status;
      err.authCode = r.headers.get('X-Auth-Code') || '';
      throw err;
    }
    return await r.json();
  } finally {
    if (timeout !== null) clearTimeout(timeout);
  }
}

const strip = o => JSON.stringify(o, (k, v) => (k === '_u' ? undefined : v));

function _monoNow(prev = 0) {
  return Math.max(Date.now(), prev + 1);
}

function baseline() {
  SNAP = {};
  if (!DB) return;
  (DB.ch || []).forEach(c => { SNAP['c' + c.id] = strip(c); });
  G().forEach(g => { SNAP['g' + g.id] = strip(g); });
  Object.entries(DB.todos || {}).forEach(([d, p]) => { SNAP['t' + d] = strip(p); });
  if (DB.planner && typeof DB.planner === 'object') {
    if (DB.planner.settings) SNAP['ps'] = strip(DB.planner.settings);
    (DB.planner.events || []).forEach(ev => { if (ev && ev.id) SNAP['pe:' + ev.id] = strip(ev); });
    Object.entries(DB.planner.days || {}).forEach(([d, dp]) => { SNAP['pd:' + d] = strip(dp); });
  }
  SNAP.m = strip({ n: DB.name, c: DB.cats });
}

function stamp() {
  if (DEMO || !DB) return;
  let lastT = 0;
  const chk = (k, o, f) => {
    const s = strip(o);
    if (SNAP[k] !== s) {
      SNAP[k] = s;
      const t = _monoNow(lastT);
      lastT = t;
      f(t);
    }
  };
  DB.ch = DB.ch || [];
  DB.todos = DB.todos || {};
  DB.cats = DB.cats || [];
  DB.del = DB.del || [];

  DB.ch.forEach(c => chk('c' + c.id, c, x => { c._u = x; }));
  Object.entries(DB.todos).forEach(([d, p]) => chk('t' + d, p, x => { p._u = x; }));
  G().forEach(g => chk('g' + g.id, g, x => { g._u = x; }));
  if (DB.planner && typeof DB.planner === 'object') {
    DB.planner.events = Array.isArray(DB.planner.events) ? DB.planner.events : [];
    DB.planner.days = DB.planner.days && typeof DB.planner.days === 'object' ? DB.planner.days : {};
    if (DB.planner.settings) chk('ps', DB.planner.settings, x => { DB.planner.settings._u = x; });
    DB.planner.events.forEach(ev => { if (ev && ev.id) chk('pe:' + ev.id, ev, x => { ev._u = x; }); });
    Object.entries(DB.planner.days).forEach(([d, dp]) => { if (dp) chk('pd:' + d, dp, x => { dp._u = x; }); });
  }
  chk('m', { n: DB.name, c: DB.cats }, x => { DB.mu = x; });

  // Track tombstones for deleted challenges, goals, daily to-do documents, AND planner records.
  const delT = _monoNow(lastT);
  const pl = DB.planner && typeof DB.planner === 'object' ? DB.planner : { events: [], days: {} };
  Object.keys(SNAP).forEach(k => {
    if (k[0] === 'c' && !DB.ch.some(c => 'c' + c.id === k)) {
      _pushDel('challenge', k.slice(1), delT);
      delete SNAP[k];
    } else if (k[0] === 'g' && !G().some(g => 'g' + g.id === k)) {
      _pushDel('goal', k.slice(1), delT);
      delete SNAP[k];
    } else if (k[0] === 't' && !Object.prototype.hasOwnProperty.call(DB.todos, k.slice(1))) {
      _pushDel('todo', k.slice(1), delT);
      delete SNAP[k];
    } else if (k.startsWith('pe:') && !(pl.events || []).some(ev => ev && 'pe:' + ev.id === k)) {
      const evId = k.slice(3);
      const pKey = evId.startsWith('ev_') ? evId : 'ev_' + evId;
      _pushDel('planner', pKey, delT);
      delete SNAP[k];
    } else if (k.startsWith('pd:') && !Object.prototype.hasOwnProperty.call(pl.days || {}, k.slice(3))) {
      _pushDel('planner', 'day_' + k.slice(3), delT);
      delete SNAP[k];
    }
  });
}

function _pushDel(kind, key, ts) {
  DB.del = DB.del || [];
  const existing = DB.del.find(x => x.kind === kind && x.key === key);
  if (existing) existing._u = Math.max(existing._u || 0, ts);
  else DB.del.push({ kind, key, _u: ts });
}

function queueSync() {
  if (DEMO) return;
  clearTimeout(_st);
  _st = setTimeout(syncNow, 1500);
}

function apply(items) {
  if (!DB || !Array.isArray(items)) return;
  DB.todos = DB.todos || {};
  DB.ch = DB.ch || [];
  DB.del = DB.del || [];
  items.forEach(it => {
    const d = it.data || {};
    if (it.kind === 'challenge') {
      const i = DB.ch.findIndex(c => c.id === it.key), loc = DB.ch[i];
      if (loc && (loc._u || 0) > it.updated_at) return;
      if (loc && (loc._u || 0) === it.updated_at && !it.deleted) return;
      if (it.deleted) {
        if (i >= 0) DB.ch.splice(i, 1);
        delete SNAP['c' + it.key];
        return;
      }
      d._u = it.updated_at;
      d.photos = loc ? (loc.photos || []) : [];
      i >= 0 ? (DB.ch[i] = d) : DB.ch.push(d);
      SNAP['c' + it.key] = strip(d);
      // Drop any older pending local delete for this recreated/newer record.
      DB.del = DB.del.filter(x => !(x.kind === 'challenge' && x.key === it.key && x._u <= it.updated_at));
    } else if (it.kind === 'todo') {
      const loc = DB.todos[it.key];
      if (loc && (loc._u || 0) > it.updated_at) return;
      if (loc && (loc._u || 0) === it.updated_at && !it.deleted) return;
      if (it.deleted) {
        delete DB.todos[it.key];
        delete SNAP['t' + it.key];
        return;
      }
      d._u = it.updated_at;
      DB.todos[it.key] = d;
      SNAP['t' + it.key] = strip(d);
      DB.del = DB.del.filter(x => !(x.kind === 'todo' && x.key === it.key && x._u <= it.updated_at));
    } else if (it.kind === 'goal') {
      const L = G(), i = L.findIndex(g => g.id === it.key), loc = L[i];
      if (loc && (loc._u || 0) > it.updated_at) return;
      if (loc && (loc._u || 0) === it.updated_at && !it.deleted) return;
      if (it.deleted) {
        if (i >= 0) L.splice(i, 1);
        delete SNAP['g' + it.key];
        return;
      }
      d._u = it.updated_at;
      i >= 0 ? (L[i] = d) : L.push(d);
      SNAP['g' + it.key] = strip(d);
      DB.del = DB.del.filter(x => !(x.kind === 'goal' && x.key === it.key && x._u <= it.updated_at));
    } else if (it.kind === 'planner') {
      if (typeof ensurePlanner === 'function') ensurePlanner();
      else DB.planner = DB.planner || { settings: {}, events: [], days: {} };
      const pl = DB.planner;
      if (it.key === 'settings') {
        const loc = pl.settings;
        if (loc && (loc._u || 0) >= it.updated_at) return;
        if (it.deleted) return;
        d._u = it.updated_at;
        pl.settings = d;
        SNAP['ps'] = strip(d);
      } else if (it.key.startsWith('ev_')) {
        const idx = (pl.events || []).findIndex(ev => ev && (ev.id === it.key || 'ev_' + ev.id === it.key));
        const loc = idx >= 0 ? pl.events[idx] : null;
        if (loc && (loc._u || 0) > it.updated_at) return;
        if (loc && (loc._u || 0) === it.updated_at && !it.deleted) return;
        if (it.deleted) {
          if (idx >= 0) pl.events.splice(idx, 1);
          delete SNAP['pe:' + it.key];
          if (loc) delete SNAP['pe:' + loc.id];
          return;
        }
        d._u = it.updated_at;
        if (!d.id) d.id = it.key;
        idx >= 0 ? (pl.events[idx] = d) : pl.events.push(d);
        SNAP['pe:' + d.id] = strip(d);
        DB.del = DB.del.filter(x => !(x.kind === 'planner' && x.key === it.key && x._u <= it.updated_at));
      } else if (it.key.startsWith('day_')) {
        const dayKey = it.key.slice(4);
        const loc = (pl.days || {})[dayKey];
        if (loc && (loc._u || 0) > it.updated_at) return;
        if (loc && (loc._u || 0) === it.updated_at && !it.deleted) return;
        if (it.deleted) {
          delete pl.days[dayKey];
          delete SNAP['pd:' + dayKey];
          return;
        }
        d._u = it.updated_at;
        pl.days[dayKey] = d;
        SNAP['pd:' + dayKey] = strip(d);
        DB.del = DB.del.filter(x => !(x.kind === 'planner' && x.key === it.key && x._u <= it.updated_at));
      }
    } else if (it.kind === 'meta' && (DB.mu || 0) < it.updated_at) {
      DB.name = d.name || DB.name;
      DB.cats = Array.isArray(d.cats) ? d.cats : [];
      DB.mu = it.updated_at;
      SNAP.m = strip({ n: DB.name, c: DB.cats });
    }
  });
}

function handleAccountInvalid(code) {
  const activeUser = U;
  if (code === 'account_not_found') {
    // Deleted account on another device: clear local copy so stale offline device never resurrects data.
    if (typeof logout === 'function') logout(true);
    if (typeof clearAccountLocalData === 'function') clearAccountLocalData(activeUser);
    if (typeof _setAuthMsg === 'function') {
      _setAuthMsg('This account no longer exists or was deleted. Local data for it has been cleared.', 'err');
    }
    return;
  }
  // Token expired or revoked (e.g. password changed on another device): keep local unsynced data safely!
  localStorage.removeItem('ct_tok');
  TOKEN = null;
  U = null;
  DB = null;
  SNAP = {};
  if (typeof _setAuthMsg === 'function') {
    _setAuthMsg(
      code === 'token_revoked'
        ? 'Your session ended because your password changed or you signed out elsewhere. Sign in again to sync.'
        : 'Your session expired. Sign in again to continue syncing. Your local data is still saved on this device.',
      'info'
    );
  }
}

function getSyncBadge() {
  if (!navigator.onLine) return '<span class="pill pill-warn">Offline</span>';
  if (syncing) return '<span class="pill">Syncing…</span>';
  if (lastSyncState === 'error') return `<span class="pill pill-warn" title="${esc(lastSyncErr)}">Sync delayed</span>`;
  if (lastSyncState === 'ok') return '<span class="pill pill-ok">Synced</span>';
  return '<span class="pill">Ready</span>';
}

async function syncNow() {
  if (DEMO || !TOKEN || !U || !DB || syncing) return;
  if (!navigator.onLine) {
    lastSyncState = 'offline';
    return;
  }
  syncing = true;
  const activeUser = U;
  try {
    stamp();
    const syncStart = Date.now();
    const last = +(localStorage['ct_ls_' + activeUser] || 0);
    const since = +(localStorage['ct_rv_' + activeUser] || 0);
    const items = [];
    const sentDel = new Map();

    (DB.ch || []).forEach(c => {
      if ((c._u || 1) > last) {
        items.push({ kind: 'challenge', key: c.id, data: { ...c, photos: [] }, updated_at: c._u || 1 });
      }
    });
    Object.entries(DB.todos || {}).forEach(([d, p]) => {
      if ((p._u || 1) > last) {
        items.push({ kind: 'todo', key: d, data: p, updated_at: p._u || 1 });
      }
    });
    G().forEach(g => {
      if ((g._u || 1) > last) {
        items.push({ kind: 'goal', key: g.id, data: g, updated_at: g._u || 1 });
      }
    });
    if (DB.planner && typeof DB.planner === 'object') {
      if (DB.planner.settings && (DB.planner.settings._u || 1) > last) {
        items.push({ kind: 'planner', key: 'settings', data: DB.planner.settings, updated_at: DB.planner.settings._u || 1 });
      }
      (DB.planner.events || []).forEach(ev => {
        if (ev && ev.id && (ev._u || 1) > last) {
          const pKey = ev.id.startsWith('ev_') ? ev.id : 'ev_' + ev.id;
          items.push({ kind: 'planner', key: pKey, data: ev, updated_at: ev._u || 1 });
        }
      });
      Object.entries(DB.planner.days || {}).forEach(([d, dp]) => {
        if (dp && (dp._u || 1) > last) {
          items.push({ kind: 'planner', key: 'day_' + d, data: dp, updated_at: dp._u || 1 });
        }
      });
    }
    if ((DB.mu || 1) > last) {
      items.push({ kind: 'meta', key: 'profile', data: { name: DB.name, cats: DB.cats }, updated_at: DB.mu || 1 });
    }
    (DB.del || []).forEach(x => {
      items.push({ kind: x.kind, key: x.key, data: {}, updated_at: x._u, deleted: true });
      sentDel.set(x.kind + ':' + x.key, x._u);
    });

    const r = await api('/sync', { method: 'POST', body: JSON.stringify({ since, items }) });
    // Guard against user logging out or switching accounts while the request was in flight.
    if (U !== activeUser || !DB) return;

    apply(r.items);
    // Only clear tombstones that were sent and not superseded during the request.
    DB.del = (DB.del || []).filter(x => {
      const k = x.kind + ':' + x.key;
      return !sentDel.has(k) || x._u > sentDel.get(k);
    });
    // Record syncStart minus 1ms so any edit made while the request was in flight is guaranteed to push next time.
    const nextLast = Math.max(last, syncStart - 1);
    localStorage['ct_ls_' + activeUser] = nextLast;
    localStorage['ct_rv_' + activeUser] = r.rev;
    sv('ct_d_' + activeUser, DB);
    lastSyncState = 'ok';
    lastSyncErr = '';
    if (r.items.length && route !== 'form') render();
  } catch (e) {
    lastSyncState = 'error';
    lastSyncErr = e.message || 'Sync failed';
    if (e.status === 401 && ['account_not_found', 'token_revoked', 'token_expired', 'token_invalid'].includes(e.authCode)) {
      handleAccountInvalid(e.authCode);
      return;
    }
    console.warn('sync failed', e.message);
  } finally {
    syncing = false;
  }
}

window.addEventListener('online', syncNow);
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
window.addEventListener('pagehide', () => { if (DEMO) saveDemo(); else if (U && DB) { stamp(); sv('ct_d_' + U, DB); } });
setInterval(syncNow, 60000);
