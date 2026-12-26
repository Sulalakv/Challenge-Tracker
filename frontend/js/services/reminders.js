/* Reminder checks + notifications (deduplicates challenge vs planner reminders) */
setInterval(() => {
  if (DEMO || !U || !DB) return;
  const t = today(), n = hm();
  const fired = new Set();

  // 1. Active challenge task reminders
  DB.ch.filter(c => c.status === 'active' && c.start <= t && c.end >= t).forEach(c => {
    sched(c, t).forEach(k => {
      if (st(c, k, t) === 'done' || st(c, k, t) === 'skip') return;
      const times = (k.rem || k.time || '').split(',').map(s => s.trim()).filter(Boolean);
      if (k.remOn && times.includes(n)) {
        fired.add(c.id + ':' + k.id + ':' + n);
        const key = t + n + k.id;
        if (sessionStorage[key]) return;
        sessionStorage[key] = 1;
        toast('⏰ ' + k.name + ' · ' + c.name);
        try { !localStorage.ct_push && Notification.permission === 'granted' && new Notification('⏰ ' + k.name, { body: c.name }); } catch (e) {}
      }
    });
  });

  // 2. Planner personal routines & date-specific overrides (never duplicate challenge reminders!)
  if (typeof collectDayItems === 'function') {
    const day = collectDayItems(t);
    day.scheduled.forEach(it => {
      if (!it.remOn || it.done || it.skipped) return;
      const times = (it.rem || it.start || '').split(',').map(s => s.trim()).filter(Boolean);
      if (!times.includes(n)) return;
      if (it.kind === 'challenge') {
        const dedupId = it.cid + ':' + it.tid + ':' + n;
        if (fired.has(dedupId)) return; // Already fired by challenge reminder
        const key = 'pl_' + t + n + it.cid + it.tid;
        if (sessionStorage[key]) return;
        sessionStorage[key] = 1;
        toast('⏰ ' + it.title + ' · ' + it.challengeName);
        try { !localStorage.ct_push && Notification.permission === 'granted' && new Notification('⏰ ' + it.title, { body: it.challengeName }); } catch (e) {}
      } else {
        const key = 'pl_' + t + n + it.evId;
        if (sessionStorage[key]) return;
        sessionStorage[key] = 1;
        toast('⏰ ' + it.title + ' · ' + it.cat);
        try { !localStorage.ct_push && Notification.permission === 'granted' && new Notification('⏰ ' + it.title, { body: it.cat }); } catch (e) {}
      }
    });
  }
}, 20000);
