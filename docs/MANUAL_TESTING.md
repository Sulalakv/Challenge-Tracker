# Manual Testing Checklist (Pre-Launch QA)

Mark each item only after testing it directly in your browser / device.

## 1. Landing Page, SEO & Privacy
- [ ] Open `/` — warm pastel theme, typography, features, FAQ, and mobile/desktop layouts look clean.
- [ ] Click **Get started for free** / **Open app** — navigates cleanly to `/app/`.
- [ ] Open `/privacy/` — accurately reflects offline storage, export, deletion, verification, and notifications.
- [ ] Confirm `/robots.txt` allows `/` and `/privacy/`, disallows `/app/`.
- [ ] Confirm `/app/` has `<meta name="robots" content="noindex, nofollow">`.

## 2. Account Lifecycle
- [ ] Register a new account with valid email & 8+ char password.
- [ ] Check email verification badge shows **Not verified** initially (or **Verified** after clicking link).
- [ ] Click **Resend verification email** (requires configured email provider) and verify link marks account **Verified**.
- [ ] Log out and log in again with valid credentials.
- [ ] Confirm wrong password shows a clear error message.
- [ ] **Change password:** Wrong current password fails; mismatched confirmation fails; valid change succeeds and invalidates another browser's old session.
- [ ] **Forgot & reset password:** Request reset link → verify generic message (no enumeration) → open `?reset=<token>` link → set new password → confirm old link cannot be reused → confirm old session is revoked.
- [ ] **Export JSON:** Download backup from Profile → inspect valid JSON containing challenges, goals, and to-dos.
- [ ] **Account deletion:** Requires password + `DELETE` → removes account from server, clears local data on current device, prevents logging in again.
- [ ] **Stale offline device after deletion:** Device B makes offline edits, reconnects → receives account deleted error, wipes Device B's cached data for that account, and does NOT resurrect deleted server records.

## 3. Core Features
- [ ] Create challenges using all 8 tracking types (check, yes/no, number, percent, duration, quantity, rating, notes).
- [ ] Custom categories and custom daily fields work and persist across refresh.
- [ ] Dashboard progress ring, streaks, weekly habit tracker, weekly log, and next milestone update properly.
- [ ] Calendar dates open the selected day; heatmaps and SVG charts render cleanly.
- [ ] Goals and milestones link to challenges and calculate combined progress.
- [ ] Notebook-style daily To-Do list cycles ✓ / ✗ / blank and copies ✗ tasks to next day.
- [ ] History displays completed/cancelled/archived challenges and reports.

## 4. Editable Timetable
- [ ] Open a challenge → **Goal & Plan** → **Timetable**.
- [ ] Click **Add schedule** → schedule an existing task and also create a new scheduled task.
- [ ] Click **Edit** on a scheduled task → update start/end time, toggle days, toggle reminder, edit reminder time → **Save schedule**.
- [ ] Refresh browser while offline → confirm timetable changes persist.
- [ ] Reconnect and verify timetable changes appear on a second browser/device.
- [ ] Remove a schedule (`✕`) → confirm task & past logs remain intact.

## 5. Offline-First Sync & PWA
- [ ] Load `/app/` online once, verify Service Worker registers in DevTools → Application.
- [ ] Go offline (DevTools Offline / Airplane mode):
  - [ ] Create a challenge, edit a task, complete a task, edit timetable, add a to-do, delete a challenge.
  - [ ] **Immediately refresh the page while still offline** → confirm ALL edits and deletions persist!
  - [ ] Reconnect to internet → confirm automatic sync completes and changes appear on a second browser.
- [ ] Test account switching (User A → logout → User B) → zero data leakage between accounts.
- [ ] Test browser console → no unexpected JS errors.
- [ ] Install PWA on Android (Chrome), desktop (Chrome/Edge), and iPhone/iPad (Safari → Share → Add to Home Screen).
- [ ] Launch installed PWA → opens directly into `/app/` (dashboard or login).

## 6. Real-Device Push Notifications (Requires Live Deployment + VAPID + Cron)
- [ ] Android Chrome / installed PWA: enable reminders → trigger `/api/push/tick` → receive notification once (no duplicate on second tick within 7 min).
- [ ] Desktop Chrome/Edge: enable reminders → click notification → focuses/opens app to the challenge.
- [ ] iPhone/iPad (iOS 16.4+): installed Home Screen PWA → enable reminders → verify permission prompt & delivery.
- [ ] Disable reminders → confirm no further push notifications arrive.
