/* Web-push reminders: subscribe this device so the server can notify you even when the app is closed */
const b64u = s => Uint8Array.from(atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const pushOK = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function _tzName() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (_) { return null; }
}

async function pushSend(sub) {
  const j = sub.toJSON();
  await api('/push/subscribe', {
    method: 'POST',
    body: JSON.stringify({
      endpoint: j.endpoint,
      keys: j.keys,
      tz_offset: new Date().getTimezoneOffset(),
      tz_name: _tzName(),
    }),
  });
}

async function pushOn() {
  if (DEMO) return toast("Reminders require a real account.");
  try {
    if (!pushOK()) {
      return toast('Push is not supported here. On iPhone/iPad, add the app to the Home Screen first.');
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return toast('Notifications are blocked in your browser settings.');
    const reg = await navigator.serviceWorker.ready;
    const k = (await api('/push/key')).key;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(k) });
    await pushSend(sub);
    localStorage.ct_push = '1';
    toast('Reminders enabled on this device');
    render();
  } catch (e) {
    toast(e.message || 'Could not enable push reminders.');
  }
}

async function pushRefresh() {
  if (DEMO) return toast("Reminders require a real account.");
  try {
    if (!pushOK() || !TOKEN) return;
    const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (!s) {
      localStorage.removeItem('ct_push');
      toast('Subscription expired — please enable reminders again.');
      return render();
    }
    await pushSend(s);
    toast('Timezone updated');
  } catch (e) {
    toast(e.message || 'Could not refresh reminder settings.');
  }
}

async function pushOff() {
  if (DEMO) return toast("Reminders require a real account.");
  try {
    const s = pushOK() && await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (s) {
      if (TOKEN && navigator.onLine) {
        await api('/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: s.endpoint }) }).catch(() => {});
      }
      await s.unsubscribe();
    }
  } catch (_) {}
  localStorage.removeItem('ct_push');
  toast('Reminders turned off');
  render();
}

setTimeout(async () => {
  try {
    if (localStorage.ct_push && TOKEN && navigator.onLine && pushOK()) {
      const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (s) await pushSend(s);
      else localStorage.removeItem('ct_push');
    }
  } catch (_) {}
}, 4000);
