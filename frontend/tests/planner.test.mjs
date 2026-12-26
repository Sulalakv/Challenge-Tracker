// Automated tests for Smart Daily & Weekly Planner engine, UI helpers, completion sync, and offline-first sync.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FE = path.resolve(__dirname, '..');

function makeSandbox({ online = false, fetchImpl = null, fullApp = false, demo = false, demoSession = new Map(), signedIn = true } = {}) {
  const store = new Map(), listeners = new Map();
  const localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
    get ct_tok() { return store.get('ct_tok'); },
    set ct_tok(v) { store.set('ct_tok', String(v)); },
    get ct_s() { return store.get('ct_s'); },
    set ct_s(v) { store.set('ct_s', String(v)); },
  };
  const elements = new Map([['toast', { textContent: '', style: { display: 'none' } }], ['app', { innerHTML: '' }]]);
  if (fullApp && signedIn) {
    store.set('ct_s', 'ui@example.test');
    store.set('ct_tok', 'synthetic-token');
    store.set('ct_d_ui@example.test', JSON.stringify({name:'UI Tester', cats:[], goals:[], todos:{}, del:[], ch:[]}));
  }
  const ctx = {
    console: { warn() {}, log() {}, error() {} },
    localStorage,
    sessionStorage: {getItem:k=>demoSession.get(k)||null,setItem:(k,v)=>demoSession.set(k,String(v)),removeItem:k=>demoSession.delete(k)},
    navigator: { onLine: online },
    window: { API_URL: 'http://localhost:8000', addEventListener(name,fn) { listeners.set(name,fn); }, print() {} },
    document: { hidden: false, addEventListener() {}, getElementById: id => elements.get(id) || null, createTreeWalker: () => ({nextNode: () => false}) },
    NodeFilter: { SHOW_TEXT: 4 }, URLSearchParams, addEventListener() {}, matchMedia: () => ({matches:false}),
    location: { pathname: '/app/', search: demo?'?demo=1':'', hostname: 'localhost' },
    history: { replaceState() {} },
    fetch: fetchImpl || (async () => ({ ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ rev: 1, items: [] }) })),
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    scrollTo: () => {},
    confirm: () => true,
    render: () => {},
    store,
    demoSession,
    listeners,
    elements,
  };
  ctx.toast = m => { ctx._lastToast = m; };
  vm.createContext(ctx);
  const scripts = fullApp ? [...fs.readFileSync(path.join(FE, 'app/index.html'), 'utf8').matchAll(/<script src="([^"]+)"><\/script>/g)].map(x => x[1]) : [
    'js/core/state.js',
    'js/core/planner-engine.js',
    'js/core/logic.js',
    'js/core/charts.js',
    'js/pages/goals.js',
    'js/services/icons.js',
    'js/pages/planner.js',
    'js/services/api.js',
  ];
  for (const rel of scripts) {
    vm.runInContext(fs.readFileSync(path.join(FE, rel), 'utf8'), ctx, { filename: rel });
  }
  return ctx;
}

test('recurring task date calculations respect start/end, alternate, interval, weekdays, and archived challenges', () => {
  const ctx = makeSandbox();
  const res = vm.runInContext(`
    const ch = { id: 'c1', name: 'Fit', status: 'active', start: '2026-12-01', end: '2026-12-31', logs: {}, tasks: [
      { id: 't_alt', name: 'Run', type: 'check', days: [true,true,true,true,true,true,true], recur: { type: 'alternate', anchor: '2026-12-01' } },
      { id: 't_int', name: 'Review', type: 'check', days: [true,true,true,true,true,true,true], recur: { type: 'interval', every: 3, anchor: '2026-12-01' } },
      { id: 't_wk', name: 'Weekday', type: 'check', days: [false,true,true,true,true,true,false] },
      { id: 't_off', name: 'Stopped', type: 'check', days: [true,true,true,true,true,true,true], off: '2026-12-05' },
    ]};
    const arch = { id: 'c2', name: 'Old', status: 'archived', start: '2026-12-01', end: '2026-12-31', logs: {}, tasks: [
      { id: 'ta', name: 'Ghost', type: 'check', days: [true,true,true,true,true,true,true] }
    ]};
    DB = { name: 'U', cats: [], goals: [], todos: {}, del: [], ch: [ch, arch] };
    ({
      alt1: isTaskDue(ch, ch.tasks[0], '2026-12-01'),
      alt2: isTaskDue(ch, ch.tasks[0], '2026-12-02'),
      alt3: isTaskDue(ch, ch.tasks[0], '2026-12-03'),
      int4: isTaskDue(ch, ch.tasks[1], '2026-12-04'),
      int5: isTaskDue(ch, ch.tasks[1], '2026-12-05'),
      satWk: isTaskDue(ch, ch.tasks[2], '2026-12-05'), // Saturday
      monWk: isTaskDue(ch, ch.tasks[2], '2026-12-07'), // Monday
      offBefore: isTaskDue(ch, ch.tasks[3], '2026-12-04'),
      offOn: isTaskDue(ch, ch.tasks[3], '2026-12-05'),
      pastEnd: isTaskDue(ch, ch.tasks[0], '2027-01-01'),
      collectedTitles: collectDayItems('2026-12-03').all.map(x => x.title),
    })
  `, ctx);
  assert.equal(res.alt1, true);
  assert.equal(res.alt2, false);
  assert.equal(res.alt3, true);
  assert.equal(res.int4, true);
  assert.equal(res.int5, false);
  assert.equal(res.satWk, false);
  assert.equal(res.monWk, true);
  assert.equal(res.offBefore, true);
  assert.equal(res.offOn, false);
  assert.equal(res.pastEnd, false);
  assert.ok(!res.collectedTitles.includes('Ghost'), 'archived challenge must be excluded');
  assert.ok(res.collectedTitles.includes('Run'));
});

