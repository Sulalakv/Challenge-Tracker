/* Profile page: account, email verification, password change, notifications, categories, backup, deletion */
let acctStatus = null, acctLoading = false, chpMsg = '', chpKind = '', delMsg = '', delBusy = false;

function _profileAlert(msg, kind) {
  if (!msg) return '';
  const c = kind === 'ok' ? 'notice-ok' : kind === 'err' ? 'notice-err' : 'notice-info';
  return `<div class="notice ${c}" role="status">${esc(msg)}</div>`;
}

async function refreshAccountStatus() {
  if (!TOKEN || !U || !navigator.onLine || acctLoading) return;
  acctLoading = true;
  try {
    const r = await api('/auth/me');
    acctStatus = r;
    localStorage['ct_ev_' + U] = r.email_verified ? '1' : '0';
  } catch (e) {
    if (e.authCode === 'account_not_found') {
      handleAccountInvalid('account_not_found');
      return;
    }
    if (e.authCode === 'token_revoked' || e.authCode === 'token_expired') {
      handleAccountInvalid(e.authCode);
      return;
    }
  } finally {
    acctLoading = false;
    if (route === 'me' && U) render();
  }
}

function me() {
  const verified = acctStatus ? acctStatus.email_verified : localStorage['ct_ev_' + U] === '1';
  const emailReady = acctStatus ? acctStatus.email_service_configured : null;
  const syncStatus = typeof getSyncBadge === 'function' ? getSyncBadge() : '';

  return `<h1>Profile</h1>${installCard()}
  <div class="card"><b>Account</b>
    <div class="row sp" style="margin-top:6px"><span class="mu">Email verification</span><span class="pill ${verified ? 'pill-ok' : 'pill-warn'}">${verified ? 'Verified' : 'Not verified'}</span></div>
    ${!verified ? `<div style="margin-top:8px"><button class="sec sm2" onclick="resendVerify()">Resend verification email</button>${emailReady === false ? '<div class="mu" style="margin-top:4px">Email delivery is not configured on this server yet.</div>' : ''}</div>` : ''}
    ${syncStatus ? `<div class="row sp" style="margin-top:8px"><span class="mu">Cloud sync</span>${syncStatus}</div>` : ''}
    <label for="pn_name">Name</label><input id="pn_name" value="${esc(DB.name)}" onchange="DB.name=this.value.trim()||DB.name;save()">
    <label for="pn_email">Email</label><input id="pn_email" value="${esc(U)}" disabled>
  </div>

  <div class="card"><b>Change password</b>
    <p class="mu">Updating your password signs out any other devices using your old session.</p>
    ${_profileAlert(chpMsg, chpKind)}
    <form onsubmit="event.preventDefault();chp()">
      <label for="cp_cur">Current password</label><input id="cp_cur" type="password" autocomplete="current-password" required>
      <label for="cp_new">New password (8+ characters)</label><input id="cp_new" type="password" autocomplete="new-password" minlength="8" required>
      <label for="cp_con">Confirm new password</label><input id="cp_con" type="password" autocomplete="new-password" minlength="8" required>
      <br><br><button type="submit">Change password</button>
    </form>
  </div>

  <div class="card"><b>🔔 Push reminders</b>
    <p class="mu">Get task reminders even when the app is closed. Turn this on for each device. On iPhone/iPad, add the app to the Home Screen first (Safari → Share → Add to Home Screen).</p>
    ${localStorage.ct_push ? '<p><b>Enabled on this device.</b></p><button class="sec" onclick="pushOff()">Turn off</button> <button class="sec" onclick="pushRefresh()">Refresh timezone</button>' : '<button onclick="pushOn()">Enable reminders</button>'}
    <p class="mu" style="margin-top:8px">Detected timezone: ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone || ('UTC offset ' + new Date().getTimezoneOffset() + ' min'))}. Reminder delivery depends on browser/OS support and is best-effort on free hosting.</p>
  </div>

  <div class="card"><b>Categories</b>
    <p class="mu">${DEFCATS.map(esc).join(', ')}</p>
    ${DB.cats.map((x, i) => `<div class="row sp"><span>${esc(x)}</span><a class="f0" href="#" onclick="event.preventDefault();DB.cats.splice(${i},1);save();render()">remove</a></div>`).join('')}
    <div class="row"><input id="nc" placeholder="New category" onkeydown="if(event.key=='Enter')addCat(this.value)"><button class="f0" onclick="addCat($('nc').value)">Add</button></div>
  </div>

  <div class="card"><b>Backup &amp; data export</b>
    <p class="mu">Export your challenges, goals, to-dos, planner schedules, personal routines, and local progress photos as JSON before switching devices or deleting your account.</p>
    <div class="row"><button class="sec" onclick="exp()">Export JSON</button><label class="file-btn sec">Import JSON<input type="file" accept=".json" onchange="imp(this)" hidden></label></div>
    <p style="margin-top:10px;margin-bottom:0"><a href="privacy/">Privacy &amp; data policy</a></p>
  </div>

  <div class="card"><b>Sessions</b>
    <div class="row" style="margin-top:8px">
      <button class="sec" onclick="logout()">Logout</button>
      <button class="sec" onclick="logoutAll()">Sign out all devices</button>
    </div>
  </div>

  <div class="card danger-zone"><b>Delete account</b>
    <p class="mu">This permanently deletes your account, challenges, goals, to-do lists, history, and push notification subscriptions from the server and clears this device's saved copy. This cannot be undone.</p>
    <p><a href="#" onclick="event.preventDefault();exp()">Download a backup first</a></p>
    ${_profileAlert(delMsg, 'err')}
    <form onsubmit="event.preventDefault();deleteAccount()">
      <label for="da_pw">Confirm your password</label><input id="da_pw" type="password" autocomplete="current-password" required>
      <label for="da_ok">Type DELETE to confirm</label><input id="da_ok" placeholder="DELETE" autocomplete="off" required>
      <br><br><button type="submit" class="dng" ${delBusy ? 'disabled' : ''}>${delBusy ? 'Deleting…' : 'Permanently delete account'}</button>
    </form>
  </div>`;
}

