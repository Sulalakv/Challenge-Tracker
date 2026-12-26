/* keep inputs from losing focus before a tap on a link/button registers */
document.addEventListener('mousedown', e => {
  if (e.target.closest('a,button') && !e.target.closest('form button[type=submit]')) {
    e.preventDefault();
  }
});

const _render = render, _toast = toast;
toast = function(x) { _toast(x); iconize($('toast')); };
render = function() {
  _render();
  if (_fl) { toast(_fl); _fl = ''; }
  iconize($('app'));
};

// Inspect URL query params for password reset, email verification, or notification deep link.
const _params = new URLSearchParams(location.search);
const _resetTok = _params.get('reset');
const _verifyTok = _params.get('verify');
const _deepChal = _params.get('challenge');
const _deepPlan = _params.get('planner');

if (_params.get('demo') === '1' && !_resetTok && !_verifyTok) {
  initDemo();
  render();
} else {
U = localStorage.ct_s || null;
if (U && !TOKEN) U = null;
if (U) {
  DB = ld('ct_d_' + U);
  if (!DB) U = null;
  else {
    DB.todos = DB.todos || {};
    DB.goals = DB.goals || [];
    DB.ch = DB.ch || [];
    DB.cats = DB.cats || [];
    DB.del = DB.del || [];
    if (typeof ensurePlanner === 'function') ensurePlanner();
    // Restore baseline from saved DB so unsynced offline edits stamped before reload remain dirty!
    baseline();
    if (_deepChal && DB.ch.some(c => c.id === _deepChal)) {
      cid = _deepChal;
      route = 'det';
      tab = 'today';
    } else if (_deepPlan) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(_deepPlan) && typeof plDate !== 'undefined') plDate = _deepPlan;
      route = 'planner';
    }
    syncNow();
    if (typeof refreshAccountStatus === 'function') refreshAccountStatus();
  }
}

if (_verifyTok) {
  verifyEmailToken(_verifyTok);
} else if (_resetTok && !U) {
  resetToken = _resetTok;
  am = 'reset';
  render();
} else if (_resetTok && U) {
  // User opened a reset link while already logged in -> offer reset screen cleanly
  logout();
  resetToken = _resetTok;
  am = 'reset';
  render();
} else {
  render();
}

}

if ('serviceWorker' in navigator) {
  addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            toast('App updated — reload for the latest version.');
          }
        });
      });
    }).catch(() => {});
  });
}