test('free-time detection matches exact example, merges overlaps, and ignores category filters', () => {
  const ctx = makeSandbox();
  const out = vm.runInContext(`
    DB = {
      name: 'U', cats: [], goals: [], todos: {}, del: [],
      ch: [{ id: 'c1', name: 'Python', cat: 'Study', status: 'active', start: '2026-12-20', end: '2026-12-31', logs: {}, tasks: [
        { id: 't1', name: 'Python study', type: 'duration', target: 60, time: '09:30', end: '10:30', days: [true,true,true,true,true,true,true] }
      ]}],
      planner: {
        settings: { dayStart: '06:30', dayEnd: '12:00', defaultDur: 30, minFreeMin: 10 },
        events: [
          { id: 'ev_1', title: 'Morning walk', cat: 'Morning & Night', start: '06:30', end: '07:30', dur: 60, fixed: true, rule: { type: 'daily' } },
          { id: 'ev_2', title: 'Breakfast', cat: 'Meals', start: '07:30', end: '08:00', dur: 30, fixed: true, rule: { type: 'daily' } },
          { id: 'ev_3', title: 'Overlapping call', cat: 'Work / College', start: '09:45', end: '10:15', dur: 30, rule: { type: 'daily' } },
        ],
        days: {}
      }
    };
    const tlAll = buildDailyTimeline('2026-12-26', 'ALL');
    const tlStudyOnly = buildDailyTimeline('2026-12-26', 'Study');
    ({
      allSlots: tlAll.stats.freeSlots.map(s => ({ start: s.start, end: s.end, dur: s.dur })),
      studyFilteredSlots: tlStudyOnly.stats.freeSlots.map(s => ({ start: s.start, end: s.end, dur: s.dur })),
      plannedMin: tlAll.stats.plannedMin,
      freeMin: tlAll.stats.freeMin,
      overlapCount: tlAll.stats.overlapCount,
      filteredCardCount: tlStudyOnly.filteredSched.length,
    })
  `, ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(out.allSlots)), [
    { start: '08:00', end: '09:30', dur: 90 },
    { start: '10:30', end: '12:00', dur: 90 },
  ]);
  // Category filter MUST NOT inflate free time!
  assert.deepEqual(JSON.parse(JSON.stringify(out.studyFilteredSlots)), JSON.parse(JSON.stringify(out.allSlots)));
  // Busy time: 6:30–8:00 (90m) + 9:30–10:30 (60m, overlapping 9:45–10:15 NOT double-counted!) = 150m
  assert.equal(out.plannedMin, 150);
  assert.equal(out.freeMin, 180);
  assert.equal(out.overlapCount, 1);
  assert.equal(out.filteredCardCount, 1);
});

test('auto-generation places tasks deterministically, explains unschedulable tasks, and regeneration preserves fixed/locked/completed', () => {
  const ctx = makeSandbox();
  const res = vm.runInContext(`
    U = 'u@t.dev';
    const d = today();
    DB = {
      name: 'U', cats: [], goals: [], todos: {}, del: [],
      ch: [{ id: 'c1', name: 'Deep Work', cat: 'Study', status: 'active', start: d, end: add(d, 30), logs: { [d]: { t_done: { s: 'done' } } }, tasks: [
        { id: 't_done', name: 'Done task', type: 'check', time: '09:00', end: '09:30', dur: 30, days: [true,true,true,true,true,true,true] },
        { id: 't_lock', name: 'Locked task', type: 'check', dur: 30, days: [true,true,true,true,true,true,true] },
        { id: 't_hi', name: 'High prio', type: 'duration', target: 45, prio: 1, days: [true,true,true,true,true,true,true] },
        { id: 't_big', name: 'Too big task', type: 'duration', target: 180, prio: 2, days: [true,true,true,true,true,true,true] },
      ]}],
      planner: {
        settings: { dayStart: '08:00', dayEnd: '11:00', defaultDur: 30, minFreeMin: 10 },
        events: [
          { id: 'ev_fix', title: 'Fixed standup', cat: 'Work / College', start: '08:00', end: '09:00', dur: 60, fixed: true, rule: { type: 'daily' } }
        ],
        days: {
          [d]: { date: d, entries: { 'c1:t_lock': { cid: 'c1', tid: 't_lock', start: '09:30', end: '10:00', dur: 30, locked: true, source: 'manual' } } }
        }
      }
    };
    const gen = generateDayPlan(d, { mode: 'generate' });
    applyDayPlan(gen);
    const afterGen = collectDayItems(d);

    const regen = generateDayPlan(d, { mode: 'regenerate' });
    ({
      placedHi: gen.placed.find(x => x.tid === 't_hi'),
      unschedBig: gen.unscheduled.find(x => x.tid === 't_big'),
      preservedIds: regen.preserved.map(x => x.evId || x.tid),
      afterSchedTitles: afterGen.scheduled.map(x => x.title + '@' + x.start),
    })
  `, ctx);
  assert.equal(res.placedHi.start, '10:00');
  assert.equal(res.placedHi.end, '10:45');
  assert.ok(res.unschedBig.reason.includes('largest continuous free slot') || res.unschedBig.reason.includes('exceeds'));
  assert.ok(res.preservedIds.includes('ev_fix'), 'fixed personal routine must be preserved');
  assert.ok(res.preservedIds.includes('t_done'), 'completed task must be preserved');
  assert.ok(res.preservedIds.includes('t_lock'), 'locked task must be preserved');
});

test('adding a task into a free slot updates timetable and recalculates remaining free time', () => {
  const ctx = makeSandbox();
  const out = vm.runInContext(`
    U = 'slot@t.dev';
    const d = '2026-12-26';
    DB = {
      name: 'U', cats: [], goals: [], todos: {}, del: [],
      ch: [{ id: 'c1', name: 'Read', cat: 'Reading', status: 'active', start: d, end: '2026-12-31', logs: {}, tasks: [
        { id: 't1', name: 'Read chapter', type: 'duration', target: 30, days: [true,true,true,true,true,true,true] },
        { id: 't2', name: 'Long essay', type: 'duration', target: 120, days: [true,true,true,true,true,true,true] },
      ]}],
      planner: {
        settings: { dayStart: '08:00', dayEnd: '11:00', defaultDur: 30, minFreeMin: 10 },
        events: [
          { id: 'ev_1', title: 'Breakfast', cat: 'Meals', start: '08:00', end: '08:30', dur: 30, fixed: true, rule: { type: 'daily' } },
          { id: 'ev_2', title: 'Meeting', cat: 'Work / College', start: '10:00', end: '11:00', dur: 60, fixed: true, rule: { type: 'daily' } },
        ],
        days: {}
      }
    };
    const before = computeDayStats(d);
    const fits = getFittingUnscheduledTasks(d, 90);
    plOpenAddModal(d, '08:30', '10:00', 90, 'pick');
    plModalDraft.pickedKey = 'c1:t1';
    plDraftSyncEndFromDur(30);
    plSaveAddModal();
    const after = computeDayStats(d);
    ({
      beforeFree: before.freeMin,
      afterFree: after.freeMin,
      fitFlags: fits.map(x => ({ tid: x.tid, fits: x.fits })),
      scheduledAt830: after.items.scheduled.some(x => x.tid === 't1' && x.start === '08:30' && x.end === '09:00'),
    })
  `, ctx);
  assert.equal(out.beforeFree, 90);
  assert.equal(out.afterFree, 60);
  assert.equal(out.fitFlags.find(x => x.tid === 't1').fits, true);
  assert.equal(out.fitFlags.find(x => x.tid === 't2').fits, false);
  assert.equal(out.scheduledAt830, true);
});

