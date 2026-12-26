/* Challenge tab: Goal & Plan (goal records, milestones, directly editable timetable) */
let ttEditId = null, ttAddOpen = false;

function tPlan(c) {
  const g = c.goal, p = gp(c), t = today(), D = 'SMTWTFS';
  const activeTasks = c.tasks.filter(k => !k.off);
  const tl = activeTasks.filter(k => !k.plannerHidden&&(k.time||plannerRoutine(k.routine))).sort((a,b)=>(a.time||'').localeCompare(b.time||''));
  const unscheduled = activeTasks.filter(k => !k.plannerHidden&&!k.time&&!plannerRoutine(k.routine));
  const hidden = activeTasks.filter(k=>k.plannerHidden);

  const ttRows = tl.map(k => {
    const editing = ttEditId === k.id;
    if (editing) {
      return `<div class="tt-edit">
        <div class="row sp"><b>${esc(k.name)}</b><a class="f0" href="#" onclick="event.preventDefault();ttEditId=null;render()">Cancel</a></div>
        <label>When to do it</label><select id="tt_when" onchange="ttTimingFields('tt')">${plannerTimingOptions(plannerRoutine(k.routine))}</select>
        <div id="tt_clock" ${plannerRoutine(k.routine)?'hidden':''}><div class="row">
          <div><label>Start time</label><input type="time" id="tt_st" value="${esc(k.time || '')}"></div>
          <div><label>End time</label><input type="time" id="tt_en" value="${esc(k.end || '')}"></div>
        </div></div>
        <label>Repeat on</label>
        <div class="row tt-days">${[...D].map((x, i) => `<label class="tt-day"><input type="checkbox" id="tt_d${i}" ${k.days && k.days[i] === false ? '' : 'checked'}><span>${x}</span></label>`).join('')}</div>
        <div id="tt_reminders" ${plannerRoutine(k.routine)?'hidden':''}><label class="tt-rem-toggle"><input type="checkbox" class="in" id="tt_ro" ${k.remOn ? 'checked' : ''}> Enable reminder</label>
        <label>Reminder time(s) (blank = start time)</label>
        <input id="tt_rm" value="${esc(k.rem || '')}" placeholder="e.g. 07:00, 21:30"></div>
        <div class="row" style="margin-top:10px">
          <button onclick="saveTT('${esc(k.id)}')">Save schedule</button>
          <button class="sec" onclick="clearTT('${esc(k.id)}')">Remove from timetable</button>
        </div>
      </div>`;
    }
    return `<div class="tk">
      <div>
        <b>${plannerRoutine(k.routine)?plannerRoutineLabel(k.routine):esc(k.time)+(k.end?'–'+esc(k.end):'')}</b> ${esc(k.name)}
        <div class="mu">${[...D].map((x, i) => (k.days && k.days[i] === false ? '·' : x)).join(' ')}${k.remOn ? ' · 🔔 ' + esc(k.rem || k.time) : ''}</div>
      </div>
      <div class="row f0" style="gap:8px;flex-wrap:nowrap">
        ${st(c, k, t) === 'done' ? '<span aria-label="Completed">✅</span>' : ''}
        <a href="#" onclick="event.preventDefault();ttEditId='${esc(k.id)}';ttAddOpen=false;render()">Edit</a>
        <a href="#" class="tt-rm" onclick="event.preventDefault();clearTT('${esc(k.id)}')" title="Remove from timetable">✕</a>
      </div>
    </div>`;
  }).join('');

  const addPanel = ttAddOpen ? `<div class="tt-edit" style="margin-top:12px">
    <div class="row sp"><b>Add schedule</b><a class="f0" href="#" onclick="event.preventDefault();ttAddOpen=false;render()">Cancel</a></div>
    ${unscheduled.length ? `<label>Choose existing task (or leave blank to create a new task)</label>
      <select id="tta_ex" onchange="$('tta_nm').disabled=!!this.value">
        <option value="">— Create new scheduled task —</option>
        ${unscheduled.map(k => `<option value="${esc(k.id)}">${esc(k.name)}</option>`).join('')}
      </select>` : ''}
    <label>New task name</label>
    <input id="tta_nm" placeholder="e.g. Evening walk">
    <label>When to do it</label><select id="tta_when" onchange="ttTimingFields('tta')">${plannerTimingOptions('')}</select>
    <div id="tta_clock"><div class="row">
      <div><label>Start time</label><input type="time" id="tta_st" value="08:00"></div>
      <div><label>End time</label><input type="time" id="tta_en"></div>
    </div></div>
    <label>Repeat on</label>
    <div class="row tt-days">${[...D].map((x, i) => `<label class="tt-day"><input type="checkbox" id="tta_d${i}" checked><span>${x}</span></label>`).join('')}</div>
    <div id="tta_reminders"><label class="tt-rem-toggle"><input type="checkbox" class="in" id="tta_ro" checked> Enable reminder</label>
    <label>Reminder time(s) (blank = start time)</label>
    <input id="tta_rm" placeholder="e.g. 08:00"></div>
    <br><br>
    <button style="width:100%" onclick="addTT()">Add to timetable</button>
  </div>` : `<div style="margin-top:10px"><button class="sec sm2" onclick="ttAddOpen=true;ttEditId=null;render()">＋ Add schedule</button></div>`;

  return `<div class="card"><b>🎯 ${esc(g.main || 'No main goal set')}</b>
    ${p !== null ? `<div class="mu">${g.start !== '' || c.recs.length ? 'Start ' + esc(g.start !== '' ? g.start : c.recs[0].v) + ' → ' : ''}Now ${esc(g.current)} → Target ${esc(g.target)} ${esc(g.unit)}</div>${bar(p)}<b>${p}% of goal</b>` : '<p class="mu">Set target &amp; current value in Edit to track numeric progress.</p>'}
    ${g.deadline ? `<div class="mu">Deadline ${esc(g.deadline)}</div>` : ''}
    <label>Add a record (weight, hours, anything — whenever you like)</label>
    <div class="row"><input type="date" id="rd" value="${t}"><input type="number" step="any" id="rv" placeholder="Value (${esc(g.unit)})"><button class="f0" onclick="rec()">Add</button></div>
    ${c.recs.slice().reverse().slice(0, 6).map((r, ri) => {
      const idx = c.recs.length - 1 - ri;
      return `<div class="row sp mu"><span>${esc(r.d)}</span><b>${esc(r.v)} ${esc(g.unit)}</b><a class="f0" href="#" onclick="event.preventDefault();rmRec(${idx})">✕</a></div>`;
    }).join('')}
  </div>

  <div class="card"><b>⭐ Milestones</b>
    ${c.ms.map((m, i) => `<div class="tk"><label style="margin:0;color:var(--t)"><input type="checkbox" class="in" ${m.done ? 'checked' : ''} onchange="CH().ms[${i}].done=this.checked;save();render()"> ${esc(m.t)}</label><span class="mu">${esc(m.d || '')}</span></div>`).join('') || '<p class="mu">None. Add in Edit.</p>'}
  </div>

  <div class="card"><b>🗓 Timetable</b>
    <p class="mu" style="margin-top:2px">Edit times, days, and reminders directly here. Changes save offline and sync automatically.</p>
    ${ttRows || '<p class="mu">No scheduled tasks yet. Add a schedule below.</p>'}
    ${addPanel}
    ${hidden.length?`<h3>Hidden from planner</h3>${hidden.map(k=>`<div class="row sp"><span>${esc(k.name)}</span><button class="sec sm2" onclick="restoreTT(${plArg(k.id)})">Restore</button></div>`).join('')}`:''}
  </div>`;
}

