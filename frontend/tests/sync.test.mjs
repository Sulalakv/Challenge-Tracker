// Frontend unit tests for offline-first sync, conflict resolution, tombstones, account deletion handling, and timetable editing.
// Uses Node's built-in test runner (node:test) with zero external dependencies and runs the REAL app JS files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FE = path.resolve(__dirname, '..');

function makeSandbox({ online = true, fetchImpl = null } = {}) {
  const store = new Map();
  const localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
    get ct_tok() { return store.get('ct_tok'); },
    set ct_tok(v) { store.set('ct_tok', String(v)); },
    get ct_s() { return store.get('ct_s'); },
    set ct_s(v) { store.set('ct_s', String(v)); },
    get ct_push() { return store.get('ct_push'); },
    set ct_push(v) { store.set('ct_push', String(v)); },
  };
  const elements = new Map([['toast', { textContent: '', style: { display: 'none' } }]]);
  const listeners = new Map();
  const ctx = {
    console: { warn() {}, log() {}, error() {} },
    localStorage,
    navigator: { onLine: online },
    window: {
      API_URL: 'http://localhost:8000',
      addEventListener: (ev, fn) => listeners.set(ev, fn),
    },
    document: {
      hidden: false,
      addEventListener() {},
      getElementById: id => elements.get(id) || null,
    },
    location: { pathname: '/app/', search: '' },
    history: { replaceState() {} },
    fetch: fetchImpl || (async () => ({ ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ rev: 1, items: [] }) })),
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    scrollTo: () => {},
    confirm: () => true,
    render: () => {},
    _setAuthMsg: (m, k) => { ctx._lastAuthMsg = { m, k }; },
    elements,
    store,
    listeners,
  };
  ctx.toast = m => { ctx._lastToast = m; };
  vm.createContext(ctx);
  for (const rel of [
    'js/core/state.js',
    'js/core/planner-engine.js',
    'js/core/logic.js',
    'js/pages/goals.js',
    'js/pages/auth.js',
    'js/pages/tabs/plan.js',
    'js/services/api.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(FE, rel), 'utf8'), ctx, { filename: rel });
  }
  return ctx;
}

test('offline edit and delete persist timestamps and tombstones before reload', () => {
  const ctx = makeSandbox({ online: false });
  vm.runInContext(`
    U = 'alice@t.dev';
    TOKEN = 'tok-1';
    localStorage.setItem('ct_s', U);
    localStorage.setItem('ct_tok', TOKEN);
    localStorage.setItem('ct_ls_' + U, '1000');
    DB = {
      name: 'Alice',
      cats: [],
      ch: [{ id: 'c1', name: 'Read', status: 'active', tasks: [], logs: {}, _u: 500 },
           { id: 'c2', name: 'Drop', status: 'active', tasks: [], logs: {}, _u: 500 }],
      goals: [{ id: 'g1', title: 'Job', steps: [], _u: 500 }],
      todos: { '2026-12-25': { items: [{ id: '1', t: 'A', s: '' }], notes: '', _u: 500 } },
      del: []
    };
    baseline();
    // Edit offline, delete challenge + todo offline, then call save() immediately before refresh
    DB.ch[0].name = 'Read Daily';
    DB.ch.splice(1, 1);
    delete DB.todos['2026-12-25'];
    save();
  `, ctx);

  const saved = JSON.parse(ctx.store.get('ct_d_alice@t.dev'));
  assert.equal(saved.ch.length, 1);
  assert.equal(saved.ch[0].name, 'Read Daily');
  assert.ok(saved.ch[0]._u > 1000, 'edited challenge must be stamped with _u > last sync immediately');
  assert.ok(saved.del.some(d => d.kind === 'challenge' && d.key === 'c2'), 'challenge delete tombstone saved immediately');
  assert.ok(saved.del.some(d => d.kind === 'todo' && d.key === '2026-12-25'), 'todo delete tombstone saved immediately');

  // Simulate full browser reload while still offline -> baseline() keeps stamped _u and DB.del intact!
  const ctx2 = makeSandbox({ online: true, fetchImpl: async (_url, opts) => {
    const body = JSON.parse(opts.body);
    ctx2._pushed = body.items;
    return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ rev: 99999, items: [] }) };
  }});
  ctx2.store.set('ct_s', 'alice@t.dev');
  ctx2.store.set('ct_tok', 'tok-1');
  ctx2.store.set('ct_ls_alice@t.dev', '1000');
  ctx2.store.set('ct_d_alice@t.dev', ctx.store.get('ct_d_alice@t.dev'));
  return vm.runInContext(`
    U = 'alice@t.dev'; TOKEN = 'tok-1'; DB = ld('ct_d_' + U); baseline(); syncNow();
  `, ctx2).then(() => {
    assert.ok(ctx2._pushed.some(i => i.kind === 'challenge' && i.key === 'c1' && i.data.name === 'Read Daily'));
    assert.ok(ctx2._pushed.some(i => i.kind === 'challenge' && i.key === 'c2' && i.deleted === true));
    assert.ok(ctx2._pushed.some(i => i.kind === 'todo' && i.key === '2026-12-25' && i.deleted === true));
  });
});