test('date-specific override and recurring edit keep past completion records intact', () => {
  const ctx = makeSandbox();
  const res = vm.runInContext(`
    U = 'ov@t.dev';
    DB = {
      name: 'U', cats: [], goals: [], todos: {}, del: [],
      ch: [],
      planner: {
        settings: { dayStart: '06:00', dayEnd: '22:00', defaultDur: 30, minFreeMin: 10 },
        events: [
          { id: 'ev_1', title: 'Wake up', cat: 'Morning & Night', start: '06:30', end: '07:00', dur: 30, fixed: true, rule: { type: 'daily', date: '2026-12-20' }, overrides: {}, doneDates: { '2026-12-25': true } }
        ],
        days: {}
      }
    };
    plOpenEditModal('ev:ev_1', '2026-12-26');
    plModalDraft.scope = 'this';
    plModalDraft.start = '07:30';
    plModalDraft.end = '08:00';
    plModalDraft.dur = 30;
    plSaveEditModal();
    ({
      dec25: collectDayItems('2026-12-25').scheduled[0],
      dec26: collectDayItems('2026-12-26').scheduled[0],
      dec27: collectDayItems('2026-12-27').scheduled[0],
    })
  `, ctx);
  assert.equal(res.dec25.start, '06:30');
  assert.equal(res.dec25.done, true);
  assert.equal(res.dec26.start, '07:30');
  assert.equal(res.dec27.start, '06:30');
});

test('challenge task completion syncs with challenge logs while personal activity stays separate', () => {
  const ctx = makeSandbox();
  const res = vm.runInContext(`
    U = 'sync@t.dev';
    const d = '2026-12-26';
    DB = {
      name: 'U', cats: [], goals: [], todos: {}, del: [],
      ch: [{ id: 'c1', name: 'Habits', cat: 'Health', status: 'active', start: d, end: '2026-12-31', succ: { mode: 'pct', val: 100 }, logs: {}, tasks: [
        { id: 't1', name: 'Drink water', type: 'check', time: '09:00', end: '09:15', days: [true,true,true,true,true,true,true] }
      ]}],
      planner: {
        settings: { dayStart: '06:00', dayEnd: '22:00', defaultDur: 30, minFreeMin: 10 },
        events: [
          { id: 'ev_tea', title: 'Tea', cat: 'Meals', start: '10:00', end: '10:15', dur: 15, rule: { type: 'daily' }, doneDates: {}, overrides: {} }
        ],
        days: {}
      }
    };
    plCycleChallengeTask('c1', 't1', d); // '' -> 'done'
    const chStatusAfterPlanner = st(DB.ch[0], DB.ch[0].tasks[0], d);
    const chPctAfterPlanner = ds(DB.ch[0], d).pct;
    plTogglePersonal('ev_tea', d);
    // Complete from challenge side resets -> planner sees update too
    lg('c1', 't1', d, { s: 'no' });
    const plItemAfterChallenge = collectDayItems(d).scheduled.find(x => x.tid === 't1');
    ({
      chStatusAfterPlanner,
      chPctAfterPlanner,
      chLogCount: Object.keys(DB.ch[0].logs[d]).length,
      personalDone: DB.planner.events[0].doneDates[d],
      plItemAfterChallengeDone: plItemAfterChallenge.done,
    })
  `, ctx);
  assert.equal(res.chStatusAfterPlanner, 'done');
  assert.equal(res.chPctAfterPlanner, 100);
  assert.equal(res.chLogCount, 1);
  assert.equal(res.personalDone, true);
  assert.equal(res.plItemAfterChallengeDone, false);
});

test('offline planner persistence, tombstones, sync push, and cross-device apply', async () => {
  let pushedItems = [];
  const ctx = makeSandbox({
    online: false,
    fetchImpl: async (_url, opts) => {
      pushedItems = JSON.parse(opts.body).items;
      return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ rev: 500, items: [] }) };
    },
  });
  vm.runInContext(`
    U = 'off@t.dev'; TOKEN = 'tok';
    localStorage.setItem('ct_ls_' + U, '100');
    DB = {
      name: 'Off', cats: [], goals: [], todos: {}, ch: [], del: [],
      planner: {
        settings: { dayStart: '06:00', dayEnd: '22:00', defaultDur: 30, minFreeMin: 10, _u: 50 },
        events: [
          { id: 'ev_keep', title: 'Walk', cat: 'Personal', start: '07:00', end: '07:30', dur: 30, rule: { type: 'daily' }, _u: 50 },
          { id: 'ev_drop', title: 'Drop', cat: 'Personal', start: '08:00', end: '08:30', dur: 30, rule: { type: 'daily' }, _u: 50 },
        ],
        days: { '2026-12-26': { date: '2026-12-26', entries: {}, _u: 50 } }
      }
    };
    baseline();
    // Edit offline & delete ev_drop offline
    DB.planner.events[0].title = 'Brisk walk';
    DB.planner.events.splice(1, 1);
    DB.planner.settings.dayStart = '06:30';
    save();
  `, ctx);

  const saved = JSON.parse(ctx.store.get('ct_d_off@t.dev'));
  assert.ok(saved.planner.events[0]._u > 100);
  assert.ok(saved.planner.settings._u > 100);
  assert.ok(saved.del.some(d => d.kind === 'planner' && d.key === 'ev_drop'), 'deleted planner event must leave tombstone');

  // Reconnect and sync
  ctx.navigator.onLine = true;
  await vm.runInContext('syncNow()', ctx);
  assert.ok(pushedItems.some(i => i.kind === 'planner' && i.key === 'settings' && i.data.dayStart === '06:30'));
  assert.ok(pushedItems.some(i => i.kind === 'planner' && i.key === 'ev_keep' && i.data.title === 'Brisk walk'));
  assert.ok(pushedItems.some(i => i.kind === 'planner' && i.key === 'ev_drop' && i.deleted === true));

  // Cross-device apply brings remote updates and removes remotely deleted event
  vm.runInContext(`
    apply([
      { kind: 'planner', key: 'ev_remote', data: { id: 'ev_remote', title: 'Lunch', cat: 'Meals', start: '12:30', end: '13:00', dur: 30, rule: { type: 'daily' } }, updated_at: 9999999999999, deleted: false },
      { kind: 'planner', key: 'ev_keep', data: {}, updated_at: 9999999999999, deleted: true },
    ]);
  `, ctx);
  const ids = vm.runInContext('DB.planner.events.map(e => e.id)', ctx);
  assert.deepEqual(Array.from(ids), ['ev_remote']);
});

