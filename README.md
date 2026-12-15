# My Challenges — Offline-first Challenge & Goal Tracker (PWA + FastAPI)

Write your long-term **life goals** and plan the steps, then create your own challenges (study, skincare, fitness, anything), add daily tasks with flexible tracking types, and watch progress, streaks and calendars. Installable on phone and laptop, works offline, syncs across devices.

**Live demo:** _add your Cloudflare Pages URL_ · **API docs:** _your-api.onrender.com/docs_

## Features
- **Life goals:** write big goals ("get a good job"), break them into steps, link tracking challenges; goal progress combines steps + challenges.
- **Challenges:** custom tasks, 8 tracking types, goals & milestones, streaks, calendar, charts, reports.
- **Daily to-do notebook**, reminders, photos, history, offline PWA, multi-device sync.

## Stack
| Layer | Tech |
|---|---|
| Frontend | Vanilla JS (ES6), HTML5, CSS3, SVG charts, **PWA** (manifest + service worker) |
| Backend | **FastAPI**, SQLAlchemy 2, Pydantic v2, PyJWT, scrypt password hashing, rate limiting, web push (VAPID) |
| Database | PostgreSQL (Supabase/Neon free tier); SQLite for local dev & tests |
| DevOps | GitHub Actions CI, Render (API), Cloudflare Pages (frontend), 12-factor config |

## Architecture
```
 Browser / installed PWA                     FastAPI (Render)              PostgreSQL
 ┌──────────────────────────┐   push changed   ┌──────────────────┐        ┌─────────┐
 │ UI pages  →  logic       │  ─────────────▶  │ POST /api/sync   │ ─────▶ │ users   │
 │ localStorage (working    │  ◀─────────────  │ POST /api/auth/* │        │ items   │
 │ copy, works offline)     │   pull since rev │ JWT + scrypt     │        │ (JSON)  │
 │ Service worker (shell)   │                  └──────────────────┘        └─────────┘
 └──────────────────────────┘
```
**Key design decisions**
- **Flexible schema:** each challenge, daily to-do and profile is a JSON document in one `items` table, so users can define any task type or custom field without migrations.
- **Offline-first sync:** the app always works from local data; edits are pushed in the background. The server returns records newer than the client's `rev`. Conflicts use **last-write-wins per record** (client edit timestamp). Deletes sync as tombstones.
- **Security:** scrypt-hashed passwords, signed JWTs with expiry, per-user data isolation, input validation, record-size limits, env-based secrets, CORS allow-list.
- **Free-tier friendly:** Render's free API sleeps when idle, but offline-first means users never wait on it.

## Project structure
```
backend/   app/{main,config,db,models,schemas,security}.py · app/routers/{auth,sync}.py · tests/
frontend/  (pages: dashboard, goals, challenges, todo, history, profile) index.html · manifest.webmanifest · sw.js · css/ · js/{core,components,pages,services}/
render.yaml · .github/workflows/ci.yml
```

## Run locally
```bash
cd backend && python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt && uvicorn app.main:app --reload    # http://localhost:8000/docs
cd ../frontend && python -m http.server 5500                        # http://localhost:5500
pytest -q   # in backend/
```

## Deploy (all free)
1. **Database:** create a free Postgres project on Supabase or Neon; copy the connection string.
2. **API:** Render → New → Blueprint → pick this repo (uses `render.yaml`). Set `DATABASE_URL` and `CORS_ORIGINS` (your frontend URL).
3. **Frontend:** edit `frontend/js/config.js` with the Render URL, then Cloudflare Pages → connect repo → build output directory `frontend`.
4. Open the site → Install app (Android/desktop) or Share → Add to Home Screen (iPhone).

## API
`POST /api/auth/register` · `POST /api/auth/login` · `POST /api/sync` · `GET /api/health` (interactive docs at `/docs`)

## Push reminders & scheduler (free)
1. `pip install -r backend/requirements.txt && python backend/scripts/gen_vapid.py` → add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` to Render env vars.
2. Copy Render's generated `CRON_SECRET`. In GitHub → Settings → Secrets → Actions add `CRON_SECRET` and `API_URL` (your Render URL).
3. `.github/workflows/reminders.yml` calls `POST /api/push/tick` every 5 min; the server sends due reminders to subscribed devices.
4. In the app: Me → Enable reminders (on iPhone, add to Home Screen first).

Security notes: login is rate-limited (8 tries / 5 min per IP+email, env-configurable), registration 10/hour per IP.

## Roadmap
Per-field merge instead of per-record, export/import, Docker.
