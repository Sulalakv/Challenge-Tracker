/* Smart Daily & Weekly Planner UI — Warm Floral Timetable design integrated with My Challenges.
   Supports Daily timeline, Weekly Mon–Sun grid, interactive free-time slots, personal routines,
   deterministic Generate/Regenerate preview, recurring edit scopes, live overlap warnings,
   challenge task tracking reuse, and clean print layout. */

let plDate = today();
let plView = 'daily'; // 'daily' | 'weekly'
let plCat = 'ALL';
let plModal = null; // { type: 'add'|'edit'|'settings'|'preview', ... }
let plModalDraft = {};

// JSON-quote dynamic values before embedding them in HTML event attributes.
const plArg = value => esc(JSON.stringify(String(value ?? '')));
function plValidDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(pd(value).getTime()) && ymd(pd(value)) === value;
}
function plEnter(dateStr, view) {
  plDate = plValidDate(dateStr) ? dateStr : today();
  plView = view === 'weekly' ? 'weekly' : 'daily';
  plCat = 'ALL';
  plModal = null;
  plModalDraft = {};
  route = 'planner';
}
function plDashboardAdd(dateStr, start = '', end = '', dur = 0) {
  plEnter(dateStr, 'daily');
  plOpenAddModal(plDate, start, end, dur || null, start ? 'pick' : 'personal');
  scrollTo(0, 0);
}
function plDashboardEdit(uidStr, dateStr) {
  plEnter(dateStr, 'daily');
  plOpenEditModal(uidStr, plDate);
  scrollTo(0, 0);
}

const _FLORAL_SVG = `<svg viewBox="0 0 140 140" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M-8 132C28 104 62 62 122-5M31 91C55 85 79 93 96 78M80 47C77 29 79 13 65-4" stroke="#ad927e" stroke-opacity=".7" stroke-width="1.7" stroke-linecap="round"/>
  <path d="M30 92C8 85 5 65 9 49C24 62 32 74 30 92ZM64 62C63 35 74 26 89 26C83 42 76 55 64 62ZM83 85C96 66 111 69 124 70C114 85 99 90 83 85Z" fill="#d8c7b3" fill-opacity=".65"/>
  <g transform="translate(104 25) rotate(9)">
    <ellipse cy="-12" rx="11" ry="19" fill="#fffdf9"/><ellipse cx="12" cy="-3" rx="11" ry="19" transform="rotate(72 12 -3)" fill="#fffdf9"/>
    <ellipse cx="7" cy="12" rx="11" ry="19" transform="rotate(144 7 12)" fill="#fffdf9"/><ellipse cx="-8" cy="12" rx="11" ry="19" transform="rotate(216 -8 12)" fill="#fffdf9"/>
    <ellipse cx="-13" cy="-4" rx="11" ry="19" transform="rotate(288 -13 -4)" fill="#fffdf9"/><circle r="6" fill="#d5b39d"/><circle r="2" fill="#956f57"/>
  </g><g transform="translate(48 77) scale(.54)">
    <ellipse cy="-12" rx="11" ry="19" fill="#fffdf9"/><ellipse cx="12" cy="-3" rx="11" ry="19" transform="rotate(72 12 -3)" fill="#fffdf9"/>
    <ellipse cx="7" cy="12" rx="11" ry="19" transform="rotate(144 7 12)" fill="#fffdf9"/><ellipse cx="-8" cy="12" rx="11" ry="19" transform="rotate(216 -8 12)" fill="#fffdf9"/>
    <ellipse cx="-13" cy="-4" rx="11" ry="19" transform="rotate(288 -13 -4)" fill="#fffdf9"/><circle r="6" fill="#d5b39d"/>
  </g>
</svg>`;

/* ---------- Navigation & State Helpers ---------- */

function openPlanner(dateStr, view) {
  plEnter(dateStr || today(), view || 'daily');
  render();
  scrollTo(0, 0);
}

function plSetView(view, dateStr) {
  plView = view;
  if (plValidDate(dateStr)) plDate = dateStr;
  render();
}

function plStep(delta) {
  plDate = add(plDate, plView === 'weekly' ? delta * 7 : delta);
  render();
}

function plGoToday() {
  plDate = today();
  render();
}

function plSetCat(cat) {
  plCat = cat || 'ALL';
  render();
}

function plPrint() {
  window.print();
}

/* ---------- Main Planner Page ---------- */

function planner() {
  ensurePlanner();
  const wkStart = weekStartMon(plDate);
  const wDates = weekDates(wkStart);
  const wStats = computeWeekStats(wkStart);
  const dStats = computeDayStats(plDate);
  const stats = plView === 'weekly' ? wStats : dStats;
  const categories = collectPlannerCategories(plView === 'weekly' ? wDates : [plDate]);
  if (plCat !== 'ALL' && !categories.some(c => c.name === plCat)) plCat = 'ALL';

  const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const headerRange = formatWeekRange(wkStart);
  const dayPlanHasOverlaps = dStats.overlapCount > 0;

  return `<div class="pl-wrap">
    <div class="pl-hero">
      <div class="pl-floral pl-floral-tl">${_FLORAL_SVG}</div>
      <div class="pl-floral pl-floral-br">${_FLORAL_SVG}</div>
      <div class="pl-head">
        <div class="pl-title-box">
          <div class="pl-week-label">${esc(headerRange)}</div>
          <h1>${plView === 'weekly' ? 'Weekly Timetable' : 'Daily Planner'}</h1>
          <div class="pl-subtitle">Plan your day around your challenges, routines and free time.</div>
          <div class="pl-print-meta">My Challenges — ${plView === 'weekly' ? 'Weekly' : 'Daily'} Timetable · ${esc(plView === 'weekly' ? headerRange : formatFullDate(plDate))}</div>
        </div>
        <div class="pl-completion-tile">
          <div><small>Completed</small><strong>${stats.completed} / ${Math.max(0, stats.totalPlanned - stats.skipped)} <span>planned</span></strong></div>
          <div class="pl-completion-ring" style="--pct:${stats.pct}%"><b>${stats.pct}%</b></div>
        </div>
      </div>
      <div class="pl-daynav pl-no-print" role="tablist" aria-label="Planner view navigation">
        <button class="pl-dtab full ${plView === 'weekly' ? 'on' : ''}" onclick="plSetView('weekly')">${svgI('calendar')} Full Week</button>
        ${wDates.map((d, i) => {
          const dsx = wStats.days[i];
          const isSel = plView === 'daily' && d === plDate;
          const isTd = d === today();
          return `<button class="pl-dtab ${isSel ? 'on' : ''} ${isTd ? 'is-today' : ''}" onclick="plSetView('daily','${d}')">
            <span>${dayNames[i]}</span>
            <small>${d.slice(8)}${isTd ? ' · •' : ''}</small>
            <div class="pl-dbar"><i style="width:${dsx.pct}%"></i></div>
          </button>`;
        }).join('')}
      </div>

    <div class="pl-toolbar pl-no-print">
      <div class="pl-range">
        <button class="sec sm2 f0" onclick="plStep(-1)" aria-label="Previous">‹</button>
        <b>${plView === 'weekly' ? esc(formatWeekRange(wkStart)) : esc(formatMonthDay(plDate))}</b>
        <button class="sec sm2 f0" onclick="plStep(1)" aria-label="Next">›</button>
        <button type="button" class="sec sm2 f0" onclick="plGoToday()">Today</button>
        <input class="pl-date-jump" type="date" value="${plDate}" aria-label="Choose planner date" onchange="plSetView(plView,this.value)">
      </div>
      <div class="pl-cats" aria-label="Category filters">
        <span class="pl-filter-label">Filter:</span><button class="pl-cat ${plCat === 'ALL' ? 'on' : ''}" onclick="plSetCat('ALL')"><i style="background:var(--a)"></i>All</button>
        ${categories.map(c => `<button class="pl-cat ${plCat === c.name ? 'on' : ''}" onclick="plSetCat(${plArg(c.name)})"><i style="background:${c.color}"></i>${esc(c.name)}</button>`).join('')}
      </div>
    </div>
    </div>

    ${plCat !== 'ALL' ? `<div class="pl-filter-note pl-no-print">
      <span>Showing category: <b>${esc(plCat)}</b>. Free-time slots are still calculated from <b>all</b> scheduled activities.</span>
      <a href="#" onclick="event.preventDefault();plSetCat('ALL')">Clear filter</a>
    </div>` : ''}

    <div class="pl-summary">
      <div class="pl-stat"><b>${stats.totalScheduled}</b><span>Timed</span></div>
      <div class="pl-stat"><b>${stats.totalRoutines}</b><span>Flexible</span></div>
      <div class="pl-stat ok"><b>${stats.completed}</b><span>Completed</span></div>
      <div class="pl-stat"><b>${stats.pending}</b><span>Pending</span></div>
      <div class="pl-stat"><b>${fmtDur(stats.plannedMin)}</b><span>Planned</span></div>
      <div class="pl-stat free"><b>${fmtDur(stats.freeMin)}</b><span>Unallocated</span></div>
      <div class="pl-stat ${stats.unscheduledCount ? 'warn' : ''}"><b>${stats.unscheduledCount}</b><span>Unscheduled</span></div>
    </div>

    ${stats.totalRoutines ? `<p class="pl-routine-footnote">Flexible routines use no reserved clock slots. Estimated flexible effort: <b>${fmtDur(stats.routineEstimateMin)}</b>; unallocated time is before that effort.</p>` : ''}
    <div class="pl-workhead">
      <div>
        <h2>${plView === 'weekly' ? esc(headerRange) : esc(formatFullDate(plDate))}</h2>
        <p class="pl-subtitle">${plView === 'weekly' ? 'Select a day to plan it, or select a green free-time block to add an activity.' : 'Edit your schedule or add an activity directly into free time.'}</p>
      </div>
      <div class="pl-head-actions pl-no-print">
        <button type="button" class="pl-btn-pri" onclick="plOpenAddModal('${plDate}','','',null,'personal')">＋ ${plView === 'weekly' ? 'Add · ' + esc(formatMonthDay(plDate)) : 'Add to Day'}</button>
        <button type="button" class="pl-btn-soft" onclick="plPreviewGenerate('generate')">Generate</button>
        <button type="button" class="pl-btn-soft" onclick="plPreviewGenerate('regenerate')">Regenerate</button>
        <button type="button" class="pl-btn-ghost" onclick="plOpenSettings()" title="Planning hours">${svgI('sliders')} Hours</button>
        <button type="button" class="pl-btn-ghost" onclick="plPrint()">${svgI('printer')} Print</button>
      </div>
    </div>

    ${plView === 'daily' && dayPlanHasOverlaps ? `<div class="pl-alert pl-alert-warn pl-no-print">
      <span>⚠ ${dStats.overlapCount} overlapping schedule conflict${dStats.overlapCount > 1 ? 's' : ''} detected on this day. Conflicting items are outlined in red — nothing was deleted.</span>
      <button class="sec sm2" onclick="plPreviewGenerate('regenerate')">Resolve with Regenerate</button>
    </div>` : ''}

    ${plView === 'weekly' ? plRenderWeekly(wkStart, wStats) : plRenderDaily(plDate)}
    ${plModal ? plRenderModal() : ''}
  </div>`;
}