test('planner daily, weekly, and today preview render without errors', () => {
  const ctx = makeSandbox();
  const html = vm.runInContext(`
    DB = { name: 'Ana', cats: [], goals: [], todos: {}, ch: [], del: [], planner: { settings: { ...PLANNER_DEFAULT_SETTINGS }, events: [], days: {} } };
    plView = 'daily';
    const dHtml = planner();
    plView = 'weekly';
    const wHtml = planner();
    const pHtml = plannerTodayPreview();
    ({ dLen: dHtml.length, wLen: wHtml.length, pLen: pHtml.length, hasFullWeek: dHtml.includes('Full Week'), hasPrint: dHtml.includes('Print'), hasGrid: wHtml.includes('pl-week-grid'), hasPreview: pHtml.includes('Today’s Timetable') })
  `, ctx);
  assert.ok(html.dLen > 500 && html.wLen > 500 && html.pLen > 100);
  assert.equal(html.hasFullWeek, true);
  assert.equal(html.hasPrint, true);
  assert.equal(html.hasGrid, true);
  assert.equal(html.hasPreview, true);
});

// Decode exactly one layer of HTML entities before executing the actual inline button handler.
function clickRenderedButton(ctx, label) {
  const html = ctx.elements.get('app').innerHTML;
  const buttons = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
  const found = buttons.find(([, attrs, content]) => content.replace(/<[^>]*>/g, '').trim() === label && attrs.includes('onclick='));
  assert.ok(found, 'Missing real rendered button: ' + label);
  const handler = /onclick="([^"]*)"/.exec(found[1])?.[1];
  assert.ok(handler, 'Missing handler: ' + label);
  const decoded = handler.replace(/&(?:quot|amp|lt|gt);/g, e => ({'&quot;':'"','&amp;':'&','&lt;':'<','&gt;':'>'}[e]));
  vm.runInContext(decoded, ctx);
}

test('full app boot: dashboard Open Planner, add, edit, completion, and Full Week buttons execute real handlers', () => {
  const ctx = makeSandbox({ fullApp: true });
  assert.match(ctx.elements.get('app').innerHTML, /Today’s Timetable/);
  clickRenderedButton(ctx, 'Open Planner ›');
  assert.equal(vm.runInContext('route', ctx), 'planner');
  assert.match(ctx.elements.get('app').innerHTML, /Daily Planner/);
  clickRenderedButton(ctx, '＋ Add Task');
  assert.equal(vm.runInContext('plModal.type', ctx), 'add');
  assert.equal(vm.runInContext('plModalDraft.mode', ctx), 'personal');
  assert.equal(vm.runInContext('plModalDraft.dur', ctx), 30);
  vm.runInContext("plModalDraft.pTitle = 'Morning reading'", ctx);
  clickRenderedButton(ctx, 'Save to timetable');
  assert.match(ctx.elements.get('app').innerHTML, /Morning reading/);
  clickRenderedButton(ctx, 'Edit');
  assert.equal(vm.runInContext('plModal.type', ctx), 'edit');
  vm.runInContext("plModalDraft.title = 'Evening reading'", ctx);
  clickRenderedButton(ctx, 'Save changes');
  assert.equal(vm.runInContext('DB.planner.events[0].title', ctx), 'Evening reading');
  // Use the real completion control, then inspect durable local storage.
  const html = ctx.elements.get('app').innerHTML;
  const handler = /<button class="pl-chk [^"]*" onclick="([^"]*)"/.exec(html)?.[1];
  assert.ok(handler);
  vm.runInContext(handler.replace(/&quot;/g,'"'), ctx);
  assert.equal(vm.runInContext('DB.planner.events[0].doneDates[today()]', ctx), true);
  clickRenderedButton(ctx, 'Full Week');
  assert.match(ctx.elements.get('app').innerHTML, /Weekly Timetable/);
  assert.match(ctx.elements.get('app').innerHTML, /pl-week-grid/);
  assert.match(ctx.elements.get('app').innerHTML, /pl-week-free/);
  const cached = JSON.parse(ctx.store.get('ct_d_ui@example.test'));
  assert.equal(cached.planner.events[0].title, 'Evening reading');
  assert.equal(Object.values(cached.planner.events[0].doneDates)[0], true);
});

test('free slot uses only task duration, and rejects overflow without saving', () => {
  const ctx = makeSandbox();
  const out = vm.runInContext(`
    U='slots@example.test';
    const d=today();
    DB={name:'Test',cats:[],goals:[],todos:{},del:[],ch:[{id:'c',name:'Study',cat:'Study',status:'active',start:d,end:add(d,5),logs:{},tasks:[
      {id:'a',name:'Read',type:'duration',target:45,dur:45,days:[true,true,true,true,true,true,true]}
    ]}],planner:{settings:{dayStart:'08:00',dayEnd:'12:00',defaultDur:30,minFreeMin:10},events:[],days:{}}};
    plOpenAddModal(d,'08:00','12:00',240,'pick');
    const defaults={start:plModalDraft.start,end:plModalDraft.end,dur:plModalDraft.dur};
    plModalDraft.end='12:30';
    plSaveAddModal();
    const blocked=plModal !== null && !DB.planner.days[d];
    plModalDraft.end='08:45';
    plSaveAddModal();
    ({defaults,blocked,free:computeDayStats(d).freeMin,scheduled:collectDayItems(d).scheduled[0].end});
  `,ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(out.defaults)), {start:'08:00',end:'08:45',dur:45});
  assert.equal(out.blocked,true);
  assert.equal(out.free,195);
  assert.equal(out.scheduled,'08:45');
});

