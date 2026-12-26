/* A separate, backend-independent sample workspace. Never read or write real account records. */
const DEMO_KEY = 'ct_demo_v1';
function demoData() {
  const d = today(), start = add(d, -7), end = add(d, 22);
  const task = (name, type='check', target='', unit='', time='', finish='', routine='') =>
    ({...tk(name,type,target,unit,time,finish),routine,remOn:false,rem:'',dur:time ? toMin(finish)-toMin(time) : (type==='duration'?target:15)});
  const study = {...blank(),id:'demo_study',goalId:'demo_goal',name:'30-Day Learning Challenge',cat:'Study',icon:'📚',
    desc:'Build a consistent learning routine.',start,end,goal:{...blank().goal,main:'Practice a new skill every day'},
    ms:[{t:'Finish the first module',d:add(d,4),done:false}],
    tasks:[task('Study Python','duration',60,'min','09:00','10:00'),task('Practice coding','duration',45,'min','14:00','14:45'),task('Review notes','check','','','','','anytime')]};
  const move = {...blank(),id:'demo_move',name:'Daily Movement',cat:'Fitness',icon:'💪',start,end,
    desc:'Make time for enjoyable movement.',tasks:[task('Morning walk','duration',30,'min','07:00','07:30'),task('Stretch','check','','','','','anytime')]};
  const routine = {...blank(),id:'demo_routine',name:'Morning & Evening Routine',cat:'Self-Care',icon:'🌿',start,end,
    tasks:[task('Morning face wash','check','','','','','morning'),task('Evening face wash','check','','','','','night'),task('Write in journal','check','','','','','night')]};
  const ch = [study,move,routine];
  for(let i=1;i<=7;i++) ch.forEach((c, j) => {
    const logs = {};
    c.tasks.forEach((t,k) => {
      if ((i+j+k)%5!==0) logs[t.id] = t.type==='duration'?{v:t.target}:{s:'done'};
    });
    c.logs[add(d,-i)] = logs;
  });
  study.logs[d] = {[study.tasks[0].id]:{v:60}};
  move.logs[d] = {[move.tasks[0].id]:{v:30}};
  routine.logs[d] = {[routine.tasks[0].id]:{s:'done'}};
  const event = (id,title,cat,startTime,endTime,routine='') => ({
    id:'ev_demo_'+id,title,cat,start:startTime,end:endTime,dur:startTime?toMin(endTime)-toMin(startTime):15,routine,
    fixed:true,locked:!!startTime,rule:{type:'daily',date:start},doneDates:{},overrides:{},remOn:false,rem:''
  });
  return {
    name:'Demo Explorer',cats:[],ch,del:[],
    goals:[{id:'demo_goal',title:'Grow my technical skills',why:'Make steady progress through small daily actions.',target:add(d,60),status:'active',created:start,notes:'Sample goal',steps:[{id:'demo_step1',t:'Choose a learning topic',done:true},{id:'demo_step2',t:'Finish a small project',done:false}]}],
    todos:{[d]:{items:[{id:'demo_todo1',t:'Review yesterday’s notes',s:'done'},{id:'demo_todo2',t:'Organize study materials',s:''},{id:'demo_todo3',t:'Plan tomorrow',s:''}],notes:'Try editing or adding your own sample task.'}},
    planner:{settings:{...PLANNER_DEFAULT_SETTINGS},days:{},events:[
      event('breakfast','Breakfast','Meals','08:00','08:30'),
      event('lunch','Lunch break','Meals','12:30','13:15'),
      event('evening','Prepare for tomorrow','Morning & Night','','','night')
    ]}
  };
}
function saveDemo() {
  if(!DEMO || !DB) return;
  try { sessionStorage.setItem(DEMO_KEY,JSON.stringify({day:today(),db:DB})); } catch (_) {}
}
function initDemo(reset=false) {
  DEMO=true;
  TOKEN=null;
  U='__demo__';
  SNAP={};
  let saved=null;
  if(!reset) {
    try { saved=JSON.parse(sessionStorage.getItem(DEMO_KEY)||'null'); } catch (_) {}
  }
  DB=saved?.day===today() && Array.isArray(saved.db?.ch) ? saved.db : demoData();
  ensurePlanner();
  saveDemo();
}
function demoReset() {
  if(!confirm('Reset this demo to its original sample data? Your real account is not affected.')) return;
  initDemo(true);
  cid=null; tab='today'; cm=null; F=null; GID=null; TD=today();
  plDate=today(); plView='daily'; plCat='ALL'; plModal=null; plModalDraft={};
  go('dash');
  toast('Demo reset');
}
function demoBanner() {
  return '<aside class="demo-banner" aria-label="Interactive demo"><div><b>Interactive demo</b><small>Sample data · changes stay in this tab. No sign-in needed.</small></div><div class="demo-actions"><button class="sec" onclick="demoReset()">Reset</button><a class="demo-exit" href="app/">Exit demo</a></div></aside>';
}
function demoProfile() {
  return `<h1>Profile</h1><div class="card"><b>Sample workspace</b><p class="mu">You can edit challenges, plans, goals and to-dos. This demo works without the API. Changes stay in this browser tab for today; reset anytime.</p><label>Display name</label><input value="${esc(DB.name)}" onchange="DB.name=this.value.trim()||DB.name;save();render()"></div>
  <div class="card"><b>Categories</b><p class="mu">${DEFCATS.map(esc).join(', ')}</p>${DB.cats.map((x,i)=>`<div class="row sp"><span>${esc(x)}</span><a onclick="DB.cats.splice(${i},1);save();render()">remove</a></div>`).join('')}<div class="row"><input id="nc" placeholder="New category"><button class="f0" onclick="addCat($('nc').value)">Add</button></div></div>
  <div class="card"><b>Real accounts</b><p class="mu">Cloud sync, password management, email and push reminders require a real account and are disabled in the demo.</p><div class="demo-actions"><a class="demo-exit" href="app/">Open real app</a><button class="sec" onclick="demoReset()">Reset sample data</button></div><p><a href="https://github.com/Sulalakv/Challenge-Tracker" rel="noopener">View source on GitHub</a></p></div>`;
}