/* ---------- Daily Chronological Timeline ---------- */

function plRenderRoutineGroup(dateStr, items, group) {
  const all = items.filter(it => it.routine === group.key);
  const shown = all.filter(it => plCat === 'ALL' || it.cat === plCat);
  const done = shown.filter(it => it.done).length;
  return `<section class="pl-routine-group pl-routine-${group.key}">
    <div class="pl-routine-heading"><div><h3>${group.label}</h3><span class="mu">${group.hint}</span></div><span class="pill">${done}/${shown.length}</span></div>
    ${shown.length ? shown.map(it => plRenderTimelineCard(it,dateStr,false)).join('') : '<p class="mu">No activities in this routine.</p>'}
    <button type="button" class="pl-btn-soft pl-no-print" onclick="plOpenAddModal('${dateStr}','','',null,'personal','${group.key==='anytime'?'Personal':'Morning & Night'}','${group.key}')">＋ Add ${group.key==='anytime'?'anytime task':group.key+' activity'}</button>
  </section>`;
}
function plWeekRoutines(wStats) {
  if (!wStats.totalRoutines) return '';
  return `<section class="pl-week-routines"><h3>Flexible routines · this week</h3>
    <p class="mu">These tasks have no fixed time. Select a day to complete them.</p>
    <div class="pl-week-routine-grid">${wStats.days.map((ds,i) => {
      const items = ds.items.routines.filter(it=>plCat==='ALL'||it.cat===plCat);
      if (!items.length) return '';
      return `<div class="pl-week-routine-day"><button class="sec sm2" onclick="plSetView('daily','${wStats.dates[i]}')">${formatDayShort(ds.date)} ${formatMonthDay(ds.date)}</button>
        ${PL_ROUTINE_GROUPS.map(g=> {
          const group=items.filter(it=>it.routine===g.key);
          return group.length?`<b>${g.label}</b>${group.map(it=>`<button type="button" class="pl-week-routine-task ${it.done?'done':''}" onclick="plOpenEditModal(${plArg(it.uid)},'${ds.date}')">${it.done?'✓ ':''}${esc(it.title)}</button>`).join('')}`:'';
        }).join('')}</div>`;
    }).join('')}</div></section>`;
}

function plRenderDaily(dateStr) {
  const tl = buildDailyTimeline(dateStr, plCat);
  const { stats, entries, filteredUnsched } = tl;
  const overlaps = stats.overlappingIds;
  const cfg = stats.items.settings;

  const timelineHtml = entries.length ? entries.map(entry => {
    if (entry.type === 'free') {
      const sl = entry.data;
      return `<div class="pl-free">
        <div class="pl-free-info">
          <b>${svgI('clock')} Available free time · ${fmtDur(sl.dur)}</b>
          <span>${fmtTime12(sl.start)} – ${fmtTime12(sl.end)}</span>
        </div>
        <button type="button" class="pl-no-print" onclick="plOpenAddModal('${dateStr}','${sl.start}','${sl.end}',${sl.dur},'pick')">＋ Add Task</button>
      </div>`;
    }
    const it = entry.data;
    const isOv = overlaps.has(it.uid);
    return plRenderTimelineCard(it, dateStr, isOv);
  }).join('') : `<div class="card" style="text-align:center">
    <p class="mu">No activities scheduled within ${fmtTime12(cfg.dayStart)}–${fmtTime12(cfg.dayEnd)}.</p>
    <button onclick="plOpenAddModal('${dateStr}','${cfg.dayStart}','',null,'personal')">＋ Add first activity</button>
  </div>`;

  const unschedHtml = filteredUnsched.length ? filteredUnsched.map(it => {
    if (it.kind === 'personal') {
      return `<div class="pl-un-item">
        <div class="row sp">
          <div>
            <b>${esc(it.title)}</b>
            <div class="mu">${esc(it.cat)} · ${fmtDur(it.dur)}</div>
          </div>
          <button class="sec sm2 pl-no-print" onclick="plOpenEditModal(${plArg(it.uid)},'${dateStr}')">Schedule</button>
        </div>
      </div>`;
    }
    return `<div class="pl-un-item">
      <div class="row sp" style="align-items:flex-start">
        <div style="min-width:0">
          <b>${esc(it.challengeIcon ? it.challengeIcon + ' ' : '')}${esc(it.title)}</b>
          <div class="mu">${esc(it.challengeName)} · ${fmtDur(it.dur)}${it.durMissing ? ' (est.)' : ''}${it.prio === 1 ? ' · High priority' : it.prio === 3 ? ' · Low priority' : ''}</div>
          ${it.unscheduledReason ? `<div class="pl-un-reason">${esc(it.unscheduledReason)}</div>` : ''}
        </div>
        <div class="row f0 pl-no-print" style="gap:5px;flex-wrap:nowrap">
          <button class="sec sm2" onclick="plQuickScheduleTask(${plArg(it.cid)},${plArg(it.tid)},'${dateStr}')" title="Place in earliest fitting free slot">Auto</button>
          <button class="sec sm2" onclick="plOpenEditModal(${plArg(it.uid)},'${dateStr}')">Edit</button>
        </div>
      </div>
    </div>`;
  }).join('') : '<p class="mu">All due tasks for this day are scheduled!</p>';

  const hiddenHtml = stats.items.hidden.length ? `<div class="pl-side-card pl-no-print">
    <h3>Removed from planner <span class="pill f0">${stats.items.hidden.length}</span></h3>
    <p class="mu" style="margin-top:0">Challenge tasks and completion history are kept. Restore whenever needed.</p>
    ${stats.items.hidden.map(h => `<div class="row sp" style="padding:5px 0;border-top:1px dashed var(--b)">
      <span class="mu">${esc(h.title)} · ${esc(h.challengeName || h.cat || 'Personal')}${h.hiddenAll?' · All dates':' · This date'}</span>
      <button type="button" class="sec sm2" onclick="${h.kind==='personal'?`plRestorePersonal(${plArg(h.evId)},'${dateStr}')`:`plRestoreChallengeTask(${plArg(h.cid)},${plArg(h.tid)},'${dateStr}')`}">Restore${h.hiddenAll?' all dates':''}</button>
    </div>`).join('')}
  </div>` : '';

  return `<div class="pl-daily-grid">
    <div>
      <div class="pl-day-boundary"><span>☀ Wake-up / planning starts</span><b>${fmtTime12(cfg.dayStart)}</b><button class="sec sm2 pl-no-print" onclick="plOpenSettings()">Edit hours</button></div>
      ${plRenderRoutineGroup(dateStr,stats.items.routines,PL_ROUTINE_GROUPS[0])}
      <div class="pl-timeline">${timelineHtml}</div>
      ${plRenderRoutineGroup(dateStr,stats.items.routines,PL_ROUTINE_GROUPS[1])}
      ${plRenderRoutineGroup(dateStr,stats.items.routines,PL_ROUTINE_GROUPS[2])}
      <div class="pl-day-boundary"><span>☾ Bedtime / planning ends</span><b>${fmtTime12(cfg.dayEnd)}</b><button class="sec sm2 pl-no-print" onclick="plOpenSettings()">Edit hours</button></div>
    </div>
    <div>
      <div class="pl-side-card">
        <h3>Unscheduled tasks <span class="pill f0">${filteredUnsched.length}</span></h3>
        <p class="mu" style="margin-top:0">Tasks due on ${formatMonthDay(dateStr)} without a time slot yet.</p>
        ${unschedHtml}
        <div class="pl-no-print" style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap">
          <button class="sec sm2" onclick="plPreviewGenerate('generate')">Auto-schedule</button>
          <button class="sec sm2" onclick="plOpenAddModal('${dateStr}','','',null,'challenge')">＋ Challenge task</button>
        </div>
      </div>
      ${hiddenHtml}
      <div class="pl-side-card pl-no-print">
        <h3>Quick timed activities</h3>
        <p class="mu" style="margin-top:0">Add timed meals, work, college, travel or breaks. Use the routine groups for untimed activities.</p>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${['Morning & Night', 'Meals', 'Work / College', 'Breaks', 'Leisure'].map(cat =>
            `<button class="sec sm2" onclick="plOpenAddModal('${dateStr}','','',30,'personal','${cat}')">＋ ${esc(cat)}</button>`
          ).join('')}
        </div>
      </div>
    </div>
  </div>`;
}