function ttTimingFields(prefix) {
  const routine=plannerRoutine($(prefix+'_when')?.value);
  for(const suffix of ['_clock','_reminders']){
    const el=$(prefix+suffix);if(el)el.hidden=!!routine;
  }
}
function ttReadSchedule(prefix) {
  const routine=plannerRoutine($(prefix+'_when')?.value);
  const time=routine?'':($(prefix+'_st')?.value||'').trim();
  const end=routine?'':($(prefix+'_en')?.value||'').trim();
  if(!routine&&!time){toast('Please choose a start time');return null;}
  if(!routine&&end&&end<=time){toast('End time must be after start time');return null;}
  const days=Array.from({length:7},(_,i)=>!!$(prefix+'_d'+i)?.checked);
  const duty={routine,time,end,days,remOn:!routine&&!!$(prefix+'_ro')?.checked,rem:routine?'':($(prefix+'_rm')?.value||'').trim()};
  if(!routine&&end) duty.dur=toMin(end)-toMin(time);
  return duty;
}
function saveTT(taskId) {
  const k=CH()?.tasks.find(t=>t.id===taskId);
  if(!k)return;
  const values=ttReadSchedule('tt');if(!values)return;
  Object.assign(k,values);delete k.plannerHidden;
  ttEditId=null;save();toast('Schedule saved');render();
}
function clearTT(taskId) {
  const k=CH()?.tasks.find(t=>t.id===taskId);
  if(!k)return;
  if(!confirm('Hide this task from the planner on all dates? The original task, reminders and past logs will be kept.'))return;
  k.plannerHidden=true;
  if(ttEditId===taskId)ttEditId=null;
  save();toast('Hidden from planner only');render();
}
function restoreTT(taskId) {
  const k=CH()?.tasks.find(t=>t.id===taskId);if(!k)return;
  delete k.plannerHidden;save();toast('Restored to planner');render();
}
function addTT() {
  const c=CH();if(!c)return;
  const existingId=$('tta_ex')?.value||'',task=existingId?c.tasks.find(t=>t.id===existingId):null;
  const values=ttReadSchedule('tta');if(!values)return;
  if(existingId&&!task)return;
  if(task){Object.assign(task,values);delete task.plannerHidden;}
  else {
    const name=($('tta_nm')?.value||'').trim();
    if(!name)return toast('Enter a task name or pick an existing task');
    c.tasks.push({id:uid(),name,desc:'',type:'check',target:'',unit:'',...values,from:today()});
  }
  ttAddOpen=false;save();toast('Added to timetable');render();
}

function rec() {
  const c = CH(), v = $('rv').value;
  if (v === '') return;
  c.recs.push({ d: $('rd').value, v });
  c.recs.sort((a, b) => a.d.localeCompare(b.d));
  rcalc();
  render();
}

function rmRec(idx) {
  const c = CH();
  if (!c || idx < 0 || idx >= c.recs.length) return;
  c.recs.splice(idx, 1);
  rcalc();
  render();
}

function rcalc() {
  const c = CH();
  if (c.recs.length) c.goal.current = c.recs[c.recs.length - 1].v;
  save();
}
