# My Challenges — Offline-First Challenge & Goal Tracker (PWA + FastAPI)

Write your long-term **life goals**, design your own challenges (study, skincare, fitness, reading, or anything custom), track daily tasks across **8 tracking methods**, organize your **timetable and reminders**, and watch progress, streaks, heatmaps, and calendars. Works offline after first load, installable as a PWA, and syncs across devices.

**Live demo:** _add your Cloudflare Pages URL after deployment_ · **Privacy:** `/privacy/`

---

## Features

- **8 Challenge Tracking Methods:** Completed/Not completed, Yes/No, Numeric value, Percentage, Duration (minutes), Quantity, Rating (1–5), and Notes.
- **Custom Challenges, Categories & Fields:** Templates (Skincare, Study, Fitness, Reading, Productivity) or blank custom challenges with custom daily fields and categories.
- **Goals & Milestones:** Long-term life goals with step checklists, linked challenges, combined progress rings, and challenge milestones.
- **Directly Editable Timetable:** Add, edit, reschedule, configure repeat days and reminder times, or remove task schedules right inside **Goal & Plan → Timetable** (offline & synced).
- **Daily Dashboard & Notebook To-Do List:** Progress ring, active challenges, today's focus, weekly habit grid, activity log, and paper-style daily to-do checklist (✓ done / ✗ not done / pending).
- **Insights & History:** Completion charts, heatmaps, task consistency, goal history, local progress photos & comparison, and completion reports.
- **Full Account Management:** Registration, login, **Change Password** (with current password verification & stale session revocation), **Forgot/Reset Password** (single-use expiring email tokens), **Email Verification** (with resend & safe migration for existing users), JSON **Data Export & Import**, and **Permanent Account Deletion**.
- **Offline-First Multi-Device Sync:** Synchronous local timestamp/tombstone stamping, conflict resolution (last-write-wins, deletes win exact ties), safe in-flight tracking, and expired/revoked/deleted account handling.
- **Web Push Reminders & PWA:** Installable on Android, desktop, and iPhone/iPad (Add to Home Screen), DST-aware timezone support, deduplicated server push scheduling, expired subscription cleanup, and notification deep linking.
- **SEO Landing Page & Privacy Policy:** Clean public landing page, semantic HTML, Open Graph/Twitter metadata, `robots.txt`, `sitemap.xml`, and private app routes marked `noindex, nofollow`.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | Vanilla JS (ES6), HTML5, CSS3, SVG charts, Service Worker (`sw.js`), Web App Manifest |
| Backend | FastAPI, SQLAlchemy 2, Pydantic v2, PyJWT, scrypt password hashing, `httpx`, `pywebpush` |
| Database | PostgreSQL (Supabase free tier in production); SQLite for local development & tests |
| Email | Configurable free-tier provider: Resend HTTP API, SMTP (STARTTLS/SSL), or `none` |
| DevOps & CI | GitHub Actions (backend + frontend tests & scheduled reminders), Render (API), Cloudflare Pages (frontend) |

---

## Architecture

```mermaid
flowchart LR
    U[Browser / Installed PWA] -->|Offline-first read/write| LS[(localStorage + SW Cache)]
    U -->|POST /api/sync & /api/auth/*| API[FastAPI Backend - Render]
    API --> DB[(PostgreSQL - Supabase / SQLite)]
    API -->|Optional verify/reset emails| EM[Email Provider: Resend / SMTP]
    GHA[GitHub Actions Cron] -->|POST /api/push/tick + X-Cron-Secret| API
    API -->|VAPID Web Push| PS[Browser Push Services]
    PS --> U
```

## Database Architecture

- `users`: account credentials (`pw_hash` with salted scrypt), `email_verified`, `verified_at`, `token_version` (JWT revocation), `last_active_at` (coarse DAU/WAU timestamp).
- `auth_tokens`: SHA-256-hashed, expiring, single-use tokens for `verify_email` and `reset_password`.
- `items`: flexible JSON documents keyed by `(user_id, kind, key)` with client `updated_at` (ms) for LWW conflict resolution, monotonic server `rev` (ms) for incremental pulls, and `deleted` tombstones.
- `push_subs`: Web Push endpoints, encryption keys, `tz_offset`, and optional IANA `tz_name`.
- `push_sent`: 7-day deduplication log `(sub_id, item_key, task_id, day, sched_time)` preventing duplicate notifications.
- `schema_migrations`: versioned migration ledger compatible with SQLite and PostgreSQL.