function plRenderTimelineCard(it, dateStr, isOverlap) {
  const isCh = it.kind === 'challenge';
  const remLabel = it.remOn ? (it.rem || it.start) : '';
  let completionControl = '';

  if (!isCh) {
    completionControl = `<button class="pl-chk ${it.done ? 'done' : ''}" onclick="plTogglePersonal(${plArg(it.evId)},'${dateStr}')" title="${it.done ? 'Mark pending' : 'Mark completed'}" aria-label="Toggle completion">${it.done ? '✓' : ''}</button>`;
  } else {
    const c = (DB.ch || []).find(x => x.id === it.cid);
    const t = c && (c.tasks || []).find(x => x.id === it.tid);
    const y = it.trackingType;
    if (y === 'check' || y === 'yesno') {
      const L = y === 'yesno' ? { done: 'Yes', no: 'No', skip: 'Skipped' } : { done: 'Done', no: 'Missed', skip: 'Skipped' };
      const sVal = (it.log || {}).s || '';
      completionControl = `<button class="chip ${sVal} sm2" style="min-width:78px;padding:5px 10px" onclick="plCycleChallengeTask(${plArg(it.cid)},${plArg(it.tid)},'${dateStr}')">${sVal ? L[sVal] : 'Mark'}</button>`;
    } else if (y === 'notes') {
      completionControl = `<button class="sec sm2" onclick="plNoteChallengeTask(${plArg(it.cid)},${plArg(it.tid)},'${dateStr}')">${(it.log || {}).n ? 'Edit note' : 'Add note'}</button>`;
    } else {
      const u = y === 'percent' ? '%' : y === 'duration' ? 'min' : (it.unit || '');
      const val = (it.log || {}).v ?? '';
      const sk = (it.log || {}).s === 'skip';
      completionControl = `<span class="pl-num-ctl pl-no-print">
        <input type="number" step="any" ${y === 'rating' ? 'min="0" max="5"' : ''} inputmode="decimal" value="${esc(val)}" placeholder="${esc(it.target || '0')}" oninput="plLogChallengeValue(${plArg(it.cid)},${plArg(it.tid)},'${dateStr}',this.value)"  aria-label="${esc(it.title)} value"><button type="button" class="sec sm2" onclick="render()">Update</button>
        <span class="mu">${esc(u)}${it.target ? ' / ' + esc(it.target) : ''}</span>
        <a href="#" onclick="event.preventDefault();lg(${plArg(it.cid)},${plArg(it.tid)},'${dateStr}',{s:'${sk ? '' : 'skip'}'})">${sk ? 'undo skip' : 'skip'}</a>
      </span>`;
      if (t && c && val !== '') {
        // Print fallback shows logged numeric value cleanly
      }
    }
  }

  return `<div class="pl-tcard ${it.done ? 'done' : ''} ${it.skipped ? 'skip' : ''} ${isOverlap ? 'overlap' : ''}" style="--ev-dot:${it.colorDot};--ev-bg:${it.colorBg}">
    <div class="pl-t-time">
      <b>${it.routine?'Flexible':fmtTime12(it.start)}</b>
      <span>${it.routine?'No set time':fmtTime12(it.end)}</span>
      <span class="pl-dur-pill">${it.routine?'Est. ':''}${fmtDur(it.dur)}</span>
    </div>
    <div class="pl-t-body">
      <div class="pl-t-top">
        <div style="min-width:0">
          <div class="pl-t-title">${esc(isCh && it.challengeIcon ? it.challengeIcon + ' ' : '')}${esc(it.title)}</div>
          <div class="pl-t-badges">
            <span class="pl-badge" style="background:${it.colorBg}"><i style="background:${it.colorDot}"></i>${esc(it.cat)}</span>
            ${isCh ? `<span class="pl-badge" onclick="go('det',${plArg(it.cid)},'today')" style="cursor:pointer" title="Open challenge">${esc(it.challengeName)}</span>` : `<span class="pl-badge">${it.recurring ? 'Recurring' : 'One-time'}</span>`}
            ${it.locked || it.fixed ? `<span class="pl-badge pl-badge-lock">${svgI('lock')} ${it.fixed ? 'Fixed' : 'Locked'}</span>` : ''}
            ${remLabel ? `<span class="pl-badge pl-badge-rem">${svgI('bell')} ${esc(remLabel)}</span>` : ''}
            ${isOverlap ? `<span class="pl-badge pl-badge-err">⚠ Overlap</span>` : ''}
            ${it.durMissing ? `<span class="pl-badge">Est. duration</span>` : ''}
          </div>
          ${it.desc ? `<div class="mu">${esc(it.desc)}</div>` : ''}
          ${it.notes ? `<div class="mu">${esc(it.notes)}</div>` : ''}
          ${isCh && it.log && it.log.n ? `<div class="mu">📝 ${esc(it.log.n)}</div>` : ''}
        </div>
        ${!isCh ? completionControl : ''}
      </div>
      <div class="pl-t-actions pl-no-print">
        ${isCh ? completionControl : ''}
        ${isCh && (it.trackingType === 'check' || it.trackingType === 'yesno') ? `<button class="sec sm2" onclick="plNoteChallengeTask(${plArg(it.cid)},${plArg(it.tid)},'${dateStr}')" title="Add note">Note</button>` : ''}
        ${!it.routine ? `<button class="sec sm2" onclick="plToggleLock(${plArg(it.uid)},'${dateStr}')" title="${it.locked ? 'Unlock time' : 'Lock to this time'}">${svgI(it.locked ? 'unlock' : 'lock')}</button>` : ''}
        <button class="sec sm2" onclick="plOpenEditModal(${plArg(it.uid)},'${dateStr}')">Edit</button>
      </div>
    </div>
  </div>`;
}

/* ---------- Weekly Mon–Sun Grid ---------- */

function plRenderWeekly(wkStart, wStats) {
  const cfg = ensurePlanner().settings;
  const startH = Math.floor((toMin(cfg.dayStart) ?? 360) / 60);
  const endH = Math.min(24, Math.ceil((toMin(cfg.dayEnd) ?? 1350) / 60));
  const hours = [];
  for (let h = startH; h < endH; h++) hours.push(h);
  const pxPerHour = 60;
  const totalH = hours.length * pxPerHour;
  const gridStartMin = startH * 60;
  const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const td = today();

  const headerCells = `<div class="pl-wk-head corner"><small>Time</small></div>` +
    wStats.dates.map((d, i) => {
      const dsx = wStats.days[i];
      return `<button type="button" class="pl-wk-head ${d === td ? 'is-today' : ''}" onclick="plSetView('daily','${d}')" title="Open ${d} timeline">
        ${dayNames[i]}
        <small>${formatMonthDay(d)}</small>
        <span class="pl-wk-pct">${dsx.pct}% · ${fmtDur(dsx.freeMin)} free</span>
      </button>`;
    }).join('');

  const timeCol = `<div class="pl-time-col">${hours.map(h =>
    `<div class="pl-time-lbl">${fmtTime12(pad(h) + ':00')}</div>`
  ).join('')}</div>`;

  const dayCols = wStats.dates.map((d, i) => {
    const dsx = wStats.days[i];
    const items = plCat === 'ALL'
      ? dsx.items.scheduled
      : dsx.items.scheduled.filter(it => it.cat === plCat);
    const hiddenBusy = plCat === 'ALL' ? [] : dsx.items.scheduled.filter(it => it.cat !== plCat);
    const overlaps = dsx.overlappingIds;

    const gridLines = hours.map(() => '<div class="pl-hour-slot" aria-hidden="true"></div>').join('');
    const slotsHtml = dsx.freeSlots.map(sl => {
      const top = ((sl.startMin - gridStartMin) / 60) * pxPerHour;
      const height = Math.max(1, (sl.dur / 60) * pxPerHour - 2);
      return `<button type="button" class="pl-week-free" style="top:${top}px;height:${height}px"
        onclick="plOpenAddModal('${d}','${sl.start}','${sl.end}',${sl.dur},'pick')"
        title="Free ${fmtTime12(sl.start)} – ${fmtTime12(sl.end)} (${fmtDur(sl.dur)})" aria-label="Add task on ${d} at ${fmtTime12(sl.start)}"><span>＋ Add</span>${height >= 36 ? `<small>${fmtDur(sl.dur)} free</small>` : ''}</button>`;
    }).join('');

    const evsHtml = items.map(it => {
      const clampedStart = Math.max(gridStartMin, it.startMin);
      const clampedEnd = Math.min(endH * 60, it.endMin);
      if (clampedEnd <= clampedStart) return '';
      const top = ((clampedStart - gridStartMin) / 60) * pxPerHour;
      const height = Math.max(1, ((clampedEnd - clampedStart) / 60) * pxPerHour - 2);
      const isOv = overlaps.has(it.uid);
      return `<button type="button" class="pl-ev ${it.done ? 'done' : ''} ${isOv ? 'overlap' : ''}" style="top:${top}px;height:${height}px;background:${it.colorBg};border-left:4px solid ${it.colorDot}" onclick="event.stopPropagation();plOpenEditModal(${plArg(it.uid)},'${d}')" title="${esc(it.title)} (${fmtTime12(it.start)}–${fmtTime12(it.end)})">
        <span class="pl-ev-top">
          <span class="pl-ev-title">${it.done ? '✓ ' : ''}${esc(it.title)}</span>
          ${it.locked || it.fixed ? '<span>🔒</span>' : ''}
        </span>
        ${height >= 34 ? `<span class="pl-ev-meta">${fmtTime12(it.start)} · ${fmtDur(it.dur)}</span>` : ''}
      </button>`;
    }).join('');

    const busyHtml = hiddenBusy.map(it => {
      const start = Math.max(gridStartMin, it.startMin), end = Math.min(endH * 60, it.endMin);
      if (end <= start) return '';
      return `<div class="pl-week-busy" title="Occupied by an activity outside the selected category" style="top:${(start-gridStartMin)*pxPerHour/60}px;height:${Math.max(1,(end-start)*pxPerHour/60)}px">Busy</div>`;
    }).join('');
    return `<div class="pl-day-col ${d === td ? 'is-today' : ''}" style="height:${totalH}px">${gridLines}${busyHtml}${slotsHtml}${evsHtml}</div>`;
  }).join('');

  return `${plWeekRoutines(wStats)}<div class="pl-week-scroll">
    <div class="pl-week-grid">${headerCells}${timeCol}${dayCols}</div>
  </div>
  <p class="mu pl-no-print" style="text-align:center;margin-top:8px">Select a day header for its daily timeline, a green free-time block to add, or an activity to edit.</p>`;
}

