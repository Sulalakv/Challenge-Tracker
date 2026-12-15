/* Install button: uses the browser's install prompt where available, instructions elsewhere */
let _ip=null;
addEventListener('beforeinstallprompt',e=>{e.preventDefault();_ip=e;if(typeof U!='undefined'&&U)render()});
addEventListener('appinstalled',()=>{_ip=null;toast('App installed');render()});
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone;
async function installApp(){if(!_ip)return;_ip.prompt();await _ip.userChoice;_ip=null;render()}
function installCard(){if(standalone())return'';const ios=/iphone|ipad|ipod/i.test(navigator.userAgent);return`<div class=card><b>🏠 Install this app</b><p class=mu>${_ip?'Add it to your home screen or desktop. It works offline.':ios?'On iPhone: tap Share, then “Add to Home Screen”.':'Use your browser menu → “Install app” or “Add to Home Screen”.'}</p>${_ip?'<button onclick="installApp()">Install app</button>':''}</div>`}
const installBanner=()=>_ip&&!standalone()?installCard():'';
