/* Register / login / forgot password / reset password / email verification against the backend API (JWT).
   Existing on-device data is kept and synced up on first login. */
let authBusy = false, authMsg = '', authMsgKind = 'info', resetToken = '', verifyResult = null;

let authEmailDraft='', authNameDraft='';
function authErrorMessage(e) {
  if (e.name==='AbortError' || [502,503,504].includes(e.status) || e.message==='Failed to fetch' || e instanceof SyntaxError) {
    return 'The server may be starting or temporarily unavailable. Check your connection and try again shortly.';
  }
  return e.message || 'Could not complete your request. Please try again.';
}
function _authAlert() {
  if (!authMsg && authBusy) return '<div class="notice notice-info" role="status">Connecting to the server… On free hosting, the first request may take a minute or longer.</div>';
  if (!authMsg) return '';
  const cls = authMsgKind === 'ok' ? 'notice-ok' : authMsgKind === 'err' ? 'notice-err' : 'notice-info';
  return `<div class="notice ${cls}" role="status">${esc(authMsg)}</div>`;
}

function _setAuthMode(mode) {
  if (authBusy) return;
  am = mode;
  authMsg = '';
  authMsgKind = 'info';
  render();
}

function _setAuthMsg(msg, kind = 'info') {
  authMsg = msg;
  authMsgKind = kind;
  render();
}

function authV() {
  const head = `<main><h1 style="text-align:center;margin-top:32px">My Challenges</h1>
    <p class="mu" style="text-align:center">Create your own goal. Design your own challenge. Track your daily actions. Measure your progress. Build consistency.</p>`;
  const foot = `<p class="mu" style="text-align:center">Works offline once installed. Data syncs across your devices.</p>
    <p style="text-align:center"><a href="./">← Back to home</a> · <a href="privacy/">Privacy</a></p></main>`;

  if (am === 'forgot') {
    return `${head}<div class="card"><b>Forgot password</b>
      <p class="mu">Enter your account email and we will send a single-use password reset link if the account exists.</p>
      ${_authAlert()}
      <form onsubmit="event.preventDefault();forgotPassword()">
        <label for="fe">Email</label>
        <input id="fe" type="email" autocomplete="email" required>
        <br><br>
        <button type="submit" style="width:100%" ${authBusy ? 'disabled' : ''}>${authBusy ? 'Sending…' : 'Send reset link'}</button>
      </form>
      <p style="text-align:center;margin-bottom:0"><a href="#" onclick="event.preventDefault();_setAuthMode('in')">← Back to login</a></p>
    </div>${foot}`;
  }

  if (am === 'reset') {
    return `${head}<div class="card"><b>Reset your password</b>
      <p class="mu">Choose a new password with at least 8 characters. All older sessions will be signed out.</p>
      ${_authAlert()}
      <form onsubmit="event.preventDefault();submitResetPassword()">
        <label for="rp1">New password (8+ characters)</label>
        <input id="rp1" type="password" autocomplete="new-password" minlength="8" required>
        <label for="rp2">Confirm new password</label>
        <input id="rp2" type="password" autocomplete="new-password" minlength="8" required>
        <br><br>
        <button type="submit" style="width:100%" ${authBusy ? 'disabled' : ''}>${authBusy ? 'Updating…' : 'Update password'}</button>
      </form>
      <p style="text-align:center;margin-bottom:0"><a href="#" onclick="event.preventDefault();resetToken='';_setAuthMode('in')">← Back to login</a></p>
    </div>${foot}`;
  }

  if (am === 'verify') {
    return `${head}<div class="card"><b>Email verification</b>
      ${_authAlert()}
      <p style="text-align:center;margin-top:14px;margin-bottom:0">
        <button onclick="resetToken='';_setAuthMode('in')">Continue to login</button>
      </p>
    </div>${foot}`;
  }

  const isUp = am === 'up';
  return `${head}<div class="card">
    ${_authAlert()}
    <form onsubmit="event.preventDefault();auth()">
      ${isUp ? `<label for="an">Name</label><input id="an" autocomplete="name" maxlength="80" value="${esc(authNameDraft)}" ${authBusy?'disabled':''}>` : ''}
      <label for="ae">Email</label>
      <input id="ae" type="email" autocomplete="email" value="${esc(authEmailDraft)}" ${authBusy?'disabled':''} required>
      <label for="ap">Password ${isUp ? '(8+ characters)' : ''}</label>
      <input id="ap" type="password" autocomplete="${isUp ? 'new-password' : 'current-password'}" ${authBusy?'disabled':''} required>
      <br><br>
      <button type="submit" style="width:100%" ${authBusy ? 'disabled' : ''}>${authBusy ? (isUp ? 'Creating…' : 'Signing in…') : (isUp ? 'Create account' : 'Login')}</button>
    </form>
    ${isUp ? '' : `<p style="text-align:center;margin:10px 0 4px"><a href="#" onclick="event.preventDefault();_setAuthMode('forgot')">Forgot password?</a></p>`}
    <p style="text-align:center;margin-bottom:0"><a href="#" onclick="event.preventDefault();_setAuthMode('${isUp ? 'in' : 'up'}')">${isUp ? 'Have an account? Login' : 'New here? Register'}</a></p>
    <div class="demo-auth-entry"><a class="demo-exit" href="app/?demo=1">Try live demo</a><p class="mu">Explore sample challenges and plans without signing in.</p></div>
  </div>${foot}`;
}