/* ---------- Compact Today Dashboard Preview ---------- */

function plannerTodayPreview() {
  ensurePlanner();
  const t = today();
  const stats = computeDayStats(t);
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const upcoming = stats.items.scheduled.filter(it => it.endMin >= nowMin).slice(0, 3);
  const nextFree = stats.freeSlots.find(sl => sl.endMin > nowMin) || stats.freeSlots[0] || null;
  const displayItems = upcoming.length ? upcoming : stats.items.scheduled.slice(0, 3);

  return `<section class="pl-dash-card" aria-label="Today's Timetable">
    <div class="row sp">
      <b>🗓 Today’s Timetable</b>
      <span class="pill f0">${stats.completed}/${stats.totalPlanned} planned done · ${fmtDur(stats.freeMin)} unallocated</span>
    </div>
    ${bar(stats.pct)}
    ${stats.totalRoutines ? `<div class="pl-dash-routines">${PL_ROUTINE_GROUPS.map(g=>{const items=stats.items.routines.filter(it=>it.routine===g.key);return items.length?`<button class="sec sm2" onclick="openPlanner('${t}','daily')">${g.label} · ${items.filter(it=>it.done).length}/${items.length}</button>`:''}).join('')}</div>` : ''}
    <div class="pl-dash-list">
      ${displayItems.map(it => `<div class="pl-dash-row">
        <span class="pl-dash-task">
          <i class="pl-dash-dot" style="background:${it.colorDot}"></i>
          <b>${fmtTime12(it.start)}</b>
          <span class="${it.done ? 'pl-dash-done' : ''}">${esc(it.title)}</span>
        </span>
        <button type="button" class="sec sm2 pl-dash-edit" onclick="plDashboardEdit(${plArg(it.uid)},'${t}')">Edit</button>
      </div>`).join('') || '<div class="mu">No timed items yet today. Open Planner to schedule tasks.</div>'}
      ${nextFree ? `<div class="pl-dash-row free">
        <div><b>Free time · ${fmtDur(nextFree.dur)}</b><div class="mu">${fmtTime12(nextFree.start)} – ${fmtTime12(nextFree.end)}</div></div>
        <button type="button" class="pl-btn-soft" onclick="plDashboardAdd('${t}','${nextFree.start}','${nextFree.end}',${nextFree.dur})">＋ Add Task</button>
      </div>` : ''}
    </div>
    <div class="pl-dash-footer">
      <span class="mu">${stats.unscheduledCount ? stats.unscheduledCount + ' unscheduled task' + (stats.unscheduledCount > 1 ? 's' : '') : 'All due tasks scheduled'}</span>
      <button type="button" class="pl-btn-soft" onclick="plDashboardAdd('${t}')">＋ Add to Day</button>
      <button type="button" class="pl-btn-pri" onclick="openPlanner('${t}','daily')">Open Planner ›</button>
    </div>
  </section>`;
}

/* ---------- Completion Sync Actions (Reuses Existing Challenge Logic!) ---------- */

function plTogglePersonal(evId, dateStr) {
  const pl = ensurePlanner();
  const ev = pl.events.find(x => x.id === evId);
  if (!ev) return;
  ev.doneDates = ev.doneDates || {};
  if (ev.doneDates[dateStr]) {
    delete ev.doneDates[dateStr];
  } else {
    ev.doneDates[dateStr] = true;
    _fl = '✅ Completed: ' + ev.title;
  }
  save();
  render();
}

function plCycleChallengeTask(challengeId, taskId, dateStr) {
  cyc(challengeId, taskId, dateStr);
}

function plNoteChallengeTask(challengeId, taskId, dateStr) {
  note(challengeId, taskId, dateStr);
}

function plLogChallengeValue(challengeId, taskId, dateStr, val) {
  lgq(challengeId, taskId, dateStr, val);
}

function plToggleLock(uidStr, dateStr) {
  const pl = ensurePlanner();
  if (uidStr.startsWith('ev:')) {
    const evId = uidStr.slice(3);
    const ev = pl.events.find(x => x.id === evId);
    if (!ev) return;
    ev.overrides = ev.overrides || {};
    const cur = ev.overrides[dateStr] && ev.overrides[dateStr].locked !== undefined ? ev.overrides[dateStr].locked : ev.locked;
    ev.overrides[dateStr] = { ...(ev.overrides[dateStr] || {}), locked: !cur };
    toast(!cur ? 'Locked to this time' : 'Unlocked');
  } else if (uidStr.startsWith('ch:')) {
    const eKey = uidStr.slice(3);
    const [cidVal, tidVal] = eKey.split(':');
    const day = collectDayItems(dateStr);
    const item = day.scheduled.find(x => x.eKey === eKey);
    if (!item) return;
    pl.days[dateStr] = pl.days[dateStr] || { date: dateStr, entries: {} };
    const prev = pl.days[dateStr].entries[eKey] || {};
    const nextLock = !item.locked;
    pl.days[dateStr].entries[eKey] = {
      ...prev,
      cid: cidVal,
      tid: tidVal,
      start: item.start,
      end: item.end,
      dur: item.dur,
      locked: nextLock,
      hidden: false,
      source: prev.source || 'manual',
    };
    toast(nextLock ? 'Locked to this time' : 'Unlocked');
  }
  save();
  render();
}

function plRestoreChallengeTask(challengeId, taskId, dateStr) {
  const pl = ensurePlanner(), key = challengeId + ':' + taskId;
  const task = DB.ch.find(c=>c.id===challengeId)?.tasks.find(t=>t.id===taskId);
  if (!task) return;
  if (task.plannerHidden) delete task.plannerHidden;
  const entries = pl.days[dateStr]?.entries;
  if (entries?.[key]?.hidden) {
    const entry=entries[key];
    const hadMarker=Object.hasOwn(entry,'plHideOnly'), created=entry.plHideOnly;
    delete entry.hidden;delete entry.plHideOnly;
    // New removals preserve real overrides. Only remove the temporary hiding
    // record, or an older version's erased schedule placeholder.
    if (created || (!hadMarker&&!entry.start&&!entry.routine)) delete entries[key];
  }
  save();
  toast('Restored to planner'); render();
}
function plRestorePersonal(id,dateStr) {
  const ev=ensurePlanner().events.find(e=>e.id===id);
  if (!ev) return;
  delete ev.plannerHidden;
  if(ev.overrides?.[dateStr]?.hidden){
    delete ev.overrides[dateStr].hidden;
    if (!Object.keys(ev.overrides[dateStr]).length) delete ev.overrides[dateStr];
  }
  save();toast('Activity restored');render();
}
function plDayEntry(dateStr,key,patch) {
  const pl=ensurePlanner();
  const day=pl.days[dateStr] ||= {date:dateStr,entries:{}};
  day.entries ||= {};
  day.entries[key]={...(day.entries[key]||{}),...patch};
  return day.entries[key];
}

function plQuickScheduleTask(challengeId, taskId, dateStr) {
  const day = collectDayItems(dateStr);
  const item = day.unscheduled.find(x => x.cid === challengeId && x.tid === taskId);
  if (!item) return;
  const gaps = computeAllFreeGapsForPlacement(day.scheduled, day.settings);
  const fit = gaps.find(g => g.dur >= item.dur);
  if (!fit) {
    const largest = gaps.reduce((m, g) => Math.max(m, g.dur), 0);
    return toast(`Cannot fit ${fmtDur(item.dur)} — largest free slot is ${fmtDur(largest)}.`);
  }
  const pl = ensurePlanner();
  pl.days[dateStr] = pl.days[dateStr] || { date: dateStr, entries: {} };
  pl.days[dateStr].entries[item.eKey] = {
    cid: challengeId,
    tid: taskId,
    start: fit.start,
    end: fromMin(fit.startMin + item.dur),
    dur: item.dur,
    locked: false,
    hidden: false,
    source: 'auto',
    reason: '',
  };
  save();
  toast(`Scheduled at ${fmtTime12(fit.start)}`);
  render();
}

