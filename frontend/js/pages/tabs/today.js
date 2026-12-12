/* Challenge tab: Today (tasks, daily fields, notes) */
function tToday(c){const d=vd,s=ds(c,d),fl=(c.fl[d]||{});return`<div class="row sp"><button class="sec f0" onclick="vd=add(vd,-1);render()">‹</button><b style="text-align:center">${pd(d).toDateString()}</b><button class="sec f0" onclick="vd=add(vd,1);render()">›</button></div>
 <div class=card><div class="row sp"><span>Daily completion</span><b class=f0>${s.pct}%</b></div>${bar(s.pct)}${tasksBlock(c,d)}</div>
 ${c.fields.length?`<div class=card><b>Daily tracking</b>${c.fields.map(f=>`<label>${esc(f.name)}</label>${f.type=='text'?`<input value="${esc(fl[f.id]??'')}" oninput="fq('${f.id}',this.value)" onchange="render()">`:f.type=='yesno'?`<select oninput="fq('${f.id}',this.value)" onchange="render()"><option></option>${['Yes','No'].map(o=>`<option ${fl[f.id]==o?'selected':''}>${o}</option>`).join('')}</select>`:`<input type=number step=any ${f.type=='rating'?'min=1 max=5':''} value="${fl[f.id]??''}" oninput="fq('${f.id}',this.value)" onchange="render()">`}`).join('')}</div>`:''}
 <div class=card><b>Daily notes</b><textarea rows=3 oninput="dn(this.value)">${esc((c.dnotes||{})[d]||'')}</textarea></div>`}
function fv(f,v){const c=CH();c.fl[vd]=c.fl[vd]||{};c.fl[vd][f]=v;save();render()}
function fq(f,v){const c=CH();c.fl[vd]=c.fl[vd]||{};c.fl[vd][f]=v;save()}
function dn(v){const c=CH();c.dnotes=c.dnotes||{};c.dnotes[vd]=v;save()}