async function auth() {
  if (DEMO || authBusy) return;
  const e = ($('ae')?.value || '').trim().toLowerCase();
  const p = $('ap')?.value || '';
  const isUp = am === 'up', name = ($('an')?.value || '').trim();
  authEmailDraft=e; authNameDraft=name;
  if (!e || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return _setAuthMsg('Please enter a valid email address.', 'err');
  if (p.length < 8) return _setAuthMsg('Password must be at least 8 characters.', 'err');

  authBusy = true;
  authMsg = '';
  render();
  try {
    const r = await api(isUp ? '/auth/register' : '/auth/login', {
      method: 'POST', timeoutMs: 90000,
      body: JSON.stringify({ email: e, password: p, name: isUp ? name : '' }),
    });
    TOKEN = r.token;
    localStorage.ct_tok = TOKEN;
    U = e;
    localStorage.ct_s = e;
    localStorage['ct_ev_' + e] = r.email_verified ? '1' : '0';
    // Reset in-memory state cleanly when switching accounts.
    DB = ld('ct_d_' + e) || { name: r.name, ch: [], cats: [], todos: {}, goals: [], planner: { settings: { ...PLANNER_DEFAULT_SETTINGS }, events: [], days: {} } };
    DB.name = DB.name || r.name;
    DB.todos = DB.todos || {};
    DB.goals = DB.goals || [];
    DB.ch = DB.ch || [];
    DB.cats = DB.cats || [];
    DB.del = DB.del || [];
    if (typeof ensurePlanner === 'function') ensurePlanner();
    sv('ct_d_' + e, DB);
    baseline();
    authBusy = false;
    authMsg = '';
    authEmailDraft=authNameDraft='';
    route = 'dash';
    if (r.verification_notice) _fl = r.verification_notice;
    else if (isUp && r.verification_email_sent) _fl = 'Account created! Check your email to verify your address.';
    render();
    syncNow();
  } catch (x) {
    authBusy = false;
    _setAuthMsg(authErrorMessage(x), 'err');
  }
}

async function forgotPassword() {
  if (authBusy) return;
  const e = ($('fe')?.value || '').trim().toLowerCase();
  if (!e || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return _setAuthMsg('Please enter a valid email address.', 'err');
  authBusy = true;
  authMsg = '';
  render();
  try {
    const r = await api('/auth/forgot-password', { method: 'POST', timeoutMs: 90000, body: JSON.stringify({ email: e }) });
    authBusy = false;
    _setAuthMsg(r.message, r.ok ? 'ok' : 'err');
  } catch (x) {
    authBusy = false;
    _setAuthMsg(authErrorMessage(x), 'err');
  }
}

async function submitResetPassword() {
  if (authBusy) return;
  const p1 = $('rp1')?.value || '';
  const p2 = $('rp2')?.value || '';
  if (p1.length < 8) return _setAuthMsg('Password must be at least 8 characters.', 'err');
  if (p1 !== p2) return _setAuthMsg('New password and confirmation do not match.', 'err');
  if (!resetToken) return _setAuthMsg('Reset link is missing or invalid.', 'err');
  authBusy = true;
  authMsg = '';
  render();
  try {
    const r = await api('/auth/reset-password', {
      method: 'POST', timeoutMs: 90000,
      body: JSON.stringify({ token: resetToken, new_password: p1, confirm_password: p2 }),
    });
    authBusy = false;
    resetToken = '';
    am = 'in';
    _setAuthMsg(r.message || 'Password updated. You can now log in.', 'ok');
    history.replaceState(null, '', location.pathname);
  } catch (x) {
    authBusy = false;
    _setAuthMsg(authErrorMessage(x), 'err');
  }
}

async function verifyEmailToken(tok) {
  am = 'verify';
  authBusy = true;
  authMsg = 'Verifying your email address…';
  authMsgKind = 'info';
  render();
  try {
    const r = await api('/auth/verify-email', { method: 'POST', timeoutMs: 90000, body: JSON.stringify({ token: tok }) });
    authBusy = false;
    if (U) localStorage['ct_ev_' + U] = '1';
    if (U && TOKEN) {
      route = 'me';
      _fl = r.message || 'Email verified!';
      history.replaceState(null, '', location.pathname);
      render();
      refreshAccountStatus();
      return;
    }
    _setAuthMsg(r.message || 'Your email address has been verified. You can log in now.', 'ok');
    history.replaceState(null, '', location.pathname);
  } catch (x) {
    authBusy = false;
    if (U && TOKEN) {
      route = 'me';
      _fl = x.message || 'Verification link is invalid or expired.';
      history.replaceState(null, '', location.pathname);
      render();
      return;
    }
    _setAuthMsg(authErrorMessage(x), 'err');
  }
}

function clearAccountLocalData(email) {
  if (!email) return;
  localStorage.removeItem('ct_d_' + email);
  localStorage.removeItem('ct_ls_' + email);
  localStorage.removeItem('ct_rv_' + email);
  localStorage.removeItem('ct_ev_' + email);
}

function logout(clearLocal = false) {
  if (DEMO) { location.assign(location.pathname); return; }
  const prev = U;
  localStorage.removeItem('ct_s');
  localStorage.removeItem('ct_tok');
  localStorage.removeItem('ct_push');
  if (clearLocal && prev) clearAccountLocalData(prev);
  TOKEN = null;
  U = null;
  DB = null;
  SNAP = {};
  am = 'in';
  authMsg = '';
  route = 'dash';
  render();
}