test('in-flight deletion made during sync request is preserved', async () => {
  let resolveFetch;
  const ctx = makeSandbox({
    online: true,
    fetchImpl: () => new Promise(res => { resolveFetch = res; }),
  });
  vm.runInContext(`
    U = 'bob@t.dev'; TOKEN = 'tok-2';
    localStorage.setItem('ct_s', U); localStorage.setItem('ct_tok', TOKEN);
    DB = { name: 'Bob', cats: [], goals: [], todos: {}, ch: [{ id: 'c1', name: 'A', _u: 10 }, { id: 'c2', name: 'B', _u: 10 }], del: [{ kind: 'challenge', key: 'old', _u: 10 }] };
    baseline();
  `, ctx);
  const p = vm.runInContext('syncNow()', ctx);
  // While sync request is in flight, delete c2 locally
  vm.runInContext(`DB.ch.splice(1, 1); save();`, ctx);
  resolveFetch({ ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ rev: 500, items: [] }) });
  await p;
  const del = vm.runInContext('DB.del', ctx);
  assert.equal(del.some(x => x.key === 'old'), false, 'sent tombstone should be cleared');
  assert.equal(del.some(x => x.key === 'c2'), true, 'new in-flight tombstone must be preserved');
});

test('apply preserves local photos and applies server deletes', () => {
  const ctx = makeSandbox({ online: true });
  vm.runInContext(`
    U = 'u@t.dev'; TOKEN = 't';
    DB = { name: 'U', cats: [], goals: [], todos: { '2026-01-01': { items: [], _u: 10 } }, del: [], ch: [
      { id: 'c1', name: 'Old', photos: [{ d: '2026-01-01', img: 'data:image/jpeg;base64,abc' }], _u: 10 },
      { id: 'c2', name: 'Gone', photos: [], _u: 10 }
    ]};
    baseline();
    apply([
      { kind: 'challenge', key: 'c1', data: { id: 'c1', name: 'New', photos: [] }, updated_at: 20, deleted: false },
      { kind: 'challenge', key: 'c2', data: {}, updated_at: 20, deleted: true },
      { kind: 'todo', key: '2026-01-01', data: {}, updated_at: 20, deleted: true },
    ]);
  `, ctx);
  const out = vm.runInContext('({ ch: DB.ch, todos: DB.todos, hasTodoSnap: !!SNAP["t2026-01-01"] })', ctx);
  assert.equal(out.ch.length, 1);
  assert.equal(out.ch[0].name, 'New');
  assert.equal(out.ch[0].photos.length, 1);
  assert.equal('2026-01-01' in out.todos, false);
  assert.equal(out.hasTodoSnap, false);
});

