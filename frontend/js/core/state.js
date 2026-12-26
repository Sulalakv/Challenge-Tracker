/* App state, date helpers, constants, router */
const $=i=>document.getElementById(i),pad=n=>String(n).padStart(2,'0'),ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()),today=()=>ymd(new Date()),pd=s=>new Date(s+'T00:00:00'),add=(s,n)=>{const d=pd(s);d.setDate(d.getDate()+n);return ymd(d)},diff=(a,b)=>Math.round((pd(b)-pd(a))/864e5),hm=()=>{const n=new Date();return pad(n.getHours())+':'+pad(n.getMinutes())},uid=()=>Math.random().toString(36).slice(2,8),esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])),ld=k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch(_){return null}},sv=(k,v)=>localStorage.setItem(k,JSON.stringify(v)),H=s=>{let x=5381;for(const c of s)x=(x*33^c.charCodeAt(0))>>>0;return x.toString(36)};
const DEFCATS=['Skincare','Fitness','Weight Management','Study','Productivity','Health','Self-Care','Reading','Skill Development','Career Development','Financial Goals','Personal Development','Custom Challenge'];
const TYPES={check:'Completed / Not completed',yesno:'Yes / No',number:'Numeric value',percent:'Percentage',duration:'Duration (minutes)',quantity:'Quantity',rating:'Rating (1-5)',notes:'Notes'};
let DEMO=false, U=null,DB=null,route='dash',cid=null,tab='today',vd=today(),cm=null,F=null,am='in';
function save(){if(!U||!DB)return;if(DEMO){saveDemo();return}if(typeof stamp=='function')stamp();sv('ct_d_'+U,DB);if(typeof queueSync=='function')queueSync()}
const CH=()=>DB.ch.find(c=>c.id==cid),cats=()=>[...DEFCATS,...DB.cats];
function toast(m){const t=$('toast');t.textContent=m;t.style.display='block';setTimeout(()=>t.style.display='none',3500)}
function go(r,id,t){route=r;if(id)cid=id;if(t)tab=t;vd=today();render();scrollTo(0,0)}
