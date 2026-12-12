/* Daily notebook-style to-do list: write any tasks for a day, tick (done) or cross (not done) */
let TD=today();
const tdo=d=>{DB.todos=DB.todos||{};return DB.todos[d]=DB.todos[d]||{items:[],notes:''}};
function todo(){const d=TD,p=tdo(d),dn=p.items.filter(i=>i.s=='done').length,x=p.items.filter(i=>i.s=='x').length,pe=p.items.length-dn-x;
 return`<div class=pad><div class=paper><div class=ttl>TO DO LIST<br>CHECKLIST</div>
 <div class="row sp" style="flex-wrap:nowrap"><button class="sec f0 sm2" onclick="TD=add(TD,-1);render()">‹</button><b style="text-align:center;font-family:var(--hand);font-size:18px">${pd(d).toDateString()}${d==today()?' · Today':''}</b><button class="sec f0 sm2" onclick="TD=add(TD,1);render()">›</button></div>
 <div class="stat"><span class=ok>✓ ${dn} done</span><span class=no>✗ ${x} not done</span><span>○ ${pe} pending</span></div>
 ${p.items.map(i=>`<div class=li><button class="cb ${i.s}" onclick="togT('${i.id}')">${i.s=='done'?'✓':i.s=='x'?'✗':''}</button><input class="ti ${i.s}" value="${esc(i.t)}" oninput="edT('${i.id}',this.value)"><a onclick="delT('${i.id}')">✕</a></div>`).join('')}
 <div class=li><span class="cb"></span><input id=tn class=ti placeholder="Write a task…" onkeydown="if(event.key=='Enter')addT()"><a onclick="addT()">＋ Add</a></div>
 <div class=nt>NOTES:</div><textarea rows=4 oninput="tnote(this.value)">${esc(p.notes)}</textarea></div></div>
 <p class=mu style="text-align:center">Tap the box: ✓ done → ✗ not done → blank</p>${x?`<div style="text-align:center"><button class=sec onclick="moveX()">Copy ✗ not-done tasks to next day</button></div>`:''}`}
function addT(){const v=$('tn').value.trim();if(!v)return;tdo(TD).items.push({id:uid(),t:v,s:''});save();render();setTimeout(()=>$('tn')&&$('tn').focus(),30)}
function togT(id){const i=tdo(TD).items.find(x=>x.id==id),o=['','done','x'];i.s=o[(o.indexOf(i.s)+1)%3];save();if(i.s=='done')_fl='✅ Task completed: '+i.t;render()}
const edT=(id,v)=>{tdo(TD).items.find(x=>x.id==id).t=v;save()},tnote=v=>{tdo(TD).notes=v;save()};
function delT(id){const p=tdo(TD);p.items=p.items.filter(x=>x.id!=id);save();render()}
function moveX(){const n=tdo(add(TD,1));tdo(TD).items.filter(i=>i.s=='x').forEach(i=>n.items.push({id:uid(),t:i.t,s:''}));save();toast('Copied to '+add(TD,1))}
