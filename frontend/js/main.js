/* keep inputs from losing focus before a tap on a link/button registers */
document.addEventListener('mousedown',e=>{if(e.target.closest('a,button'))e.preventDefault()});
const _render=render,_toast=toast;toast=function(x){_toast(x);iconize($('toast'))};render=function(){_render();if(_fl){toast(_fl);_fl=''}iconize($('app'))};
U=localStorage.ct_s||null;if(U&&!TOKEN)U=null;if(U){DB=ld('ct_d_'+U);if(!DB)U=null;else{DB.todos=DB.todos||{};baseline();syncNow()}}render();
if('serviceWorker'in navigator)addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
