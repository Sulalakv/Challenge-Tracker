/* API client + offline-first sync. localStorage is the working copy; changes are pushed in the background. */
let TOKEN=localStorage.ct_tok||null,SNAP={},syncing=false,_st;
async function api(path,opt={}){const r=await fetch(window.API_URL+'/api'+path,{...opt,headers:{'Content-Type':'application/json',...(TOKEN?{Authorization:'Bearer '+TOKEN}:{})}});
 if(!r.ok){const d=(await r.json().catch(()=>({}))).detail;throw new Error(typeof d=='string'?d:'Please check your input')}return r.json()}
const strip=o=>JSON.stringify(o,(k,v)=>k=='_u'?undefined:v);
function baseline(){SNAP={};DB.ch.forEach(c=>SNAP['c'+c.id]=strip(c));G().forEach(g=>SNAP['g'+g.id]=strip(g));Object.entries(DB.todos||{}).forEach(([d,p])=>SNAP['t'+d]=strip(p));SNAP.m=strip({n:DB.name,c:DB.cats})}
function stamp(){const t=Date.now(),chk=(k,o,f)=>{const s=strip(o);if(SNAP[k]!==s){SNAP[k]=s;f(t)}};
 DB.ch.forEach(c=>chk('c'+c.id,c,x=>c._u=x));Object.entries(DB.todos||{}).forEach(([d,p])=>chk('t'+d,p,x=>p._u=x));G().forEach(g=>chk('g'+g.id,g,x=>g._u=x));chk('m',{n:DB.name,c:DB.cats},x=>DB.mu=x);
 DB.del=DB.del||[];Object.keys(SNAP).filter(k=>k[0]=='c'&&!DB.ch.some(c=>'c'+c.id==k)).forEach(k=>{DB.del.push({kind:'challenge',key:k.slice(1),_u:t});delete SNAP[k]});Object.keys(SNAP).filter(k=>k[0]=='g'&&!G().some(g=>'g'+g.id==k)).forEach(k=>{DB.del.push({kind:'goal',key:k.slice(1),_u:t});delete SNAP[k]})}
function queueSync(){clearTimeout(_st);_st=setTimeout(syncNow,1500)}
function apply(items){DB.todos=DB.todos||{};items.forEach(it=>{const d=it.data;
 if(it.kind=='challenge'){const i=DB.ch.findIndex(c=>c.id==it.key),loc=DB.ch[i];if(loc&&(loc._u||0)>=it.updated_at)return;
  if(it.deleted){if(i>=0)DB.ch.splice(i,1);delete SNAP['c'+it.key];return}
  d._u=it.updated_at;d.photos=loc?loc.photos||[]:[];i>=0?DB.ch[i]=d:DB.ch.push(d);SNAP['c'+it.key]=strip(d)}
 else if(it.kind=='todo'){const loc=DB.todos[it.key];if(loc&&(loc._u||0)>=it.updated_at)return;if(it.deleted)delete DB.todos[it.key];else{d._u=it.updated_at;DB.todos[it.key]=d;SNAP['t'+it.key]=strip(d)}}
 else if(it.kind=='goal'){const L=G(),i=L.findIndex(g=>g.id==it.key),loc=L[i];if(loc&&(loc._u||0)>=it.updated_at)return;if(it.deleted){if(i>=0)L.splice(i,1);delete SNAP['g'+it.key];return}d._u=it.updated_at;i>=0?L[i]=d:L.push(d);SNAP['g'+it.key]=strip(d)}
 else if(it.kind=='meta'&&(DB.mu||0)<it.updated_at){DB.name=d.name||DB.name;DB.cats=d.cats||[];DB.mu=it.updated_at;SNAP.m=strip({n:DB.name,c:DB.cats})}})}
async function syncNow(){if(!TOKEN||!U||!DB||syncing||!navigator.onLine)return;syncing=true;
 try{stamp();const last=+(localStorage['ct_ls_'+U]||0),since=+(localStorage['ct_rv_'+U]||0),items=[];
  DB.ch.forEach(c=>{if((c._u||1)>last)items.push({kind:'challenge',key:c.id,data:{...c,photos:[]},updated_at:c._u||1})});
  Object.entries(DB.todos||{}).forEach(([d,p])=>{if((p._u||1)>last)items.push({kind:'todo',key:d,data:p,updated_at:p._u||1})});
  G().forEach(g=>{if((g._u||1)>last)items.push({kind:'goal',key:g.id,data:g,updated_at:g._u||1})});
  if((DB.mu||1)>last)items.push({kind:'meta',key:'profile',data:{name:DB.name,cats:DB.cats},updated_at:DB.mu||1});
  (DB.del||[]).forEach(x=>items.push({kind:x.kind,key:x.key,data:{},updated_at:x._u,deleted:true}));
  const r=await api('/sync',{method:'POST',body:JSON.stringify({since,items})});
  apply(r.items);DB.del=[];localStorage['ct_ls_'+U]=Date.now();localStorage['ct_rv_'+U]=r.rev;sv('ct_d_'+U,DB);
  if(r.items.length&&route!='form')render()}catch(e){console.warn('sync failed',e.message)}finally{syncing=false}}
window.addEventListener('online',syncNow);document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncNow()});setInterval(syncNow,60000);
