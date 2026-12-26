/* Core logic: scheduling, completion %, streaks, goal progress, logging */
const sched=(c,d)=>c.tasks.filter(t=>typeof isTaskDue=='function'?isTaskDue(c,t,d):(t.days[pd(d).getDay()]!==false&&(!t.from||t.from<=d)&&(!t.off||d<t.off)));
function st(c,t,d){const l=(c.logs[d]||{})[t.id]||{};if(l.s=='skip')return'skip';const y=t.type;if(y=='check'||y=='yesno')return l.s=='done'?'done':'no';if(y=='notes')return l.n?'done':'no';if(l.v===undefined||l.v==='')return'no';const v=+l.v;if(y=='rating')return v>0?'done':'no';return v>=(+t.target||(y=='percent'?100:1e-9))?'done':'no'}
function ds(c,d){let tot=0,dn=0;const ts=sched(c,d);ts.forEach(t=>{const r=st(c,t,d);if(r!='skip'){tot++;if(r=='done')dn++}});return{tot,dn,ts,pct:tot?Math.round(dn/tot*100):0}}
function ok(c,d){const s=ds(c,d);if(!s.tot)return null;return c.succ.mode=='one'?s.dn>=1:s.pct>=(+c.succ.val||100)}
const logged=(c,d)=>Object.keys(c.logs[d]||{}).length>0;
function cls(c,d){if(d>today())return'f';const s=ds(c,d);if(!s.tot||!logged(c,d))return'';return s.pct>=100?'g':s.pct>0?'y':'r'}
const days=c=>{const a=[];for(let d=c.start;d<=c.end&&a.length<1000;d=add(d,1))a.push(d);return a};
function summary(c){const t=today(),all=days(c),past=all.filter(d=>d<=t);let ok1=0,miss=0,sum=0,n=0,cur=0,lg=0,run=0;past.forEach(d=>{const r=ok(c,d),s=ds(c,d);if(s.tot&&(d<t||logged(c,d))){sum+=s.pct;n++}if(r===true){ok1++;run++;lg=Math.max(lg,run)}else if(r===false&&d<t){miss++;run=0}else if(r===false){}});
 for(let i=past.length-1;i>=0;i--){const r=ok(c,past[i]);if(r===true)cur++;else if(r===false&&past[i]<t)break}
 const el=Math.max(0,Math.min(all.length,diff(c.start,t)+1));return{total:all.length,el,left:Math.max(0,all.length-el),ok:ok1,miss,avg:n?Math.round(sum/n):0,cur,lg,prog:Math.round(ok1/all.length*100)}}
function gp(c){const g=c.goal;if(g.target===''||g.current==='')return null;const s=+(g.start!==''?g.start:(c.recs[0]?c.recs[0].v:0)),cu=+g.current,t=+g.target;return Math.max(0,Math.min(100,t==s?100:Math.round((cu-s)/(t-s)*100)))}
function taskStats(c){const t=today();return c.tasks.map(k=>{let s=0,d=0;days(c).filter(x=>x<=t).forEach(x=>{if(sched(c,x).includes(k)){const r=st(c,k,x);if(r!='skip'&&(x<t||logged(c,x))){s++;if(r=='done')d++}}});return{k,s,d,p:s?Math.round(d/s*100):0}}).filter(x=>x.s)}
let _fl='';
function flag(C,t,d,b){if(b!='done'&&st(C,t,d)=='done')_fl=ds(C,d).pct>=100?'🎉 All tasks completed for today!':'✅ Task completed: '+t.name}
function lg(c,k,d,p){const C=DB.ch.find(x=>x.id==c),t=C.tasks.find(x=>x.id==k),b=st(C,t,d);C.logs[d]=C.logs[d]||{};C.logs[d][k]={...C.logs[d][k],...p};flag(C,t,d,b);save();render()}
function cyc(c,k,d){const C=DB.ch.find(x=>x.id==c),o=['','done','no','skip'],cu=((C.logs[d]||{})[k]||{}).s||'';lg(c,k,d,{s:o[(o.indexOf(cu)+1)%4]})}
function note(c,k,d){const C=DB.ch.find(x=>x.id==c),n=prompt('Note for this task',((C.logs[d]||{})[k]||{}).n||'');if(n!==null)lg(c,k,d,{n})}

function lgq(c,k,d,v){const C=DB.ch.find(x=>x.id==c),t=C.tasks.find(x=>x.id==k),b=st(C,t,d);C.logs[d]=C.logs[d]||{};C.logs[d][k]={...C.logs[d][k],v,s:''};flag(C,t,d,b);save()}
function delTask(c,k){const C=DB.ch.find(x=>x.id==c),t=C.tasks.find(x=>x.id==k);if(!confirm('Remove "'+t.name+'" from this challenge?\nIt disappears from today onward; past records are kept in your progress history.'))return;t.off=today();save();render()}
