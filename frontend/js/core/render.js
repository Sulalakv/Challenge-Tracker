/* Main render(): picks the page by route and draws bottom nav */
function render(){const a=$('app');if(!U){a.innerHTML=authV();return}
 const v={dash,list,hist,me,form,det,todo,goals,goal:goalPage}[route]();a.innerHTML=`<main>${v}</main><nav>${[['dash','🏠','Today'],['list','🎯','Challenges'],['todo','📝','To-Do'],['goals','🏆','Goals'],['me','👤','Me']].map(([r,i,l])=>`<button class="${route==r?'on':''}" onclick="go('${r}')">${i}<span>${l}</span></button>`).join('')}</nav>${route=='form'?'':'<button class=fab onclick="newC()">＋</button>'}`}