/* ---------- Modal Openers ---------- */

function plCloseModal() {
  plModal = null;
  plModalDraft = {};
  render();
}

function plOpenAddModal(dateStr, startStr, endStr, slotDur, defaultTab = 'pick', presetCat = 'Personal', presetRoutine = '') {
  if (!plValidDate(dateStr)) dateStr = today();
  const cfg = ensurePlanner().settings;
  // Plain Add to Day starts in an available gap instead of on top of the first activity.
  const gaps = !startStr ? computeAllFreeGapsForPlacement(collectDayItems(dateStr).scheduled, cfg) : [];
  const defaultGap = gaps.find(g => g.dur >= (slotDur || cfg.defaultDur)) || gaps.reduce((best, g) => !best || g.dur > best.dur ? g : best, null);
  const s = startStr || defaultGap?.start || cfg.dayStart;
  const sMin = toMin(s) ?? 360;
  const activeChallenges = (DB.ch || []).filter(c => c && c.status === 'active' && (!c.start || c.start <= dateStr) && (!c.end || c.end >= dateStr));
  const bounded = startStr && endStr && validTimeRange(startStr, endStr).ok;
  const capacity = bounded ? toMin(endStr) - sMin : Math.max(1, toMin(cfg.dayEnd) - sMin);
  const fitting = getFittingUnscheduledTasks(dateStr, bounded ? capacity : 1440);
  let tabMode = defaultTab;
  if (tabMode === 'pick' && !fitting.some(f => f.fits)) tabMode = 'personal';
  const picked = fitting.find(f => f.fits);
  const preferred = tabMode === 'pick' && picked ? picked.dur : (slotDur && !bounded ? slotDur : cfg.defaultDur);
  const dur = Math.max(1, Math.min(Number(preferred) || 30, capacity, defaultGap?.dur || capacity, 1439 - sMin));
  const e = fromMin(sMin + dur);

  plModal = { type: 'add', date: dateStr, slotStart: bounded ? startStr : '', slotEnd: bounded ? endStr : '', slotDur: bounded ? capacity : 0 };
  plModalDraft = {
    mode: tabMode,
    routine: bounded ? '' : plannerRoutine(presetRoutine),
    start: s,
    end: e,
    dur: plannerRoutine(presetRoutine) && presetRoutine!=='anytime' ? 5 : (toMin(e) - toMin(s)) || cfg.defaultDur,
    locked: false,
    remOn: false,
    rem: '',
    // Pick existing
    pickedKey: picked?.eKey || '',
    // New personal
    pTitle: '',
    pCat: presetCat || 'Personal',
    pRule: plannerRoutine(presetRoutine) ? 'daily' : 'once',
    pInterval: 2,
    pDays: [true, true, true, true, true, true, true],
    pFixed: false,
    pNotes: '',
    // New challenge task
    cId: activeChallenges[0] ? activeChallenges[0].id : '',
    cTitle: '',
    cType: 'check',
    cTarget: '',
    cUnit: '',
    cPrio: 2,
    cDays: [true, true, true, true, true, true, true],
  };
  render();
}

function plOpenEditModal(uidStr, dateStr) {
  const day = collectDayItems(dateStr);
  const item = day.all.find(x => x.uid === uidStr);
  if (!item) { toast('This activity is no longer available.'); render(); return; }
  const freeSlots = computeFreeSlots(day.scheduled.filter(x => x.uid !== uidStr), day.settings).slots;
  plModal = { type: 'edit', uid: uidStr, date: dateStr, item, freeSlots };
  plModalDraft = {
    title: item.title,
    routine: item.routine || '',
    cat: item.cat,
    start: item.start || day.settings.dayStart,
    end: item.end || fromMin(Math.min(1439, (toMin(item.start || day.settings.dayStart) ?? 360) + item.dur)),
    dur: item.dur,
    locked: !!item.locked,
    fixed: !!item.fixed,
    remOn: !!item.remOn,
    rem: item.rem || '',
    notes: item.notes || '',
    prio: item.prio || 2,
    scope: 'this', // 'this' | 'all'
    ruleType: (item.rule && item.rule.type) || 'daily',
    ruleInterval: (item.rule && (item.rule.interval || item.rule.every)) || 2,
    ruleDays: (item.rule && Array.isArray(item.rule.days)) ? [...item.rule.days] : [true, true, true, true, true, true, true],
  };
  render();
}

function plOpenSettings() {
  const cfg = ensurePlanner().settings;
  plModal = { type: 'settings' };
  plModalDraft = { ...cfg };
  render();
}

function plPreviewGenerate(mode) {
  const preview = generateDayPlan(plDate, { mode });
  plModal = { type: 'preview', preview };
  render();
}

/* ---------- Modal Draft Sync & Conflict Check ---------- */

function plSlotError(range) {
  if (!range.ok) return range.error;
  const m = plModal;
  if (m && m.type === 'add' && m.slotStart && m.slotEnd) {
    if (range.startMin < toMin(m.slotStart) || range.endMin > toMin(m.slotEnd)) {
      return 'Choose a time within this available slot, or use Add to Day for another time.';
    }
  }
  return '';
}

function plPickExisting(key, duration, fits) {
  if (!fits && !plModalDraft.routine) return toast('This task is longer than the selected free slot.');
  plModalDraft.pickedKey = key;
  if (plModalDraft.routine) plModalDraft.dur=duration; else plDraftSyncEndFromDur(duration);
  render();
}

function plDraftSyncEndFromDur(durVal) {
  const dur = Math.max(1, parseInt(durVal, 10) || 30);
  plModalDraft.dur = dur;
  const sMin = toMin(plModalDraft.start);
  if (sMin !== null) {
    plModalDraft.end = fromMin(Math.min(1439, sMin + dur));
    const endEl = $('pl_m_end');
    if (endEl) endEl.value = plModalDraft.end;
  }
  plUpdateConflictHint();
}

function plDraftSyncDurFromTimes() {
  const sEl = $('pl_m_start'), eEl = $('pl_m_end');
  if (sEl) plModalDraft.start = sEl.value;
  if (eEl) plModalDraft.end = eEl.value;
  const vr = validTimeRange(plModalDraft.start, plModalDraft.end);
  if (vr.ok) {
    plModalDraft.dur = vr.dur;
    const dEl = $('pl_m_dur');
    if (dEl) dEl.value = vr.dur;
  }
  plUpdateConflictHint();
}

function plMoveToFreeSlot(startStr, durMin) {
  const need = Math.max(5, parseInt(plModalDraft.dur, 10) || durMin || 30);
  const sMin = toMin(startStr);
  if (sMin === null) return;
  if (need > durMin) return toast('This activity is too long for that free slot.');
  plModalDraft.start = startStr;
  plModalDraft.end = fromMin(Math.min(1439, sMin + need));
  const sEl = $('pl_m_start'), eEl = $('pl_m_end');
  if (sEl) sEl.value = plModalDraft.start;
  if (eEl) eEl.value = plModalDraft.end;
  plUpdateConflictHint();
}

function plUpdateConflictHint() {
  const el = $('pl_conflict_hint');
  if (!el || !plModal) return;
  const vr = validTimeRange(plModalDraft.start, plModalDraft.end);
  const slotError = plSlotError(vr);
  if (slotError) {
    el.innerHTML = `<div class="notice notice-err">${esc(slotError)}</div>`;
    return;
  }
  const exclude = plModal.type === 'edit' ? plModal.uid : null;
  const conflicts = findConflictsForCandidate(plModal.date, vr.startMin, vr.endMin, exclude);
  if (conflicts.length) {
    el.innerHTML = `<div class="notice notice-err">⚠ Overlaps with: ${conflicts.map(c => esc(c.title) + ' (' + fmtTime12(c.start) + '–' + fmtTime12(c.end) + ')').join(', ')}. Saving will keep both without deleting either.</div>`;
  } else {
    el.innerHTML = `<div class="notice notice-ok">✓ Time slot is free (${fmtDur(vr.dur)}).</div>`;
  }
}

/* ---------- Modal Renderers ---------- */

function plRenderModal() {
  if (!plModal) return '';
  let body = '';
  if (plModal.type === 'add') body = plRenderAddModal();
  else if (plModal.type === 'edit') body = plRenderEditModal();
  else if (plModal.type === 'settings') body = plRenderSettingsModal();
  else if (plModal.type === 'preview') body = plRenderPreviewModal();

  return `<div class="pl-modal-bg" onclick="if(event.target===this)plCloseModal()">
    <div class="pl-modal" role="dialog" aria-modal="true">${body}</div>
  </div>`;
}

