/* Smart Daily & Weekly Planner — pure deterministic scheduling, recurrence, free-time, and statistics engine.
   Zero AI, zero paid APIs, zero duplicate task records. Works offline and in Node.js unit tests. */

const PLANNER_DEFAULT_SETTINGS = {
  dayStart: '06:00',
  dayEnd: '22:30',
  slotMin: 30,
  defaultDur: 30,
  minFreeMin: 10,
  weekStartsOn: 1, // Monday = 1
};

// Explicit flexible routines never reserve a clock interval or enter the auto scheduler.
const PL_ROUTINE_GROUPS = [
  {key:'morning', label:'Morning routine', hint:'After waking up · no fixed time'},
  {key:'anytime', label:'Anytime today', hint:'Complete when convenient · no fixed time'},
  {key:'night', label:'Night routine', hint:'Before going to bed · no fixed time'},
];
function plannerRoutine(value) {
  return PL_ROUTINE_GROUPS.some(g => g.key === value) ? value : '';
}
function plannerRoutineLabel(value) {
  return PL_ROUTINE_GROUPS.find(g => g.key === value)?.label || '';
}
function plannerTimingOptions(value, allowAuto = false) {
  const options = [['','Fixed time'], ...(allowAuto ? [['auto','Unscheduled / auto-schedule']] : []), ...PL_ROUTINE_GROUPS.map(g => [g.key,g.label])];
  return options.map(([k,l]) => `<option value="${k}" ${value===k?'selected':''}>${l}</option>`).join('');
}

const PERSONAL_CATEGORIES = [
  { name: 'Morning & Night', color: '#e6c6b1', dot: '#b9795f' },
  { name: 'Meals', color: '#f2dcc2', dot: '#c98b55' },
  { name: 'Work / College', color: '#d7e2ec', dot: '#5d7c99' },
  { name: 'Travel', color: '#e3e8dc', dot: '#6e8c68' },
  { name: 'Breaks', color: '#f3e5e0', dot: '#c68d84' },
  { name: 'Appointments', color: '#e8dced', dot: '#8d6d9e' },
  { name: 'Household', color: '#efe5d2', dot: '#b08f54' },
  { name: 'Leisure', color: '#dbece4', dot: '#5a947a' },
  { name: 'Personal', color: '#eadad2', dot: '#a36e5c' },
];

const CHALLENGE_CATEGORY_COLORS = {
  'Skincare': { bg: '#f6e1e4', dot: '#c97b84' },
  'Fitness': { bg: '#dcece0', dot: '#5d8e6b' },
  'Weight Management': { bg: '#e1ebd9', dot: '#6d8c54' },
  'Study': { bg: '#dae4f0', dot: '#56799e' },
  'Productivity': { bg: '#f3e6c8', dot: '#b68938' },
  'Health': { bg: '#d8ecea', dot: '#4d8a84' },
  'Self-Care': { bg: '#eee0ef', dot: '#8d6992' },
  'Reading': { bg: '#efe2d0', dot: '#a87c4b' },
  'Skill Development': { bg: '#dde2f2', dot: '#626fa3' },
  'Career Development': { bg: '#e5e0d8', dot: '#7a6c5a' },
  'Financial Goals': { bg: '#e0ecda', dot: '#658852' },
  'Personal Development': { bg: '#f2e0d4', dot: '#b5724e' },
  'Custom Challenge': { bg: '#ede0d8', dot: '#9a6e59' },
};

const _CUSTOM_COLOR_POOL = [
  { bg: '#f2e2d4', dot: '#b8764f' },
  { bg: '#dde9e2', dot: '#5b8a6f' },
  { bg: '#e5e0f0', dot: '#78679c' },
  { bg: '#f0e8d0', dot: '#a6873b' },
  { bg: '#dce6ed', dot: '#577b93' },
  { bg: '#f2dce0', dot: '#b06c79' },
];

function plannerCatColor(catName, isPersonal = false) {
  if (isPersonal) {
    const p = PERSONAL_CATEGORIES.find(x => x.name.toLowerCase() === String(catName || '').toLowerCase());
    if (p) return { bg: p.color, dot: p.dot };
  }
  const exact = Object.hasOwn(CHALLENGE_CATEGORY_COLORS, catName) ? CHALLENGE_CATEGORY_COLORS[catName] : null;
  if (exact) return exact;
  const p = PERSONAL_CATEGORIES.find(x => x.name.toLowerCase() === String(catName || '').toLowerCase());
  if (p) return { bg: p.color, dot: p.dot };
  const idx = Math.abs([...String(catName || 'x')].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 0)) % _CUSTOM_COLOR_POOL.length;
  return _CUSTOM_COLOR_POOL[idx];
}