async function chp() {
  const cur = $('cp_cur')?.value || '';
  const np = $('cp_new')?.value || '';
  const cp = $('cp_con')?.value || '';
  if (!cur) { chpMsg = 'Please enter your current password.'; chpKind = 'err'; return render(); }
  if (np.length < 8) { chpMsg = 'New password must be at least 8 characters.'; chpKind = 'err'; return render(); }
  if (np !== cp) { chpMsg = 'New password and confirmation do not match.'; chpKind = 'err'; return render(); }
  if (!navigator.onLine) { chpMsg = 'You must be online to change your password.'; chpKind = 'err'; return render(); }

  try {
    const r = await api('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ current_password: cur, new_password: np, confirm_password: cp }),
    });
    if (r.token) {
      TOKEN = r.token;
      localStorage.ct_tok = TOKEN;
    }
    chpMsg = r.message || 'Password updated successfully.';
    chpKind = 'ok';
    toast('Password updated');
    render();
  } catch (e) {
    chpMsg = e.message || 'Could not change password.';
    chpKind = 'err';
    render();
  }
}

async function resendVerify() {
  if (!navigator.onLine) return toast('Connect to the internet to resend verification email.');
  try {
    const r = await api('/auth/resend-verification', { method: 'POST', body: JSON.stringify({ email: U }) });
    toast(r.message || 'Verification email requested.');
  } catch (e) {
    toast(e.message || 'Could not resend verification email.');
  }
}

async function logoutAll() {
  if (DEMO) return toast("This action requires a real account.");
  if (!confirm('Sign out from all devices? You will need to log in again here too.')) return;
  try {
    if (navigator.onLine) await api('/auth/logout-all', { method: 'POST' });
    logout();
    _setAuthMsg('Signed out from all devices.', 'ok');
  } catch (e) {
    toast(e.message || 'Could not sign out other devices right now.');
  }
}

async function deleteAccount() {
  if (DEMO) return toast("This action requires a real account.");
  if (delBusy) return;
  const pw = $('da_pw')?.value || '';
  const ok = ($('da_ok')?.value || '').trim();
  if (!pw) { delMsg = 'Enter your password to confirm deletion.'; return render(); }
  if (ok !== 'DELETE') { delMsg = 'Please type DELETE in capitals to confirm.'; return render(); }
  if (!navigator.onLine) { delMsg = 'You must be online to delete your account.'; return render(); }
  if (!confirm('Final warning: permanently delete your account and all server data?')) return;

  delBusy = true;
  delMsg = '';
  render();
  try {
    // Unsubscribe this browser from push notifications before deleting the account.
    try {
      const s = pushOK() && await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (s) await s.unsubscribe();
    } catch (_) {}
    await api('/auth/delete-account', {
      method: 'POST',
      body: JSON.stringify({ password: pw, confirm: 'DELETE' }),
    });
    const deletedUser = U;
    delBusy = false;
    logout(true);
    clearAccountLocalData(deletedUser);
    _setAuthMsg('Your account and saved data have been permanently deleted.', 'ok');
  } catch (e) {
    delBusy = false;
    delMsg = e.message || 'Could not delete account.';
    render();
  }
}

function addCat(v) {
  v = (v || '').trim();
  if (v && !cats().includes(v)) {
    DB.cats.push(v);
    save();
  }
  render();
}

function exp() {
  const payload = { ...DB, exported_at: new Date().toISOString(), account: U };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  a.download = 'challenges-backup-' + today() + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function imp(i) {
  const file = i.files && i.files[0];
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const parsed = JSON.parse(r.result);
      if (!parsed || !Array.isArray(parsed.ch)) throw new Error('Invalid backup structure');
      DB = {
        name: parsed.name || DB.name,
        cats: Array.isArray(parsed.cats) ? parsed.cats : [],
        ch: parsed.ch,
        goals: Array.isArray(parsed.goals) ? parsed.goals : [],
        todos: parsed.todos && typeof parsed.todos === 'object' ? parsed.todos : {},
        planner: parsed.planner && typeof parsed.planner === 'object' ? parsed.planner : { settings: { ...PLANNER_DEFAULT_SETTINGS }, events: [], days: {} },
        del: [],
      };
      save();
      toast('Backup imported');
      render();
    } catch (e) {
      toast('Invalid backup file');
    }
  };
  r.readAsText(file);
}