function plAvailableExisting(dateStr, slotDur, routine) {
  if (!plannerRoutine(routine)) return getFittingUnscheduledTasks(dateStr,slotDur || 9999);
  return collectDayItems(dateStr).all.filter(x=>x.kind==='challenge' && x.routine!==routine)
    .map(x=>({...x,fits:true}));
}
function plChangeRoutine(value) {
  plModalDraft.routine=plannerRoutine(value);
  if (plModalDraft.routine) { plModalDraft.locked=false; plModalDraft.remOn=false; }
  render();
}
function plTimingFields(d, conflictHtml, dateStr, isEdit=false) {
  const routine=plannerRoutine(d.routine);
  return `<label for="pl_m_routine">When to do it</label>
    <select id="pl_m_routine" onchange="plChangeRoutine(this.value)">${plannerTimingOptions(routine)}</select>
    ${routine ? `<div class="notice notice-info">${plannerRoutineLabel(routine)} — no start or end time required. This will not reserve time or be auto-scheduled.</div>
      <label>Estimated duration (min, optional)</label><input type="number" min="1" max="720" value="${esc(d.dur||'')}" oninput="plModalDraft.dur=this.value"><p class="mu">No timed reminder. ${isEdit?'Changing only this date keeps original challenge reminders unchanged.':''}</p>` : `<div class="row" style="margin-top:8px">
      <div><label for="pl_m_start">Start</label><input id="pl_m_start" type="time" value="${esc(d.start)}" oninput="plDraftSyncDurFromTimes()"></div>
      <div><label for="pl_m_end">End</label><input id="pl_m_end" type="time" value="${esc(d.end)}" oninput="plDraftSyncDurFromTimes()"></div>
      <div><label for="pl_m_dur">Duration (min)</label><input id="pl_m_dur" type="number" min="1" max="720" value="${esc(d.dur)}" oninput="plDraftSyncEndFromDur(this.value)"></div>
    </div><div id="pl_conflict_hint">${conflictHtml}</div>`}
  `;
}
function plReminderFields(d) {
  return plannerRoutine(d.routine)?'':`<label class="tt-rem-toggle"><input type="checkbox" class="in" ${d.locked ? 'checked' : ''} onchange="plModalDraft.locked=this.checked"> Lock to this time</label>
    <label class="tt-rem-toggle"><input type="checkbox" class="in" ${d.remOn ? 'checked' : ''} onchange="plModalDraft.remOn=this.checked"> Enable reminder</label>
    <input value="${esc(d.rem)}" oninput="plModalDraft.rem=this.value" placeholder="Reminder time(s) e.g. 08:00 (blank = start time)">`;
}
function plDraftSchedule(d,m,excludeUid=null) {
  const routine=plannerRoutine(d.routine);
  if (routine) return {routine,start:'',end:'',dur:Math.min(720,Math.max(1,Number(d.dur)||ensurePlanner().settings.defaultDur)),locked:false,remOn:false,rem:''};
  const vr=validTimeRange(d.start,d.end), err=m.type==='add'?plSlotError(vr):(!vr.ok?vr.error:'');
  if (err) {toast(err);return null;}
  const conflicts=findConflictsForCandidate(m.date,vr.startMin,vr.endMin,excludeUid);
  if (conflicts.length) {
    if (m.type==='add'&&m.slotStart) {toast('This free slot has changed. Choose an available time.');return null;}
    if (!confirm('This time overlaps another scheduled item. Keep both?')) return null;
  }
  return {routine:'',start:fromMin(vr.startMin),end:fromMin(vr.endMin),dur:vr.dur,locked:!!d.locked,remOn:!!d.remOn,rem:(d.rem||'').trim()};
}
function plRenderAddModal() {
  const m = plModal, d = plModalDraft;
  const fitting = plAvailableExisting(m.date,m.slotDur,d.routine);
  const activeChallenges = (DB.ch || []).filter(c => c && c.status === 'active' && (!c.start || c.start <= m.date) && (!c.end || c.end >= m.date));
  const vr = validTimeRange(d.start, d.end);
  const conflicts = vr.ok ? findConflictsForCandidate(m.date, vr.startMin, vr.endMin) : [];
  const slotError = plSlotError(vr);
  const conflictHtml = slotError
    ? `<div class="notice notice-err">${esc(slotError)}</div>`
    : conflicts.length
      ? `<div class="notice notice-err">⚠ Overlaps with: ${conflicts.map(c => esc(c.title) + ' (' + fmtTime12(c.start) + '–' + fmtTime12(c.end) + ')').join(', ')}.</div>`
      : `<div class="notice notice-ok">✓ Time slot is free (${fmtDur(vr.dur)}).</div>`;

  const dayChecks = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

  let modeContent = '';
  if (d.mode === 'pick') {
    modeContent = fitting.length
      ? `<p class="mu" style="margin:4px 0 6px">${!d.routine && m.slotDur ? `Slot duration: <b>${fmtDur(m.slotDur)}</b>. Fitting tasks are listed first.` : 'Choose an existing task for this date. To change its recurring schedule, use Edit → Recurring schedule.'}</p>
        ${fitting.map(t => `<div class="pl-fit-item ${d.pickedKey === t.eKey ? 'sel' : ''} ${t.fits ? '' : 'no-fit'}" onclick="plPickExisting(${plArg(t.eKey)},${t.dur},${t.fits})">
          <div style="min-width:0">
            <b>${esc(t.challengeIcon ? t.challengeIcon + ' ' : '')}${esc(t.title)}</b>
            <div class="mu">${esc(t.challengeName)} · ${fmtDur(t.dur)}</div>
          </div>
          <span class="pl-fit-badge ${t.fits ? '' : 'tight'}">${d.routine?'Move to routine':t.fits?'Fits':'Too long'}</span>
        </div>`).join('')}`
      : `<p class="mu">No available challenge tasks are due on ${formatMonthDay(m.date)}. Switch to Personal or Challenge Task to create one.</p>`;
  } else if (d.mode === 'personal') {
    modeContent = `<label for="pl_p_title">Activity name</label>
      <input id="pl_p_title" value="${esc(d.pTitle)}" placeholder="e.g. Breakfast, Commute, Lunch break" oninput="plModalDraft.pTitle=this.value">
      <div class="row">
        <div>
          <label>Category</label>
          <select id="pl_p_cat" onchange="plModalDraft.pCat=this.value">
            ${PERSONAL_CATEGORIES.map(c => `<option value="${esc(c.name)}" ${d.pCat === c.name ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label>Repeat</label>
          <select id="pl_p_rule" onchange="plModalDraft.pRule=this.value;render()">
            <option value="once" ${d.pRule === 'once' ? 'selected' : ''}>One-time (${m.date})</option>
            <option value="daily" ${d.pRule === 'daily' ? 'selected' : ''}>Every day</option>
            <option value="alternate" ${d.pRule === 'alternate' ? 'selected' : ''}>Alternate days</option>
            <option value="weekdays" ${d.pRule === 'weekdays' ? 'selected' : ''}>Selected weekdays</option>
            <option value="interval" ${d.pRule === 'interval' ? 'selected' : ''}>Every N days</option>
          </select>
        </div>
      </div>
      ${d.pRule === 'weekdays' ? `<div class="row tt-days">${dayChecks.map((l, i) => `<label class="tt-day"><input type="checkbox" ${d.pDays[i] !== false ? 'checked' : ''} onchange="plModalDraft.pDays[${i}]=this.checked"><span>${l}</span></label>`).join('')}</div>` : ''}
      ${d.pRule === 'interval' ? `<label>Every how many days?</label><input type="number" min="2" max="90" value="${d.pInterval}" oninput="plModalDraft.pInterval=Math.max(2,parseInt(this.value,10)||2)">` : ''}
      ${!d.routine?`<label class="tt-rem-toggle"><input type="checkbox" class="in" ${d.pFixed?'checked':''} onchange="plModalDraft.pFixed=this.checked"> Fixed routine (preserved during Regenerate)</label>`:''}
      <label>Notes (optional)</label>
      <input value="${esc(d.pNotes)}" oninput="plModalDraft.pNotes=this.value" placeholder="Location, details…">`;
  } else if (d.mode === 'challenge') {
    modeContent = activeChallenges.length
      ? `<label>Link to active challenge</label>
        <select onchange="plModalDraft.cId=this.value">
          ${activeChallenges.map(c => `<option value="${esc(c.id)}" ${d.cId === c.id ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('')}
        </select>
        <label for="pl_c_title">Task name</label>
        <input id="pl_c_title" value="${esc(d.cTitle)}" placeholder="e.g. Read 10 pages" oninput="plModalDraft.cTitle=this.value">
        <div class="row">
          <div>
            <label>Tracking method</label>
            <select onchange="plModalDraft.cType=this.value">
              ${Object.entries(TYPES).map(([k, l]) => `<option value="${k}" ${d.cType === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label>Priority</label>
            <select onchange="plModalDraft.cPrio=parseInt(this.value,10)||2">
              <option value="1" ${d.cPrio === 1 ? 'selected' : ''}>High</option>
              <option value="2" ${d.cPrio === 2 ? 'selected' : ''}>Medium</option>
              <option value="3" ${d.cPrio === 3 ? 'selected' : ''}>Low</option>
            </select>
          </div>
        </div>
        <div class="row">
          <div><label>Target (optional)</label><input type="number" step="any" value="${esc(d.cTarget)}" oninput="plModalDraft.cTarget=this.value"></div>
          <div><label>Unit (optional)</label><input value="${esc(d.cUnit)}" oninput="plModalDraft.cUnit=this.value" placeholder="min, pages…"></div>
        </div>
        <label>Repeat on</label>
        <div class="row tt-days">${dayChecks.map((l, i) => `<label class="tt-day"><input type="checkbox" ${d.cDays[i] !== false ? 'checked' : ''} onchange="plModalDraft.cDays[${i}]=this.checked"><span>${l}</span></label>`).join('')}</div>`
      : `<p class="mu">You don’t have an active challenge on ${m.date}. Create one with the ＋ button first, or add a personal activity instead.</p>`;
  }

  return `<div class="pl-modal-head">
    <div>
      <h3>Add to ${formatMonthDay(m.date)}</h3>
      <div class="mu">${!d.routine && m.slotStart && m.slotEnd ? `Free slot: ${fmtTime12(m.slotStart)} – ${fmtTime12(m.slotEnd)} (${fmtDur(m.slotDur)})` : 'Choose time and activity type'}</div>
    </div>
    <button class="sec sm2" onclick="plCloseModal()">✕</button>
  </div>

  <div class="pl-mode-tabs">
    <button class="${d.mode === 'pick' ? 'on' : ''}" onclick="plModalDraft.mode='pick';render()">Existing (${fitting.length})</button>
    <button class="${d.mode === 'personal' ? 'on' : ''}" onclick="plModalDraft.mode='personal';render()">Personal</button>
    <button class="${d.mode === 'challenge' ? 'on' : ''}" onclick="plModalDraft.mode='challenge';render()">Challenge Task</button>
  </div>

  ${modeContent}

  ${plTimingFields(d,conflictHtml,m.date)}
  ${plReminderFields(d)}

  <div class="row" style="margin-top:14px">
    <button class="sec" onclick="plCloseModal()">Cancel</button>
    <button onclick="plSaveAddModal()">Save to timetable</button>
  </div>`;
}

function plSaveAddModal() {
  if (!plModal || plModal.type !== 'add') return;
  const m=plModal,d=plModalDraft,pl=ensurePlanner();
  const schedule=plDraftSchedule(d,m, d.mode==='pick'?'ch:'+d.pickedKey:null);
  if (!schedule) return;
  if (d.mode==='pick') {
    const item=plAvailableExisting(m.date,m.slotDur,d.routine).find(it=>it.eKey===d.pickedKey);
    if (!item) return toast('Choose an available challenge task.');
    plDayEntry(m.date,item.eKey,{cid:item.cid,tid:item.tid,...schedule,hidden:false,source:'manual',reason:''});
    toast(schedule.routine?'Moved to flexible routine':'Task scheduled');
  } else if (d.mode==='personal') {
    const title=(d.pTitle||'').trim();
    if (!title) return toast('Enter an activity name.');
    if (d.pRule==='weekdays' && d.pDays[pd(m.date).getDay()]===false) return toast('Select the weekday for this planned date.');
    const colors=plannerCatColor(d.pCat,true);
    pl.events.push({id:'ev_'+uid()+'_'+Date.now().toString(36).slice(-4),title,cat:d.pCat||'Personal',color:colors.bg,...schedule,
      fixed:!schedule.routine&&!!d.pFixed,locked:!schedule.routine&&(schedule.locked||!!d.pFixed),notes:(d.pNotes||'').trim(),
      rule:{type:d.pRule||'once',date:m.date,endDate:'',days:[...d.pDays],interval:Math.max(2,parseInt(d.pInterval,10)||2)},overrides:{},doneDates:{}});
    toast('Personal activity added');
  } else if (d.mode==='challenge') {
    const c=DB.ch.find(c=>c.id===d.cId && c.status==='active' && (!c.start||c.start<=m.date) && (!c.end||c.end>=m.date));
    const title=(d.cTitle||'').trim();
    if (!title) return toast('Enter a task name.');
    if (!c) return toast('Select an active challenge.');
    if (d.cDays[pd(m.date).getDay()]===false) return toast('Select the weekday for this planned date.');
    const tid=uid();
    const {start,end,...rest}=schedule;
    c.tasks.push({id:tid,name:title,desc:'',type:d.cType||'check',target:d.cTarget,unit:d.cUnit||'',time:start,end,...rest,prio:parseInt(d.cPrio,10)||2,days:[...d.cDays],from:m.date});
    plDayEntry(m.date,c.id+':'+tid,{cid:c.id,tid,...schedule,hidden:false,source:'manual',reason:''});
    toast('Added to challenge & planner');
  }
  save();plCloseModal();
}

function plRenderEditModal() {
  const m = plModal, it = m.item, d = plModalDraft;
  const isPersonal = it.kind === 'personal';
  const vr = validTimeRange(d.start, d.end);
  const conflicts = vr.ok ? findConflictsForCandidate(m.date, vr.startMin, vr.endMin, m.uid) : [];
  const conflictHtml = !vr.ok
    ? `<div class="notice notice-err">${esc(vr.error)}</div>`
    : conflicts.length
      ? `<div class="notice notice-err">⚠ Overlaps with: ${conflicts.map(c => esc(c.title) + ' (' + fmtTime12(c.start) + '–' + fmtTime12(c.end) + ')').join(', ')}. Saving keeps both.</div>`
      : `<div class="notice notice-ok">✓ Time slot is free (${fmtDur(vr.dur)}).</div>`;
  const dayChecks = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

  return `<div class="pl-modal-head">
    <div>
      <h3>Edit ${isPersonal ? 'activity' : 'challenge task'}</h3>
      <div class="mu">${isPersonal ? esc(it.cat) : esc(it.challengeName + ' · ' + it.cat)} · ${formatMonthDay(m.date)}</div>
    </div>
    <button class="sec sm2" onclick="plCloseModal()">✕</button>
  </div>

  ${it.recurring ? `<div class="pl-mode-tabs">
    <button class="${d.scope === 'this' ? 'on' : ''}" onclick="plModalDraft.scope='this';render()">Only ${formatMonthDay(m.date)}</button>
    <button class="${d.scope === 'all' ? 'on' : ''}" onclick="plModalDraft.scope='all';render()">Recurring schedule</button>
  </div>` : ''}

  ${isPersonal ? `<label>Activity name</label>
    <input value="${esc(d.title)}" oninput="plModalDraft.title=this.value">
    <label>Category</label>
    <select onchange="plModalDraft.cat=this.value">
      ${PERSONAL_CATEGORIES.map(c => `<option value="${esc(c.name)}" ${d.cat === c.name ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
    </select>` : `<b>${esc(it.challengeIcon ? it.challengeIcon + ' ' : '')}${esc(it.title)}</b>`}

  ${plTimingFields(d,conflictHtml,m.date,!isPersonal)}

  ${!d.routine && m.freeSlots.length ? `<label>Move to an available free slot</label>
    <div style="display:flex;gap:5px;flex-wrap:wrap;margin:4px 0">
      ${m.freeSlots.slice(0, 6).map(sl => `<button type="button" class="sec sm2" onclick="plMoveToFreeSlot('${sl.start}',${sl.dur})">${fmtTime12(sl.start)} (${fmtDur(sl.dur)})</button>`).join('')}
    </div>` : ''}

  ${!isPersonal && !d.routine ? `<label>Priority (used by auto-scheduler)</label>
    <select onchange="plModalDraft.prio=parseInt(this.value,10)||2">
      <option value="1" ${d.prio === 1 ? 'selected' : ''}>High</option>
      <option value="2" ${d.prio === 2 ? 'selected' : ''}>Medium</option>
      <option value="3" ${d.prio === 3 ? 'selected' : ''}>Low</option>
    </select>` : ''}

  ${isPersonal && d.scope === 'all' ? `<label>Repeat</label>
    <select onchange="plModalDraft.ruleType=this.value;render()">
      <option value="daily" ${d.ruleType === 'daily' ? 'selected' : ''}>Every day</option>
      <option value="alternate" ${d.ruleType === 'alternate' ? 'selected' : ''}>Alternate days</option>
      <option value="weekdays" ${d.ruleType === 'weekdays' ? 'selected' : ''}>Selected weekdays</option>
      <option value="interval" ${d.ruleType === 'interval' ? 'selected' : ''}>Every N days</option>
      <option value="once" ${d.ruleType === 'once' ? 'selected' : ''}>One-time</option>
    </select>
    ${d.ruleType === 'weekdays' ? `<div class="row tt-days">${dayChecks.map((l, i) => `<label class="tt-day"><input type="checkbox" ${d.ruleDays[i] !== false ? 'checked' : ''} onchange="plModalDraft.ruleDays[${i}]=this.checked"><span>${l}</span></label>`).join('')}</div>` : ''}
    ${d.ruleType === 'interval' ? `<label>Every how many days?</label><input type="number" min="2" max="90" value="${d.ruleInterval}" oninput="plModalDraft.ruleInterval=Math.max(2,parseInt(this.value,10)||2)">` : ''}
    <label class="tt-rem-toggle"><input type="checkbox" class="in" ${d.fixed ? 'checked' : ''} onchange="plModalDraft.fixed=this.checked"> Fixed routine (preserved on Regenerate)</label>` : ''}

  ${plReminderFields(d)}
  ${isPersonal ? `<label>Notes</label><input value="${esc(d.notes)}" oninput="plModalDraft.notes=this.value">` : ''}

  <div class="row" style="margin-top:14px">
    <button class="sec" onclick="plSaveEditModal()">Save changes</button>
    <button class="sec" onclick="plRemoveFromModal()">${it.recurring&&d.scope==='all'?'Hide on all dates':'Remove from this date'}</button>
    ${isPersonal&&(!it.recurring||d.scope==='all')?`<button class="dng" onclick="plDeletePersonalFromModal()">Delete activity permanently</button>`:''}
  </div>`;
}

function plSaveEditModal() {
  if (!plModal || plModal.type !== 'edit') return;
  const m=plModal,it=m.item,d=plModalDraft,pl=ensurePlanner();
  const schedule=plDraftSchedule(d,m,it.uid);
  if (!schedule) return;
  if (it.kind==='personal') {
    const ev=pl.events.find(x=>x.id===it.evId);
    if (!ev) return toast('Activity no longer available.');
    const patch={title:(d.title||'').trim()||ev.title,cat:d.cat||ev.cat,...schedule,notes:(d.notes||'').trim()};
    if (d.scope==='all'||!it.recurring) {
      Object.assign(ev,patch,{fixed:!schedule.routine&&!!d.fixed,color:plannerCatColor(patch.cat,true).bg});
      if (it.recurring) ev.rule={...(ev.rule||{}),type:d.ruleType,days:[...d.ruleDays],interval:Math.max(2,parseInt(d.ruleInterval,10)||2)};
      if (ev.overrides) delete ev.overrides[m.date];
    } else {
      ev.overrides ||= {};ev.overrides[m.date]={...(ev.overrides[m.date]||{}),...patch,hidden:false};
    }
  } else {
    const t=DB.ch.find(c=>c.id===it.cid)?.tasks.find(t=>t.id===it.tid);
    if (!t) return toast('Task no longer available.');
    if (d.scope==='all') {
      const {start,end,...rest}=schedule;
      Object.assign(t,{time:start,end,...rest,prio:parseInt(d.prio,10)||2});
      delete t.plannerHidden;
      // Recurring default takes effect for this day. Keep explicit overrides on
      // other dates, but discard future automatic placements.
      Object.entries(pl.days).forEach(([date,day])=>{
        if (date===m.date || (date>=m.date && day.entries?.[it.eKey]?.source==='auto' && !day.entries[it.eKey].hidden)) delete day.entries?.[it.eKey];
      });
    } else {
      plDayEntry(m.date,it.eKey,{cid:it.cid,tid:it.tid,...schedule,hidden:false,source:'manual',reason:'',prio:parseInt(d.prio,10)||2});
    }
  }
  save();toast('Plan updated');plCloseModal();
}
function plRemoveFromModal() {
  if (!plModal || plModal.type !== 'edit') return;
  const m=plModal,it=m.item,d=plModalDraft,pl=ensurePlanner();
  if (it.kind==='personal') {
    const ev=pl.events.find(e=>e.id===it.evId);
    if (!ev) return;
    if(it.recurring&&d.scope==='all'){
      if(!confirm('Hide this personal activity on all dates? You can restore it later.'))return;
      ev.plannerHidden=true;
    } else {
      ev.overrides ||= {};ev.overrides[m.date]={...(ev.overrides[m.date]||{}),hidden:true};
    }
    toast('Removed from planner. Activity and history kept.');
  } else {
    const t=DB.ch.find(c=>c.id===it.cid)?.tasks.find(t=>t.id===it.tid);
    if (!t) return;
    if (d.scope==='all') {
      if (!confirm('Hide this task from the planner on all dates? Its original challenge, schedule and progress will be kept.')) return;
      t.plannerHidden=true;
    } else {
      plDayEntry(m.date,it.eKey,{cid:it.cid,tid:it.tid,hidden:true,plHideOnly:!pl.days[m.date]?.entries?.[it.eKey]});
    }
    toast('Removed from planner only. Challenge task kept.');
  }
  save();plCloseModal();
}

function plDeletePersonalFromModal() {
  if(plModal?.type!=='edit'||plModal.item.kind!=='personal')return;
  const it=plModal.item;
  if(!confirm('Permanently delete this personal activity and its completion history? To keep history, choose Remove instead.'))return;
  const pl=ensurePlanner();pl.events=pl.events.filter(ev=>ev.id!==it.evId);
  save();toast('Personal activity deleted');plCloseModal();
}
function plRenderSettingsModal() {
  const d = plModalDraft;
  return `<div class="pl-modal-head">
    <div>
      <h3>Planning hours &amp; defaults</h3>
      <div class="mu">Set your separate wake-up and bedtime. These are planning boundaries, not activities, and reserve no time. Same-day times only.</div>
    </div>
    <button class="sec sm2" onclick="plCloseModal()">✕</button>
  </div>
  <div class="row">
    <div><label>Wake-up / planning starts</label><input type="time" value="${esc(d.dayStart)}" oninput="plModalDraft.dayStart=this.value"></div>
    <div><label>Bedtime / planning ends</label><input type="time" value="${esc(d.dayEnd)}" oninput="plModalDraft.dayEnd=this.value"></div>
  </div>
  <div class="row">
    <div><label>Default task duration (min)</label><input type="number" min="5" max="240" value="${d.defaultDur}" oninput="plModalDraft.defaultDur=Math.max(5,parseInt(this.value,10)||30)"></div>
    <div><label>Min free-time slot shown (min)</label><input type="number" min="1" max="120" value="${d.minFreeMin}" oninput="plModalDraft.minFreeMin=Math.max(1,parseInt(this.value,10)||10)"></div>
  </div>
  <div class="row" style="margin-top:14px">
    <button class="sec" onclick="plCloseModal()">Cancel</button>
    <button onclick="plSaveSettings()">Save settings</button>
  </div>`;
}

function plSaveSettings() {
  const vr = validTimeRange(plModalDraft.dayStart, plModalDraft.dayEnd);
  if (!vr.ok) return toast('Day end time must be after day start time.');
  const pl = ensurePlanner();
  pl.settings = {
    ...PLANNER_DEFAULT_SETTINGS,
    dayStart: fromMin(vr.startMin),
    dayEnd: fromMin(vr.endMin),
    defaultDur: Math.max(5, parseInt(plModalDraft.defaultDur, 10) || 30),
    minFreeMin: Math.max(1, parseInt(plModalDraft.minFreeMin, 10) || 10),
    slotMin: 30,
    weekStartsOn: 1,
  };
  save();
  toast('Planning hours saved');
  plCloseModal();
}

function plRenderPreviewModal() {
  const p = plModal.preview;
  const isRegen = p.mode === 'regenerate';
  return `<div class="pl-modal-head">
    <div>
      <h3>${isRegen ? 'Regenerate' : 'Generate'} timetable preview</h3>
      <div class="mu">${formatFullDate(p.date)} · Nothing is applied until you confirm.</div>
    </div>
    <button class="sec sm2" onclick="plCloseModal()">✕</button>
  </div>

  <div class="stats" style="margin:8px 0">
    <div><b>${p.afterStats.scheduledCount}</b><span>Scheduled</span></div>
    <div><b>${fmtDur(p.afterStats.freeMin)}</b><span>Free left</span></div>
    <div><b>${p.afterStats.unscheduledCount}</b><span>Could not fit</span></div>
  </div>

  <p class="mu">Preserved untouched: <b>${p.preserved.length}</b> fixed, locked, completed, or already-scheduled item${p.preserved.length === 1 ? '' : 's'}.</p>

  ${p.changes.length ? `<b style="font-family:var(--hand);font-size:17px;font-weight:400">Proposed changes (${p.changes.length})</b>
    <div class="pl-preview-list">
      ${p.changes.map(ch => `<div class="pl-preview-row">
        <span><b>${esc(ch.task.title)}</b><div class="mu">${esc(ch.task.challengeName || ch.task.cat)}</div></span>
        <span class="f0" style="text-align:right">${ch.type === 'added'
          ? `<span style="color:#4f7a52;font-weight:700">${fmtTime12(ch.newStart)}–${fmtTime12(ch.newEnd)}</span>`
          : ch.type === 'moved'
            ? `<span class="mu">${fmtTime12(ch.oldStart)} →</span> <b>${fmtTime12(ch.newStart)}</b>`
            : `<span style="color:#8a3029;font-weight:700">Unscheduled</span>`
        }</span>
      </div>`).join('')}
    </div>` : `<div class="notice notice-info">No schedule changes needed — everything eligible is already placed or cannot fit.</div>`}

  ${p.unscheduled.length ? `<b style="font-family:var(--hand);font-size:17px;font-weight:400">Tasks that cannot fit (${p.unscheduled.length})</b>
    <div class="pl-preview-list">
      ${p.unscheduled.map(u => `<div class="pl-preview-row" style="flex-direction:column;gap:2px">
        <b>${esc(u.title)} (${fmtDur(u.dur)})</b>
        <span class="mu">${esc(u.reason)}</span>
      </div>`).join('')}
    </div>` : ''}

  <div class="row" style="margin-top:14px">
    <button class="sec" onclick="plCloseModal()">Cancel</button>
    <button onclick="plApplyPreview()">Apply timetable</button>
  </div>`;
}

function plApplyPreview() {
  if (!plModal || plModal.type !== 'preview') return;
  // Sync may update a task while a preview is open. Never reinsert hidden or
  // flexible tasks from a stale preview.
  const current=generateDayPlan(plModal.preview.date,{mode:plModal.preview.mode});
  const key=p=>JSON.stringify([p.placed.map(x=>[x.uid,x.start,x.end]),p.unscheduled.map(x=>x.uid)]);
  if(key(current)!==key(plModal.preview)){plModal.preview=current;toast('Plan changed. Review the updated preview.');render();return;}
  applyDayPlan(current);
  toast('Timetable updated');
  plCloseModal();
}