Migrations are idempotent and run automatically at startup or manually via:
```bash
cd backend && python -m app.migrations
```

---

## Key API Endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Health & DB connectivity check |
| `POST` | `/api/auth/register` | Register account & issue verification token |
| `POST` | `/api/auth/login` | Authenticate & return JWT |
| `GET` | `/api/auth/me` | Current user status (`email_verified`, email readiness) |
| `POST` | `/api/auth/change-password` | Verify current password, update hash, revoke stale sessions |
| `POST` | `/api/auth/forgot-password` | Send expiring single-use reset link (anti-enumeration) |
| `POST` | `/api/auth/reset-password` | Reset password with token, invalidate token & all sessions |
| `POST` | `/api/auth/verify-email` | Confirm email address using verification token |
| `POST` | `/api/auth/resend-verification` | Rate-limited resend (anti-enumeration) |
| `POST` | `/api/auth/logout-all` | Bump `token_version` to revoke all sessions |
| `GET` | `/api/auth/export` | Download authenticated user's synced data as JSON |
| `POST` | `/api/auth/delete-account` | Reauthenticated permanent deletion of user & all data |
| `POST` | `/api/sync` | Incremental offline-first sync (`since` / `rev` / LWW) |
| `GET` | `/api/push/key` | Public VAPID key |
| `GET` | `/api/push/status` | Server push readiness (authenticated) |
| `POST` | `/api/push/subscribe` | Register/update device push subscription + timezone |
| `POST` | `/api/push/unsubscribe` | Remove device push subscription |
| `POST` | `/api/push/tick` | Cron-protected (`X-Cron-Secret`) reminder dispatcher |
| `GET` | `/api/admin/metrics` | Protected (`X-Admin-Token`) aggregate adoption metrics (no PII) |

---

## Local Setup

```bash
# 1. Backend API
cd backend
python -m venv .venv
.venv\Scripts\activate      # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload   # http://localhost:8000/docs

# 2. Frontend (separate terminal)
cd frontend
python -m http.server 5500      # http://localhost:5500
```

See [`.env.example`](.env.example) for all supported environment variables.

## Running Automated Tests

```bash
# Backend tests (isolated temporary SQLite DB; never touches app.db)
cd backend
python -m pytest -v

# Frontend sync & logic tests (Node built-in test runner, zero extra deps)
node --test frontend/tests/sync.test.mjs
```

---

## Deployment & Operations

- **Deployment Guide (free tier):** [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)
- **Manual Testing Checklist:** [`docs/MANUAL_TESTING.md`](docs/MANUAL_TESTING.md)
- **Adoption Metrics SQL:** [`docs/METRICS.sql`](docs/METRICS.sql)

## Security & Privacy Highlights

- Salted `scrypt` password hashing with constant-time comparison and timing-equalized unknown-email login checks.
- HS256 JWTs with `exp`, `iat`, `jti`, and `tv` (`token_version`) server-side revocation.
- Strong `SECRET_KEY` enforcement when `ENV=production`.
- Bounded sliding-window rate limiting across login, registration, forgot/reset password, email verification, password change, account deletion, and sync.
- Strict per-user data isolation on every endpoint; SQLite `PRAGMA foreign_keys=ON`.
- Security headers on both API responses and Cloudflare Pages (`_headers`), explicit CORS allow-list, and sanitized production error responses.
- HTML escaping (`esc()`) across dynamic UI rendering and safe image data-URI checks.
- Zero PII exposed through analytics endpoints or SQL metric queries.

## Known Limitations

- Render free tier sleeps after inactivity (~30–60s cold start); offline-first mode keeps the app responsive.
- In-memory rate limiter is single-instance and resets on restart/deploy.
- GitHub Actions reminder cron is best-effort (may drift by several minutes) and is paused after 60 days of repo inactivity.
- iPhone/iPad Web Push requires iOS 16.4+ and adding the app to the Home Screen first.
- Progress photos are compressed and kept locally in browser `localStorage` rather than uploaded to the sync server.

## Roadmap

- Per-field merge instead of per-record LWW conflict resolution.
- Optional Redis-backed rate limiting when scaling horizontally.
- Optional cloud storage for progress photos.
- Post-launch exploration (intentionally excluded from v1.0): AI recommendations, leaderboards, achievement badges.