test('account_not_found wipes local cache while token_revoked preserves offline data', async () => {
  const ctxDel = makeSandbox({
    online: true,
    fetchImpl: async () => ({ ok: false, status: 401, headers: { get: k => (k === 'X-Auth-Code' ? 'account_not_found' : '') }, json: async () => ({ detail: 'Account deleted' }) }),
  });
  vm.runInContext(`U='gone@t.dev';TOKEN='tok';localStorage.setItem('ct_s',U);localStorage.setItem('ct_tok',TOKEN);DB={name:'G',cats:[],goals:[],todos:{},ch:[{id:'c1',name:'X',_u:10}],del:[]};save();`, ctxDel);
  await vm.runInContext('syncNow()', ctxDel);
  assert.equal(ctxDel.store.get('ct_d_gone@t.dev'), undefined);
  assert.equal(ctxDel.store.get('ct_tok'), undefined);

  const ctxRev = makeSandbox({
    online: true,
    fetchImpl: async () => ({ ok: false, status: 401, headers: { get: k => (k === 'X-Auth-Code' ? 'token_revoked' : '') }, json: async () => ({ detail: 'Revoked' }) }),
  });
  vm.runInContext(`U='rev@t.dev';TOKEN='tok';localStorage.setItem('ct_s',U);localStorage.setItem('ct_tok',TOKEN);DB={name:'R',cats:[],goals:[],todos:{},ch:[{id:'c1',name:'Keep',_u:10}],del:[]};save();`, ctxRev);
  await vm.runInContext('syncNow()', ctxRev);
  assert.ok(ctxRev.store.get('ct_d_rev@t.dev'), 'unsynced data must be preserved on token_revoked');
  assert.equal(ctxRev.store.get('ct_tok'), undefined);
});

test('editable timetable saveTT and clearTT update task and stamp dirty offline', () => {
  const ctx = makeSandbox({ online: false });
  ctx.elements.set('tt_st', { value: '07:30' });
  ctx.elements.set('tt_en', { value: '08:15' });
  ctx.elements.set('tt_ro', { checked: true });
  ctx.elements.set('tt_rm', { value: '07:25, 07:30' });
  for (let i = 0; i < 7; i++) ctx.elements.set('tt_d' + i, { checked: i !== 0 }); // skip Sunday

  vm.runInContext(`
    U='tt@t.dev'; TOKEN='t'; cid='c1';
    localStorage.setItem('ct_ls_' + U, '100');
    DB = { name:'TT', cats:[], goals:[], todos:{}, del:[], ch:[{
      id:'c1', name:'Study', status:'active', _u: 50,
      tasks:[{ id:'t1', name:'Python', type:'duration', time:'06:00', end:'', days:[true,true,true,true,true,true,true], remOn:false, rem:'' }]
    }]};
    baseline();
    saveTT('t1');
  `, ctx);
  let task = vm.runInContext('DB.ch[0].tasks[0]', ctx);
  assert.equal(task.time, '07:30');
  assert.equal(task.end, '08:15');
  assert.equal(task.remOn, true);
  assert.equal(task.rem, '07:25, 07:30');
  assert.equal(task.days[0], false);
  assert.ok(vm.runInContext('DB.ch[0]._u', ctx) > 100);

  vm.runInContext(`clearTT('t1');`, ctx);
  task = vm.runInContext('DB.ch[0].tasks[0]', ctx);
  assert.equal(task.time, '07:30', 'hide must not clear the original task schedule');
  assert.equal(task.remOn, true, 'challenge reminder is unchanged');
  assert.equal(task.plannerHidden, true);
  assert.equal(task.name, 'Python', 'hiding from planner must preserve task');
  vm.runInContext(`restoreTT('t1');`, ctx);
  assert.equal(vm.runInContext('DB.ch[0].tasks[0].plannerHidden',ctx),undefined);
});
