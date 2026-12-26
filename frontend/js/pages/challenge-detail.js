/* Challenge page shell: header + tabs (tab content lives in pages/tabs/) */
function det(){const c=CH();if(!c)return list();const T=[['today','Today'],['progress','Progress'],['cal','Calendar'],['plan','Goal & Plan'],['manage','Manage']];
 return`<a onclick="go('list')">← Back</a><h1>${esc(c.icon)} ${esc(c.name)}</h1><p class=mu>${esc(c.cat)} · ${esc(c.status)} · ${esc(c.desc)}</p><div class=tabs>${T.map(([k,l])=>`<button class="${tab==k?'on':''}" onclick="tab='${k}';render()">${l}</button>`).join('')}</div>${{today:tToday,progress:tProg,cal:tCal,plan:tPlan,manage:tMan}[tab](c)}`}