function ensurePlanner() {
  if (!DB) return null;
  if (!DB.planner || typeof DB.planner !== 'object') {
    DB.planner = { settings: { ...PLANNER_DEFAULT_SETTINGS }, events: [], days: {} };
  }
  DB.planner.settings = { ...PLANNER_DEFAULT_SETTINGS, ...(DB.planner.settings || {}) };
  if (!Array.isArray(DB.planner.events)) DB.planner.events = [];
  if (!DB.planner.days || typeof DB.planner.days !== 'object') DB.planner.days = {};
  return DB.planner;
}

/* ---------- Time & Date Utilities ---------- */

function toMin(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]), mn = Number(m[2]);
  if (h < 0 || h > 23 || mn < 0 || mn > 59) return null;
  return h * 60 + mn;
}

function fromMin(total) {
  const clamped = Math.max(0, Math.min(1439, Math.round(total)));
  return pad(Math.floor(clamped / 60)) + ':' + pad(clamped % 60);
}

function fmtTime12(hhmm) {
  const m = toMin(hhmm);
  if (m === null) return '';
  const h24 = Math.floor(m / 60), mn = m % 60;
  const ap = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${pad(mn)} ${ap}`;
}

function fmtDur(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}

function validTimeRange(startStr, endStr) {
  const s = toMin(startStr), e = toMin(endStr);
  if (s === null) return { ok: false, error: 'Please select a valid start time.' };
  if (e === null) return { ok: false, error: 'Please select a valid end time.' };
  if (e <= s) return { ok: false, error: 'End time must be after start time.' };
  return { ok: true, startMin: s, endMin: e, dur: e - s };
}

function weekStartMon(dateStr) {
  const d = pd(dateStr);
  const wd = d.getDay(); // 0=Sun..6=Sat
  const shift = wd === 0 ? -6 : 1 - wd;
  return add(dateStr, shift);
}

function weekDates(monDateStr) {
  const start = weekStartMon(monDateStr);
  return [0, 1, 2, 3, 4, 5, 6].map(i => add(start, i));
}

function formatDayShort(dateStr) {
  const d = pd(dateStr);
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return names[d.getDay()];
}

function formatMonthDay(dateStr) {
  const d = pd(dateStr);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatFullDate(dateStr) {
  const d = pd(dateStr);
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

function formatWeekRange(monDateStr) {
  const dates = weekDates(monDateStr);
  const a = pd(dates[0]), b = pd(dates[6]);
  const sameMonth = a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
  if (sameMonth) {
    return `${a.toLocaleDateString(undefined, { month: 'long' })} ${a.getDate()}–${b.getDate()}, ${a.getFullYear()}`;
  }
  return `${formatMonthDay(dates[0])} – ${formatMonthDay(dates[6])}, ${b.getFullYear()}`;
}

/* ---------- Recurrence Evaluators ---------- */

function isTaskDue(c, t, dateStr) {
  if (!c || !t || !dateStr) return false;
  if (c.start && dateStr < c.start) return false;
  if (c.end && dateStr > c.end) return false;
  if (t.off && dateStr >= t.off) return false;
  if (t.from && dateStr < t.from) return false;

  const wd = pd(dateStr).getDay(); // 0=Sun..6=Sat
  const recur = t.recur;
  if (recur && typeof recur === 'object' && recur.type) {
    const anchor = recur.anchor || t.from || c.start || dateStr;
    const deltaDays = diff(anchor, dateStr);
    if (deltaDays < 0) return false;
    switch (recur.type) {
      case 'once':
        return dateStr === (recur.date || anchor);
      case 'daily':
        return true;
      case 'alternate':
        return deltaDays % 2 === 0;
      case 'interval': {
        const every = Math.max(1, parseInt(recur.every, 10) || 1);
        return deltaDays % every === 0;
      }
      case 'weekdays': {
        const days = Array.isArray(recur.days) ? recur.days : (Array.isArray(t.days) ? t.days : []);
        return !(days.length > wd && days[wd] === false);
      }
      case 'monthly': {
        const dom = parseInt(recur.dayOfMonth, 10) || pd(anchor).getDate();
        return pd(dateStr).getDate() === dom;
      }
      case 'custom': {
        const every = Math.max(1, parseInt(recur.every, 10) || 1);
        if (recur.unit === 'week') {
          const days = Array.isArray(recur.days) ? recur.days : (Array.isArray(t.days) ? t.days : []);
          if (days.length > wd && days[wd] === false) return false;
          const aMon = weekStartMon(anchor);
          const tMon = weekStartMon(dateStr);
          return Math.round(diff(aMon, tMon) / 7) % every === 0;
        }
        return deltaDays % every === 0;
      }
      default:
        break;
    }
  }
  const days = Array.isArray(t.days) ? t.days : [];
  if (days.length > wd && days[wd] === false) return false;
  return true;
}

function isPersonalDue(ev, dateStr, includeHidden = false) {
  if (!ev || !dateStr) return false;
  const ov = (ev.overrides || {})[dateStr];
  if (!includeHidden && (ev.plannerHidden || ov?.hidden)) return false;
  const rule = ev.rule || { type: 'daily', date: '' };
  const rtype = rule.type || 'daily';
  const rStart = rule.date || '';
  const rEnd = rule.endDate || '';
  if (rStart && dateStr < rStart) return false;
  if (rEnd && dateStr > rEnd) return false;
  if (rtype === 'once') return dateStr === rStart;
  const anchor = rStart || dateStr;
  const delta = diff(anchor, dateStr);
  const wd = pd(dateStr).getDay();
  if (rtype === 'daily') return true;
  if (rtype === 'alternate') return delta >= 0 && delta % 2 === 0;
  if (rtype === 'interval') {
    const every = Math.max(1, parseInt(rule.interval || rule.every, 10) || 2);
    return delta >= 0 && delta % every === 0;
  }
  if (rtype === 'weekdays') {
    const days = Array.isArray(rule.days) ? rule.days : [];
    return !(days.length > wd && days[wd] === false);
  }
  return true;
}

function describeRecurrence(rule) {
  if (!rule || !rule.type || rule.type === 'daily') return 'Every day';
  if (rule.type === 'once') return 'One-time' + (rule.date ? ' · ' + rule.date : '');
  if (rule.type === 'alternate') return 'Every other day';
  if (rule.type === 'interval') return `Every ${Math.max(1, parseInt(rule.interval || rule.every, 10) || 2)} days`;
  if (rule.type === 'monthly') return `Monthly (day ${rule.dayOfMonth || '—'})`;
  if (rule.type === 'weekdays') {
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const days = Array.isArray(rule.days) ? rule.days : [];
    const active = names.filter((_, i) => days[i] !== false);
    if (active.length === 7) return 'Every day';
    if (active.length === 5 && days[0] === false && days[6] === false) return 'Weekdays';
    if (active.length === 2 && days[0] !== false && days[6] !== false) return 'Weekends';
    return active.join(', ') || 'No days';
  }
  if (rule.type === 'custom') {
    const every = Math.max(1, parseInt(rule.every, 10) || 1);
    return every === 1 ? 'Every ' + (rule.unit || 'day') : `Every ${every} ${rule.unit || 'day'}s`;
  }
  return 'Custom';
}

/* ---------- Duration Estimation ---------- */

function getDurationForTask(t, settings) {
  const def = Math.max(5, parseInt((settings || PLANNER_DEFAULT_SETTINGS).defaultDur, 10) || 30);
  const explicit = parseInt(t.dur, 10);
  if (explicit > 0) return { dur: explicit, estimated: false, missing: false };
  const s = toMin(t.time), e = toMin(t.end);
  if (s !== null && e !== null && e > s) {
    return { dur: e - s, estimated: false, missing: false };
  }
  if (t.type === 'duration' && Number(t.target) > 0) {
    return { dur: Math.max(5, Math.round(Number(t.target))), estimated: false, missing: false };
  }
  return { dur: def, estimated: true, missing: true };
}

/* ---------- Task Collection (Zero Duplication) ---------- */

function collectDayItems(dateStr) {
  const pl = ensurePlanner();
  if (!pl) return { scheduled: [], unscheduled: [], routines: [], hidden: [], all: [], settings: { ...PLANNER_DEFAULT_SETTINGS } };
  const settings = pl.settings;
  const dayPlan = pl.days[dateStr] || { date: dateStr, entries: {} };
  const dayEntries = dayPlan.entries || {};
  const scheduled = [];
  const unscheduled = [];
  const hidden = [];
  const routines = [];

  // 1. Personal activities (independent of challenges)
  pl.events.forEach(ev => {
    if (!isPersonalDue(ev, dateStr, true)) return;
    const ov = (ev.overrides || {})[dateStr] || {};
    const routine = plannerRoutine(ov.routine !== undefined ? ov.routine : ev.routine);
    if (ev.plannerHidden || ov.hidden) {
      hidden.push({uid:'ev:'+ev.id,kind:'personal',evId:ev.id,title:ov.title ?? ev.title,cat:ov.cat || ev.cat || 'Personal',hiddenAll:!!ev.plannerHidden});
      return;
    }
    const effStart = routine ? '' : (ov.start !== undefined ? ov.start : ev.start);
    const effDur = Math.max(1, parseInt(ov.dur !== undefined ? ov.dur : ev.dur, 10) || settings.defaultDur);
    let effEnd = ov.end !== undefined ? ov.end : ev.end;
    const sMin = toMin(effStart);
    let eMin = toMin(effEnd);
    if (sMin !== null && (eMin === null || eMin <= sMin)) {
      eMin = Math.min(1439, sMin + effDur);
      effEnd = fromMin(eMin);
    }
    const cat = ov.cat || ev.cat || 'Personal';
    const colors = plannerCatColor(cat, true);
    const done = !!(ev.doneDates && ev.doneDates[dateStr]);
    const item = {
      uid: 'ev:' + ev.id,
      kind: 'personal',
      evId: ev.id,
      title: ov.title !== undefined ? ov.title : ev.title,
      cat,
      colorBg: typeof ev.color === 'string' && /^#[0-9a-f]{6}$/i.test(ev.color) ? ev.color : colors.bg,
      colorDot: colors.dot,
      date: dateStr,
      start: sMin !== null ? fromMin(sMin) : '',
      end: sMin !== null ? fromMin(eMin) : '',
      startMin: sMin,
      endMin: sMin !== null ? eMin : null,
      dur: sMin !== null ? (eMin - sMin) : effDur,
      durMissing: false,
      fixed: ov.fixed !== undefined ? !!ov.fixed : !!ev.fixed,
      locked: ov.locked !== undefined ? !!ov.locked : !!ev.locked,
      remOn: !routine && (ov.remOn !== undefined ? !!ov.remOn : !!ev.remOn),
      rem: ov.rem !== undefined ? ov.rem : (ev.rem || ''),
      notes: ov.notes !== undefined ? ov.notes : (ev.notes || ''),
      done,
      status: done ? 'done' : 'pending',
      recurring: (ev.rule && ev.rule.type !== 'once'),
      rule: ev.rule || { type: 'daily' },
      hasOverride: !!(ev.overrides && ev.overrides[dateStr]),
      routine,
      source: 'personal',
      prio: 2,
    };
    if (routine) { routines.push(item); } else if (item.startMin !== null && item.endMin !== null && item.endMin > item.startMin) {
      scheduled.push(item);
    } else {
      unscheduled.push(item);
    }
  });

  // 2. Active challenge tasks due on dateStr (strictly referencing originals)
  const activeChallenges = (DB.ch || []).filter(c =>
    c && c.status === 'active' &&
    (!c.start || c.start <= dateStr) &&
    (!c.end || c.end >= dateStr)
  );
  activeChallenges.forEach(c => {
    const chCat = c.cat || 'Custom Challenge';
    const colors = plannerCatColor(chCat, false);
    (c.tasks || []).forEach(t => {
      if (!t || !t.id || !isTaskDue(c, t, dateStr)) return;
      const eKey = `${c.id}:${t.id}`;
      const ov = dayEntries[eKey] || null;
      const durInfo = getDurationForTask(t, settings);
      const statusRaw = st(c, t, dateStr); // 'done' | 'skip' | 'no'
      const done = statusRaw === 'done';
      const skipped = statusRaw === 'skip';

      // Determine effective schedule time (day-specific planner entry takes priority over challenge default time)
      let startStr = '';
      let endStr = '';
      let locked = !!t.locked;
      let remOn = !!t.remOn;
      let rem = t.rem || '';
      let source = 'challenge';
      let effDur = durInfo.dur;
      let unscheduledReason = ov && ov.reason ? ov.reason : '';
      // Date-specific manual choices beat recurring defaults; old auto entries must not
      // pull a deliberately flexible recurring task back onto the clock.
      const routine = plannerRoutine(ov?.routine !== undefined ? ov.routine :
        (ov?.start && ov?.source !== 'auto' ? '' : t.routine));

      if (t.plannerHidden || ov?.hidden) {
          hidden.push({
            uid: 'ch:' + eKey,
            kind: 'challenge',
            cid: c.id,
            tid: t.id,
            eKey,
            title: t.name,
            challengeName: c.name,
            challengeIcon: c.icon || '',
            cat: chCat,
            colorBg: colors.bg,
            colorDot: colors.dot,
            dur: ov?.dur || durInfo.dur,
            status: statusRaw,
            done,
            skipped,
            hiddenAll: !!t.plannerHidden,
          });
          return;
      }
      if (ov) {
        startStr = ov.start || '';
        endStr = ov.end || '';
        effDur = Math.max(1, parseInt(ov.dur, 10) || durInfo.dur);
        locked = !!ov.locked;
        if (ov.remOn !== undefined) remOn = !!ov.remOn;
        if (ov.rem !== undefined) rem = ov.rem;
        source = ov.source || 'manual';
      } else {
        startStr = t.time || '';
        endStr = t.end || '';
      }

      if (routine) { startStr = ''; endStr = ''; remOn = false; }
      let sMin = toMin(startStr);
      let eMin = toMin(endStr);
      if (sMin !== null && (eMin === null || eMin <= sMin)) {
        eMin = Math.min(1439, sMin + effDur);
        endStr = fromMin(eMin);
      }
      if (sMin !== null && eMin !== null && eMin > sMin) {
        effDur = eMin - sMin;
      }

      const item = {
        uid: 'ch:' + eKey,
        kind: 'challenge',
        cid: c.id,
        tid: t.id,
        eKey,
        title: t.name,
        desc: t.desc || '',
        challengeName: c.name,
        challengeIcon: c.icon || '',
        cat: chCat,
        colorBg: colors.bg,
        colorDot: colors.dot,
        date: dateStr,
        start: sMin !== null ? fromMin(sMin) : '',
        end: sMin !== null ? fromMin(eMin) : '',
        startMin: sMin,
        endMin: sMin !== null ? eMin : null,
        dur: effDur,
        durMissing: durInfo.missing && !(ov && parseInt(ov.dur, 10) > 0),
        fixed: false,
        locked,
        remOn,
        rem,
        challengeHasRem: !!t.remOn,
        challengeRemTimes: t.rem || t.time || '',
        done,
        skipped,
        status: done ? 'done' : skipped ? 'skip' : 'pending',
        trackingType: t.type || 'check',
        target: t.target,
        unit: t.unit || '',
        log: ((c.logs || {})[dateStr] || {})[t.id] || {},
        prio: parseInt(ov?.prio ?? t.prio, 10) || 2, // 1=high, 2=medium, 3=low
        source,
        unscheduledReason,
        hasDayOverride: !!ov,
        recurring: true,
        routine,
      };
      if (routine) { routines.push(item); } else if (item.startMin !== null && item.endMin !== null && item.endMin > item.startMin) {
        scheduled.push(item);
      } else {
        unscheduled.push(item);
      }
    });
  });

  scheduled.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin || a.title.localeCompare(b.title));
  unscheduled.sort((a, b) => (a.prio || 2) - (b.prio || 2) || (b.dur || 0) - (a.dur || 0) || a.title.localeCompare(b.title));

  return {
    scheduled,
    unscheduled,
    hidden,
    routines,
    all: [...scheduled, ...routines, ...unscheduled],
    settings,
  };
}

/* ---------- Free-Time Detection & Overlap Analysis ---------- */

function mergeIntervals(intervals) {
  if (!intervals.length) return [];
  const sorted = intervals
    .filter(iv => iv && Number.isFinite(iv.startMin) && Number.isFinite(iv.endMin) && iv.endMin > iv.startMin)
    .map(iv => ({ startMin: iv.startMin, endMin: iv.endMin }))
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  if (!sorted.length) return [];
  const merged = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = sorted[i];
    if (cur.startMin <= prev.endMin) {
      prev.endMin = Math.max(prev.endMin, cur.endMin);
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

function computeFreeSlots(allScheduledItems, settings) {
  const cfg = { ...PLANNER_DEFAULT_SETTINGS, ...(settings || {}) };
  const winStart = toMin(cfg.dayStart) ?? 360;
  const winEnd = Math.max(winStart + 15, toMin(cfg.dayEnd) ?? 1350);
  const minGap = Math.max(1, parseInt(cfg.minFreeMin, 10) || 10);

  // Clamp all scheduled items to planning window and merge overlapping intervals (no double counting!)
  const busy = mergeIntervals(
    (allScheduledItems || [])
      .filter(it => it && it.startMin !== null && it.endMin !== null && it.endMin > it.startMin)
      .map(it => ({
        startMin: Math.max(winStart, it.startMin),
        endMin: Math.min(winEnd, it.endMin),
      }))
      .filter(iv => iv.endMin > iv.startMin)
  );

  const slots = [];
  let cursor = winStart;
  for (const iv of busy) {
    if (iv.startMin - cursor >= minGap) {
      slots.push({
        startMin: cursor,
        endMin: iv.startMin,
        start: fromMin(cursor),
        end: fromMin(iv.startMin),
        dur: iv.startMin - cursor,
      });
    }
    cursor = Math.max(cursor, iv.endMin);
  }
  if (winEnd - cursor >= minGap) {
    slots.push({
      startMin: cursor,
      endMin: winEnd,
      start: fromMin(cursor),
      end: fromMin(winEnd),
      dur: winEnd - cursor,
    });
  }
  return { slots, busy, winStart, winEnd, totalWindowMin: winEnd - winStart };
}

function computeAllFreeGapsForPlacement(allScheduledItems, settings) {
  // For scheduling engine placement, allow any positive gap >= 5 minutes
  return computeFreeSlots(allScheduledItems, { ...settings, minFreeMin: 1 }).slots;
}

function detectOverlaps(scheduledItems) {
  const list = (scheduledItems || [])
    .filter(it => it && it.startMin !== null && it.endMin !== null && it.endMin > it.startMin)
    .slice()
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  const pairs = [];
  const ids = new Set();
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (list[j].startMin < list[i].endMin) {
        pairs.push([list[i], list[j]]);
        ids.add(list[i].uid);
        ids.add(list[j].uid);
      } else {
        break;
      }
    }
  }
  return { pairs, overlappingIds: ids };
}

function findConflictsForCandidate(dateStr, startMin, endMin, excludeUid = null) {
  const { scheduled } = collectDayItems(dateStr);
  return scheduled.filter(it => {
    if (excludeUid && it.uid === excludeUid) return false;
    return it.startMin < endMin && startMin < it.endMin;
  });
}

function getFittingUnscheduledTasks(dateStr, maxDur) {
  const { unscheduled } = collectDayItems(dateStr);
  return unscheduled
    .filter(it => it.kind === 'challenge')
    .map(it => ({ ...it, fits: it.dur <= maxDur }))
    .sort((a, b) => Number(b.fits) - Number(a.fits) || (a.prio || 2) - (b.prio || 2) || a.dur - b.dur);
}

/* ---------- Deterministic Auto-Scheduling Engine ---------- */

function generateDayPlan(dateStr, options = {}) {
  const mode = options.mode === 'regenerate' ? 'regenerate' : 'generate';
  const day = collectDayItems(dateStr);
  const settings = day.settings;
  const winStart = toMin(settings.dayStart) ?? 360;
  const winEnd = Math.max(winStart + 15, toMin(settings.dayEnd) ?? 1350);
  const totalWindowMin = winEnd - winStart;

  const beforeFree = computeFreeSlots(day.scheduled, settings);

  // Separate fixed/preserved items from flexible challenge tasks eligible to be scheduled/rearranged
  const preserved = [];
  const toSchedule = [];
  const prevByUid = new Map();
  day.scheduled.forEach(it => prevByUid.set(it.uid, it));

  day.scheduled.forEach(it => {
    const mustKeep =
      it.kind === 'personal' ||
      it.fixed ||
      it.locked ||
      it.done ||
      it.skipped ||
      it.date < today() ||
      (mode === 'generate'); // In "generate", keep already-scheduled items where they are!
    if (mustKeep) {
      preserved.push(it);
    } else {
      toSchedule.push(it);
    }
  });

  // All unscheduled due challenge tasks (excluding completed/skipped) are eligible
  day.unscheduled.forEach(it => {
    if (it.kind !== 'challenge') return;
    if (it.done || it.skipped) return;
    toSchedule.push(it);
  });

  // Deterministic priority order:
  // 1) Explicit priority (1=High, 2=Medium, 3=Low)
  // 2) Longer duration first (best-fit bin packing reduces fragmentation)
  // 3) Stable alphabetical by challenge + title + id
  toSchedule.sort((a, b) =>
    (a.prio || 2) - (b.prio || 2) ||
    (b.dur || 0) - (a.dur || 0) ||
    String(a.challengeName || '').localeCompare(String(b.challengeName || '')) ||
    String(a.title || '').localeCompare(String(b.title || '')) ||
    String(a.uid).localeCompare(String(b.uid))
  );

  // Build mutable occupied list starting from preserved items
  const occupied = preserved.map(it => ({ startMin: it.startMin, endMin: it.endMin }));
  const placed = [];
  const unscheduled = [];
  const changes = [];

  for (const task of toSchedule) {
    const need = Math.max(5, parseInt(task.dur, 10) || settings.defaultDur);
    if (need > totalWindowMin) {
      const reason = `Requires ${fmtDur(need)}, which exceeds your planning window (${fmtTime12(settings.dayStart)}–${fmtTime12(settings.dayEnd)}).`;
      unscheduled.push({ ...task, reason });
      if (prevByUid.has(task.uid)) {
        changes.push({ type: 'unscheduled', task, oldStart: task.start, oldEnd: task.end, reason });
      }
      continue;
    }

    const freeGaps = computeAllFreeGapsForPlacement(occupied, settings);
    const fit = freeGaps.find(g => g.dur >= need);
    if (!fit) {
      const largest = freeGaps.reduce((mx, g) => Math.max(mx, g.dur), 0);
      const totalAvail = freeGaps.reduce((s, g) => s + g.dur, 0);
      const reason = largest === 0
        ? `No free time left within planning hours (${fmtTime12(settings.dayStart)}–${fmtTime12(settings.dayEnd)}).`
        : `Needs ${fmtDur(need)}, but the largest continuous free slot is ${fmtDur(largest)} (${fmtDur(totalAvail)} total free).`;
      unscheduled.push({ ...task, reason });
      if (prevByUid.has(task.uid)) {
        changes.push({ type: 'unscheduled', task, oldStart: task.start, oldEnd: task.end, reason });
      }
      continue;
    }

    const newStartMin = fit.startMin;
    const newEndMin = fit.startMin + need;
    const newStart = fromMin(newStartMin);
    const newEnd = fromMin(newEndMin);
    occupied.push({ startMin: newStartMin, endMin: newEndMin });

    const prev = prevByUid.get(task.uid);
    const placedItem = { ...task, start: newStart, end: newEnd, startMin: newStartMin, endMin: newEndMin, dur: need, unscheduledReason: '' };
    placed.push(placedItem);
    if (!prev) {
      changes.push({ type: 'added', task: placedItem, newStart, newEnd });
    } else if (prev.start !== newStart || prev.end !== newEnd) {
      changes.push({ type: 'moved', task: placedItem, oldStart: prev.start, oldEnd: prev.end, newStart, newEnd });
    }
  }

  const afterAllScheduled = [...preserved, ...placed].sort((a, b) => a.startMin - b.startMin);
  const afterFree = computeFreeSlots(afterAllScheduled, settings);

  return {
    date: dateStr,
    mode,
    preserved,
    placed,
    unscheduled,
    changes,
    beforeStats: {
      scheduledCount: day.scheduled.length,
      unscheduledCount: day.unscheduled.length,
      freeMin: beforeFree.totalWindowMin - beforeFree.busy.reduce((s, iv) => s + iv.endMin - iv.startMin, 0),
    },
    afterStats: {
      scheduledCount: afterAllScheduled.length,
      unscheduledCount: unscheduled.length,
      freeMin: afterFree.totalWindowMin - afterFree.busy.reduce((s, iv) => s + iv.endMin - iv.startMin, 0),
    },
  };
}

function applyDayPlan(preview) {
  const pl = ensurePlanner();
  if (!pl || !preview || !preview.date) return;
  const dateStr = preview.date;
  pl.days[dateStr] = pl.days[dateStr] || { date: dateStr, entries: {} };
  const entries = pl.days[dateStr].entries = pl.days[dateStr].entries || {};

  // Place newly scheduled or rearranged tasks
  preview.placed.forEach(item => {
    const existing = entries[item.eKey] || {};
    entries[item.eKey] = {
      ...existing,
      cid: item.cid,
      tid: item.tid,
      start: item.start,
      end: item.end,
      dur: item.dur,
      locked: !!existing.locked,
      hidden: false,
      source: 'auto',
      reason: '',
      ...(existing.remOn !== undefined ? { remOn: existing.remOn } : {}),
      ...(existing.rem !== undefined ? { rem: existing.rem } : {}),
    };
  });

  // Record reasons for tasks that could not fit (without deleting existing challenge tasks!)
  preview.unscheduled.forEach(item => {
    const existing = entries[item.eKey] || {};
    entries[item.eKey] = {
      ...existing,
      cid: item.cid,
      tid: item.tid,
      start: '',
      end: '',
      dur: item.dur,
      locked: false,
      hidden: false,
      source: 'auto',
      reason: item.reason || 'Could not fit in available planning hours.',
    };
  });

  save();
}

/* ---------- Daily & Weekly Statistics ---------- */

function computeDayStats(dateStr) {
  const day = collectDayItems(dateStr);
  const { slots, busy, totalWindowMin } = computeFreeSlots(day.scheduled, day.settings);
  const plannedMin = busy.reduce((s, iv) => s + (iv.endMin - iv.startMin), 0);
  const freeMin = Math.max(0, totalWindowMin - plannedMin);
  const overlaps = detectOverlaps(day.scheduled);

  let completed = 0, skipped = 0, pending = 0;
  [...day.scheduled, ...day.routines].forEach(it => {
    if (it.done) completed++;
    else if (it.skipped) skipped++;
    else pending++;
  });
  const trackable = day.scheduled.length + day.routines.length - skipped;
  const pct = trackable > 0 ? Math.round((completed / trackable) * 100) : 0;

  return {
    date: dateStr,
    totalScheduled: day.scheduled.length,
    totalRoutines: day.routines.length,
    totalPlanned: day.scheduled.length + day.routines.length,
    routineEstimateMin: day.routines.reduce((n,it)=>n+it.dur,0),
    completed,
    skipped,
    pending,
    pct,
    plannedMin,
    freeMin,
    totalWindowMin,
    freeSlots: slots,
    unscheduledCount: day.unscheduled.length,
    overlapCount: overlaps.pairs.length,
    overlappingIds: overlaps.overlappingIds,
    items: day,
  };
}

function computeWeekStats(monDateStr) {
  const dates = weekDates(monDateStr);
  const days = dates.map(d => computeDayStats(d));
  let totalScheduled = 0, totalRoutines = 0, routineEstimateMin = 0, completed = 0, skipped = 0, pending = 0, plannedMin = 0, freeMin = 0, unscheduledCount = 0;
  days.forEach(s => {
    totalScheduled += s.totalScheduled;
    totalRoutines += s.totalRoutines;
    routineEstimateMin += s.routineEstimateMin;
    completed += s.completed;
    skipped += s.skipped;
    pending += s.pending;
    plannedMin += s.plannedMin;
    freeMin += s.freeMin;
    unscheduledCount += s.unscheduledCount;
  });
  const trackable = totalScheduled + totalRoutines - skipped;
  const pct = trackable > 0 ? Math.round((completed / trackable) * 100) : 0;
  return {
    weekStart: dates[0],
    dates,
    days,
    totalScheduled,
    totalRoutines,
    totalPlanned: totalScheduled + totalRoutines,
    routineEstimateMin,
    completed,
    skipped,
    pending,
    pct,
    plannedMin,
    freeMin,
    unscheduledCount,
  };
}

/* ---------- Timeline Interleaving Helper ---------- */

function buildDailyTimeline(dateStr, filterCat = 'ALL') {
  const stats = computeDayStats(dateStr);
  const allSched = stats.items.scheduled;
  const freeSlots = stats.freeSlots; // ALWAYS computed from ALL scheduled items (ignoring filter!)

  const filteredSched = filterCat === 'ALL'
    ? allSched
    : allSched.filter(it => it.cat === filterCat);

  const filteredUnsched = filterCat === 'ALL'
    ? stats.items.unscheduled
    : stats.items.unscheduled.filter(it => it.cat === filterCat);

  // Merge chronological timeline entries: scheduled items + free-time slots
  const entries = [
    ...filteredSched.map(it => ({ type: 'item', startMin: it.startMin, endMin: it.endMin, data: it })),
    ...freeSlots.map(sl => ({ type: 'free', startMin: sl.startMin, endMin: sl.endMin, data: sl })),
  ];
  entries.sort((a, b) => a.startMin - b.startMin || (a.type === 'free' ? 1 : -1));

  return {
    stats,
    entries,
    filteredSched,
    filteredUnsched,
    hiddenCount: stats.items.hidden.length,
    totalAllScheduled: allSched.length,
    isFiltered: filterCat !== 'ALL',
  };
}

function collectPlannerCategories(dates) {
  const seen = new Map();
  dates.forEach(d => {
    const day = collectDayItems(d);
    day.all.forEach(it => {
      if (!seen.has(it.cat)) {
        seen.set(it.cat, {
          name: it.cat,
          color: plannerCatColor(it.cat, it.kind === 'personal').dot,
          bg: plannerCatColor(it.cat, it.kind === 'personal').bg,
        });
      }
    });
  });
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}