test('weekly filter keeps hidden busy time and only exposes true free-slot actions', () => {
  const ctx=makeSandbox();
  const out=vm.runInContext(`
    U='weekly@example.test';
    const d=today();
    DB={name:'Test',cats:[],todos:{},goals:[],ch:[],del:[],planner:{settings:{dayStart:'08:00',dayEnd:'12:00',defaultDur:30,minFreeMin:10},events:[
      {id:'one',title:'Lunch',cat:'Meals',start:'09:00',end:'10:00',dur:60,rule:{type:'daily'}},
      {id:'two',title:'Practice',cat:"Today's focus",start:'10:00',end:'11:00',dur:60,rule:{type:'daily'}}
    ],days:{}}};
    plDate=d;plView='weekly';plCat="Today's focus";
    const html=planner();
    ({html,free:computeDayStats(d).freeMin});
  `,ctx);
  assert.match(out.html,/pl-week-busy/);
  assert.match(out.html,/plSetCat\(&quot;Today's focus&quot;\)/);
  assert.match(out.html,/,'08:00','09:00',60,'pick'/);
  assert.match(out.html,/,'11:00','12:00',60,'pick'/);
  assert.doesNotMatch(out.html,/,'09:00','10:00',60,'pick'/);
  assert.doesNotMatch(out.html,/pl-hour-slot[^>]*onclick/);
  assert.equal(out.free,120);
});

test('date-only challenge edit preserves recurrence duration and priority, and counts short gaps as free time', () => {
  const ctx=makeSandbox();
  const out=vm.runInContext(`
    U='date@example.test';
    const d=today(),next=add(d,1);
    DB={name:'Test',cats:[],goals:[],todos:{},del:[],ch:[{id:'c',name:'Study',cat:'Study',status:'active',start:d,end:add(d,5),logs:{},tasks:[
      {id:'t',name:'Practice',type:'check',time:'08:05',end:'08:35',dur:30,prio:2,days:[true,true,true,true,true,true,true]}
    ]}],planner:{settings:{dayStart:'08:00',dayEnd:'09:00',defaultDur:30,minFreeMin:10},events:[],days:{}}};
    const before=computeDayStats(d);
    plOpenEditModal('ch:c:t',d);
    plModalDraft.start='08:00';plModalDraft.end='08:45';plModalDraft.prio=1;plModalDraft.scope='this';
    plSaveEditModal();
    const a=collectDayItems(d).scheduled[0],b=collectDayItems(next).scheduled[0];
    ({beforeFree:before.freeMin,beforeSlots:before.freeSlots.length,ad:a.dur,ap:a.prio,bd:b.dur,bp:b.prio});
  `,ctx);
  assert.equal(out.beforeFree,30);
  assert.equal(out.beforeSlots,1);
  assert.equal(out.ad,45);
  assert.equal(out.ap,1);
  assert.equal(out.bd,30);
  assert.equal(out.bp,2);
});

test('actual app planner generates a challenge schedule, completes the linked task, and persists the original challenge log', () => {
  const ctx=makeSandbox({fullApp:true});
  vm.runInContext(`
    const ch=blank();ch.id='learn';ch.name='Learning';ch.cat='Study';
    const task=tk('Practice Python','check');task.id='code';task.dur=60;
    ch.tasks=[task];DB.ch.push(ch);save();render();
  `,ctx);
  clickRenderedButton(ctx,'Open Planner ›');
  assert.match(ctx.elements.get('app').innerHTML,/Practice Python/);
  clickRenderedButton(ctx,'Generate');
  assert.equal(vm.runInContext('plModal.type',ctx),'preview');
  clickRenderedButton(ctx,'Apply timetable');
  assert.equal(vm.runInContext("collectDayItems(today()).scheduled.find(x=>x.tid==='code').dur",ctx),60);
  clickRenderedButton(ctx,'Mark');
  assert.equal(vm.runInContext("DB.ch[0].logs[today()].code.s",ctx),'done');
  const cache=JSON.parse(ctx.store.get('ct_d_ui@example.test'));
  assert.equal(Object.values(cache.ch[0].logs)[0].code.s,'done');
});

test('flexible morning/night/anytime routines stay outside reserved time and generation and count in daily/weekly completion', () => {
  const ctx=makeSandbox();
  const out=vm.runInContext(`
    U='routines@test.dev';const d=today();
    DB={name:'R',cats:[],goals:[],ch:[{id:'c',name:'Skin',cat:'Skincare',status:'active',start:d,end:add(d,7),logs:{[d]:{face:{s:'done'}}},tasks:[
      {id:'face',name:'Face wash',type:'check',routine:'morning',dur:5,days:[true,true,true,true,true,true,true]},
      {id:'read',name:'Read',type:'check',routine:'anytime',dur:15,days:[true,true,true,true,true,true,true]},
      {id:'study',name:'Study',type:'check',dur:45,days:[true,true,true,true,true,true,true]}
    ]}],todos:{},del:[],planner:{settings:{dayStart:'06:00',dayEnd:'10:00',defaultDur:30,minFreeMin:10},events:[
      {id:'ev_night',title:'Brush teeth',cat:'Morning & Night',routine:'night',dur:5,rule:{type:'daily',date:d},doneDates:{}}
    ],days:{}}};
    const before=computeDayStats(d),gen=generateDayPlan(d);
    applyDayPlan(gen);
    const after=computeDayStats(d), regen=generateDayPlan(d,{mode:'regenerate'}), week=computeWeekStats(weekStartMon(d));
    ({routines:before.items.routines.map(x=>x.routine).sort(),beforeFree:before.freeMin,afterFree:after.freeMin,
      initialCompletion:before.completed,initialTotal:before.totalPlanned,placed:gen.placed.map(x=>x.tid),regen:regen.placed.map(x=>x.tid),
      afterTotal:after.totalPlanned,afterRoutineEstimate:after.routineEstimateMin,weekRoutine:week.totalRoutines,
      dayHasGroups:planner().includes('Morning routine')&&planner().includes('Night routine')&&planner().includes('Anytime today')});
  `,ctx);
  assert.deepEqual(Array.from(out.routines),['anytime','morning','night']);
  assert.deepEqual(Array.from(out.placed),['study']);assert.deepEqual(Array.from(out.regen),['study']);
  assert.equal(out.beforeFree,240);assert.equal(out.afterFree,195);assert.equal(out.afterRoutineEstimate,25);
  assert.equal(out.initialCompletion,1);assert.equal(out.initialTotal,3);assert.equal(out.afterTotal,4);assert.ok(out.weekRoutine>=3);assert.ok(out.dayHasGroups);
});

test('actual app adds daily personal morning routine, marks complete, skips one date and restores it without history loss', () => {
  const ctx=makeSandbox({fullApp:true});
  clickRenderedButton(ctx,'Open Planner ›');clickRenderedButton(ctx,'＋ Add morning activity');
  assert.equal(vm.runInContext('plModalDraft.routine',ctx),'morning');
  assert.equal(vm.runInContext('plModalDraft.pRule',ctx),'daily');
  assert.doesNotMatch(ctx.elements.get('app').innerHTML,/id="pl_m_start"/);
  vm.runInContext("plModalDraft.pTitle='Brush teeth';plModalDraft.dur=3",ctx);
  clickRenderedButton(ctx,'Save to timetable');
  const uid=vm.runInContext("DB.planner.events[0].id",ctx);
  vm.runInContext(`plTogglePersonal('${uid}',today());plOpenEditModal('ev:${uid}',today());plRemoveFromModal()`,ctx);
  assert.equal(vm.runInContext("collectDayItems(today()).routines.length",ctx),0);
  assert.equal(vm.runInContext("collectDayItems(add(today(),1)).routines.length",ctx),1);
  clickRenderedButton(ctx,'Restore');
  assert.equal(vm.runInContext("collectDayItems(today()).routines[0].done",ctx),true);
  assert.equal(vm.runInContext("collectDayItems(today()).routines[0].dur",ctx),3);
  clickRenderedButton(ctx,'Full Week');assert.match(ctx.elements.get('app').innerHTML,/Flexible routines · this week/);
});

test('convert an existing challenge task to routine for one day or recurring, with original completion log preserved', () => {
  const ctx=makeSandbox({fullApp:true});
  const result=vm.runInContext(`
    const d=today(), tomorrow=add(d,1);
    const c=blank();c.id='skin';c.name='Skin';const task=tk('Face wash','check','','','07:00','07:05');task.id='face';
    c.tasks=[task];c.logs[d]={face:{s:'done'}};DB.ch.push(c);save();openPlanner(d,'daily');
    plOpenEditModal('ch:skin:face',d);plModalDraft.routine='morning';plSaveEditModal();
    const dayOnly=collectDayItems(d).routines[0]?.uid, tomorrowTime=collectDayItems(tomorrow).scheduled[0]?.start;
    plOpenEditModal('ch:skin:face',d);plModalDraft.scope='all';plSaveEditModal();
    const recur=collectDayItems(tomorrow).routines[0]?.routine;
    const logStatus=c.logs[d].face.s, timed=task.time, originalCount=c.tasks.length;
    plOpenEditModal('ch:skin:face',tomorrow);plModalDraft.routine='';plModalDraft.start='08:00';plModalDraft.end='08:05';plSaveEditModal();
    const timedDay=collectDayItems(tomorrow).scheduled[0]?.start, following=collectDayItems(add(d,2)).routines[0]?.routine;
    ({dayOnly,tomorrowTime,recur,logStatus,timed,originalCount,timedDay,following});
  `,ctx);
  assert.equal(result.dayOnly,'ch:skin:face');assert.equal(result.tomorrowTime,'07:00');assert.equal(result.recur,'morning');
  assert.equal(result.logStatus,'done');assert.equal(result.timed,'');assert.equal(result.originalCount,1);assert.equal(result.timedDay,'08:00');assert.equal(result.following,'morning');
});

test('remove one date or all dates from timetable, prevent regeneration and restore exact day schedule without deleting task or reminders', () => {
  const ctx=makeSandbox({fullApp:true});
  const result=vm.runInContext(`
    const d=today(),tomorrow=add(d,1);
    const c=blank();c.id='c1';c.name='Test';const t=tk('Practice','check','','','07:00','07:30');t.id='t1';c.tasks=[t];DB.ch.push(c);c.logs[d]={t1:{s:'done'}};save();
    openPlanner(d,'daily');plOpenEditModal('ch:c1:t1',d);plModalDraft.start='08:00';plModalDraft.end='08:30';plSaveEditModal();
    plOpenEditModal('ch:c1:t1',d);plRemoveFromModal();
    const todayHidden=collectDayItems(d).hidden.length,otherVisible=collectDayItems(tomorrow).scheduled.length;
    const gen=generateDayPlan(d,{mode:'regenerate'});applyDayPlan(gen);
    const notReinserted=collectDayItems(d).all.length===0;
    plRestoreChallengeTask('c1','t1',d);
    const restoredTime=collectDayItems(d).scheduled[0]?.start;
    plOpenEditModal('ch:c1:t1',tomorrow);plModalDraft.scope='all';plRemoveFromModal();
    const allHidden=collectDayItems(d).hidden.length+collectDayItems(tomorrow).hidden.length;
    const noGenerated=generateDayPlan(tomorrow,{mode:'regenerate'}).placed.length;
    const original=t.time,remOn=t.remOn,log=c.logs[d].t1.s;
    plRestoreChallengeTask('c1','t1',tomorrow);
    ({todayHidden,otherVisible,notReinserted,restoredTime,allHidden,noGenerated,original,remOn,log,restoredOther:collectDayItems(tomorrow).scheduled[0]?.start});
  `,ctx);
  assert.equal(result.todayHidden,1);assert.equal(result.otherVisible,1);assert.equal(result.notReinserted,true);assert.equal(result.restoredTime,'08:00');
  assert.equal(result.allHidden,2);assert.equal(result.noGenerated,0);assert.equal(result.original,'07:00');assert.equal(result.remOn,true);assert.equal(result.log,'done');assert.equal(result.restoredOther,'07:00');
});

test('actual challenge creation form sets flexible routine and hidden flag without affecting challenge due status', () => {
  const ctx=makeSandbox({fullApp:true});
  const result=vm.runInContext(`
    newC();F.name='My routines';F.tasks=[tk('Face wash','check','','','06:00','06:05')];
    setTaskTimingMode(0,'morning');
    const html=form(), task=F.tasks[0];task.plannerHidden=true;
    saveF();const c=DB.ch[0], d=today();
    ({formHas:html.includes('Morning routine'),time:task.time,remOn:task.remOn,due:sched(c,d).length,hidden:collectDayItems(d).hidden.length});
  `,ctx);
  assert.equal(result.formHas,true);assert.equal(result.time,'');assert.equal(result.remOn,false);assert.equal(result.due,1);assert.equal(result.hidden,1);
});

test('flexible tasks, hidden dates, and routine completion round-trip through offline sync payload', async () => {
  let pushed=[];
  const ctx=makeSandbox({online:false,fetchImpl:async(_url,opt)=>{
    pushed=JSON.parse(opt.body).items;
    return {ok:true,status:200,headers:{get:()=>''},json:async()=>({rev:500,items:[]})};
  }});
  vm.runInContext(`
    U='routine-sync@test.dev';TOKEN='tok';const d=today();
    DB={name:'R',cats:[],ch:[{id:'c',name:'Skin',cat:'Skincare',status:'active',start:d,end:add(d,5),logs:{},tasks:[{id:'t',name:'Wash',type:'check',routine:'morning',days:[true,true,true,true,true,true,true]}]}],todos:{},goals:[],del:[],planner:{settings:{...PLANNER_DEFAULT_SETTINGS},events:[],days:{}}};
    localStorage.setItem('ct_ls_'+U,'100');baseline();
    plOpenEditModal('ch:c:t',d);plRemoveFromModal();
    plOpenAddModal(d,'','',null,'personal','Morning & Night','night');plModalDraft.pTitle='Brush';plSaveAddModal();
    plTogglePersonal(DB.planner.events[0].id,d);
    DB.ch[0].tasks[0].plannerHidden=true;save();
  `,ctx);
  const cached=JSON.parse(ctx.store.get('ct_d_routine-sync@test.dev'));
  assert.equal(cached.ch[0].tasks[0].plannerHidden,true);assert.equal(cached.planner.events[0].routine,'night');
  ctx.navigator.onLine=true;await vm.runInContext('syncNow()',ctx);
  const challenge=pushed.find(i=>i.kind==='challenge'&&i.key==='c');
  const event=pushed.find(i=>i.kind==='planner'&&i.key.startsWith('ev_'));
  const day=pushed.find(i=>i.kind==='planner'&&i.key.startsWith('day_'));
  assert.ok(challenge?.data.tasks[0].plannerHidden);
  assert.ok(event?.data.doneDates);assert.equal(event.data.routine,'night');assert.ok(day?.data.entries['c:t'].hidden);
  const other=makeSandbox();
  vm.runInContext("U='other@test.dev';DB={name:'Other',cats:[],goals:[],todos:{},del:[],ch:[]};baseline()",other);
  other.remote=pushed;
  vm.runInContext('apply(remote)',other);
  assert.equal(vm.runInContext("collectDayItems(today()).routines[0].routine",other),'night');
  assert.equal(vm.runInContext("collectDayItems(today()).routines[0].done",other),true);
  assert.equal(vm.runInContext("collectDayItems(today()).hidden.length",other),1);
});

test('adding existing timed challenge task to morning routine moves only selected date and no duplicate task is created', () => {
  const ctx=makeSandbox({fullApp:true});
  const out=vm.runInContext(`
    const d=today(),c=blank();c.id='c1';c.name='Skin';const t=tk('Cleanse','check','','','07:00','07:05');t.id='t1';c.tasks=[t];DB.ch.push(c);save();openPlanner(d,'daily');
    plOpenAddModal(d,'','',null,'personal','Morning & Night','morning');plModalDraft.mode='pick';
    const choices=plAvailableExisting(d,0,'morning');
    plPickExisting('c1:t1',5,true);plSaveAddModal();
    const now=collectDayItems(d),next=collectDayItems(add(d,1));
    ({choices:choices.map(t=>t.eKey),routine:now.routines[0]?.routine,scheduled:now.scheduled.length,nextTime:next.scheduled[0]?.start,taskCount:c.tasks.length});
  `,ctx);
  assert.deepEqual(Array.from(out.choices),['c1:t1']);assert.equal(out.routine,'morning');assert.equal(out.scheduled,0);assert.equal(out.nextTime,'07:00');assert.equal(out.taskCount,1);
});

test('stale automatic generation preview cannot place a task that became flexible or hidden before approval', () => {
  const ctx=makeSandbox();
  const out=vm.runInContext(`
    U='stale@test.dev';const d=today();
    DB={name:'T',cats:[],goals:[],todos:{},del:[],ch:[{id:'c',name:'Study',cat:'Study',status:'active',start:d,end:add(d,5),logs:{},tasks:[{id:'t',name:'Read',type:'check',dur:30,days:[true,true,true,true,true,true,true]}]}]};
    plDate=d;plPreviewGenerate('generate');const originally=plModal.preview.placed.length;
    DB.ch[0].tasks[0].routine='anytime';save();plApplyPreview();
    const previewRevised=plModal?.type==='preview'&&plModal.preview.placed.length===0;
    plApplyPreview();
    ({originally,previewRevised,routine:collectDayItems(d).routines.length,scheduled:collectDayItems(d).scheduled.length});
  `,ctx);
  assert.equal(out.originally,1);assert.equal(out.previewRevised,true);assert.equal(out.routine,1);assert.equal(out.scheduled,0);
});


test('one-time personal activity can be removed and restored without loss; recurring hide-all preserves history and explicit deletion creates tombstone', () => {
  const ctx=makeSandbox({fullApp:true});
  const out=vm.runInContext(`
    const d=today();openPlanner(d,'daily');
    plOpenAddModal(d,'','',null,'personal','Personal','anytime');plModalDraft.pTitle='Personal errand';plModalDraft.pRule='once';plSaveAddModal();
    const once=DB.planner.events[0];plTogglePersonal(once.id,d);
    plOpenEditModal('ev:'+once.id,d);plRemoveFromModal();
    const hiddenOnce=collectDayItems(d).hidden.some(x=>x.evId===once.id);
    plRestorePersonal(once.id,d);const restoredDone=collectDayItems(d).routines.find(x=>x.evId===once.id).done;
    plOpenAddModal(d,'','',null,'personal','Morning & Night','night');plModalDraft.pTitle='Brush';plSaveAddModal();
    const recurring=DB.planner.events[1];plTogglePersonal(recurring.id,d);plOpenEditModal('ev:'+recurring.id,d);plModalDraft.scope='all';plRemoveFromModal();
    const hiddenAll=collectDayItems(add(d,1)).hidden.some(x=>x.evId===recurring.id&&x.hiddenAll);
    plRestorePersonal(recurring.id,d);const recurDone=collectDayItems(d).routines.find(x=>x.evId===recurring.id).done;
    plOpenEditModal('ev:'+recurring.id,d);plModalDraft.scope='all';plDeletePersonalFromModal();
    ({hiddenOnce,restoredDone,hiddenAll,recurDone,remaining:DB.planner.events.length,tombstone:DB.del.some(x=>x.kind==='planner'&&x.key===recurring.id)});
  `,ctx);
  assert.equal(out.hiddenOnce,true);assert.equal(out.restoredDone,true);assert.equal(out.hiddenAll,true);assert.equal(out.recurDone,true);assert.equal(out.remaining,1);assert.equal(out.tombstone,true);
});

test('demo boots the actual app with no backend calls even with a cached real session', async () => {
  let requests=0;
  const ctx=makeSandbox({fullApp:true,demo:true,online:true,fetchImpl:async()=>{requests++;throw new Error('Backend unavailable')}});
  const initialReal=JSON.stringify([...ctx.store]);
  assert.equal(vm.runInContext('DEMO && TOKEN===null && U==="__demo__" && DB.name==="Demo Explorer"',ctx),true);
  const html=()=>ctx.elements.get('app').innerHTML;
  assert.match(html(),/Interactive demo/);
  assert.match(html(),/30-Day Learning Challenge/);
  assert.doesNotMatch(html(),/UI Tester/);
  clickRenderedButton(ctx,'Open Planner ›');
  assert.match(html(),/Morning routine/);
  assert.match(html(),/Night routine/);
  clickRenderedButton(ctx,'Full Week');
  assert.equal(vm.runInContext('plView',ctx),'weekly');
  for(const route of ['list','todo','goals','me','hist']) {
    vm.runInContext(`go('${route}')`,ctx);
    assert.match(html(),/Interactive demo/);
  }
  vm.runInContext("go('me')",ctx);
  assert.doesNotMatch(html(),/Permanently delete account|Change password|ui@example.test/);
  assert.match(html(),/Cloud sync, password management/);
  vm.runInContext("go('det','demo_study','today')",ctx);
  assert.match(html(),/30-Day Learning Challenge/);
  await vm.runInContext("syncNow()",ctx);
  await assert.rejects(vm.runInContext("api('/health')",ctx),/Demo mode/);
  await ctx.listeners.get('online')();
  ctx.listeners.get('pagehide')();
  assert.equal(requests,0);
  assert.equal(JSON.stringify([...ctx.store]),initialReal);
});

test('demo edits persist only in its tab session and reset preserves the real account', async () => {
  const session=new Map();
  const ctx=makeSandbox({fullApp:true,demo:true,online:true,demoSession:session,fetchImpl:async()=>{throw new Error('must not fetch')}});
  const initialReal=JSON.stringify([...ctx.store]);
  vm.runInContext(`
    const demoC=DB.ch[0], demoT=demoC.tasks[1];
    lg(demoC.id,demoT.id,today(),{v:45});
    plTogglePersonal('ev_demo_breakfast',today());
    DB.name='Edited demo'; save();
    queueSync();
  `,ctx);
  ctx.listeners.get('pagehide')();
  assert.equal(vm.runInContext("st(DB.ch[0],DB.ch[0].tasks[1],today())",ctx),'done');
  assert.equal(vm.runInContext("DB.planner.events[0].doneDates[today()]",ctx),true);
  const reloaded=makeSandbox({fullApp:true,demo:true,demoSession:session});
  assert.equal(vm.runInContext('DB.name',reloaded),'Edited demo');
  assert.equal(vm.runInContext("st(DB.ch[0],DB.ch[0].tasks[1],today())",reloaded),'done');
  vm.runInContext('demoReset()',ctx);
  assert.equal(vm.runInContext('DB.name',ctx),'Demo Explorer');
  assert.equal(vm.runInContext("st(DB.ch[0],DB.ch[0].tasks[1],today())",ctx),'no');
  assert.equal(JSON.stringify([...ctx.store]),initialReal);
  assert.equal(JSON.parse(session.get('ct_demo_v1')).db.name,'Demo Explorer');
});

test('logged-out real app offers demo and explains backend startup or unavailability', async () => {
  let release, request;
  const ctx=makeSandbox({fullApp:true,signedIn:false,online:true,fetchImpl:(url,opt)=>{
    request={url,opt};
    return new Promise(resolve=>{release=resolve});
  }});
  const html=()=>ctx.elements.get('app').innerHTML;
  assert.match(html(),/app\/\?demo=1/);
  vm.runInContext("_setAuthMode('up')",ctx);
  ctx.elements.set('ae',{value:'sample@example.test'});
  ctx.elements.set('an',{value:'Sample Name'});
  ctx.elements.set('ap',{value:'test-password'});
  const pending=vm.runInContext('auth()',ctx);
  assert.match(html(),/Connecting to the server/);
  assert.equal(JSON.parse(request.opt.body).name,'Sample Name');
  release({ok:false,status:503,headers:{get:()=>''},json:async()=>{throw new SyntaxError('HTML')}});
  await pending;
  assert.match(html(),/server may be starting or temporarily unavailable/);
  assert.match(html(),/Sample Name/);
  assert.match(html(),/Try live demo/);
  assert.equal(vm.runInContext('DEMO',ctx),false);
});
