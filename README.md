# My Challenges — Offline-first Challenge & Goal Tracker (PWA + FastAPI)

Create your own challenges (study, skincare, fitness, anything), add daily tasks with flexible tracking types, and watch progress, streaks and calendars. Installable on phone and laptop, works offline, syncs across devices.

**Live demo:** _add your Cloudflare Pages URL_ · **API docs:** _your-api.onrender.com/docs_

## Stack
| Layer | Tech |
|---|---|
| Frontend | Vanilla JS (ES6), HTML5, CSS3, SVG charts, **PWA** (manifest + service worker) |
| Backend | **FastAPI**, SQLAlchemy 2, Pydantic v2, PyJWT, scrypt password hashing |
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
frontend/  index.html · manifest.webmanifest · sw.js · css/ · js/{core,components,pages,services}/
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

## Roadmap
Web-push reminders, rate limiting, per-field merge instead of per-record, export/import, Docker.
