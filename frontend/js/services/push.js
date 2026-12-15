/* Web-push reminders: subscribe this device so the server can notify you even when the app is closed */
const b64u=s=>Uint8Array.from(atob((s+'='.repeat((4-s.length%4)%4)).replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const pushOK=()=>'serviceWorker'in navigator&&'PushManager'in window;
async function pushSend(sub){const j=sub.toJSON();await api('/push/subscribe',{method:'POST',body:JSON.stringify({endpoint:j.endpoint,keys:j.keys,tz_offset:new Date().getTimezoneOffset()})})}
async function pushOn(){try{if(!pushOK())return toast('Push is not supported here. On iPhone, add the app to the Home Screen first.');
 if(await Notification.requestPermission()!='granted')return toast('Notifications are blocked in your browser settings');
 const reg=await navigator.serviceWorker.ready,k=(await api('/push/key')).key;
 await pushSend(await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(k)}));localStorage.ct_push='1';toast('Reminders enabled on this device');render()}catch(e){toast(e.message)}}
async function pushOff(){try{const s=pushOK()&&await(await navigator.serviceWorker.ready).pushManager.getSubscription();if(s){await api('/push/unsubscribe',{method:'POST',body:JSON.stringify({endpoint:s.endpoint})});await s.unsubscribe()}}catch(e){}localStorage.removeItem('ct_push');toast('Reminders turned off');render()}
setTimeout(async()=>{try{if(localStorage.ct_push&&TOKEN&&pushOK()){const s=await(await navigator.serviceWorker.ready).pushManager.getSubscription();if(s)pushSend(s)}}catch(e){}},4000);
