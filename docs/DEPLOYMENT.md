# Production Deployment Guide (Free Tier)

This guide deploys **My Challenges** using free hosting services:

- **Database:** Supabase (PostgreSQL free tier)
- **Backend API:** Render (Free Web Service)
- **Frontend & PWA:** Cloudflare Pages (Free static hosting)
- **CI/CD & Scheduled Reminders:** GitHub Actions
- **Transactional Email:** Resend (free tier) or SMTP (e.g., Brevo / Mailtrap)

---

## 1. Create PostgreSQL Database (Supabase)

1. Sign up at [supabase.com](https://supabase.com) and create a new free project.
2. Open **Connect** (top bar) and copy the **Session Pooler** connection string (IPv4-compatible, recommended for Render).
3. Ensure the prefix is `postgresql://` (the backend also converts `postgres://` automatically).
4. **Backup & Recovery:** Supabase free tier does not include automated point-in-time recovery. Schedule periodic manual backups using:
   ```bash
   pg_dump "$DATABASE_URL" --no-owner --no-privileges -Fc -f backup-$(date +%F).dump
   ```
   Test restoring to a scratch database periodically with `pg_restore`.
   Users can also export their own data anytime from **Profile → Export JSON**.

---

## 2. Generate Secrets & VAPID Keys

Run locally inside `backend/.venv`:

```bash
python -c "import secrets; print('SECRET_KEY=' + secrets.token_urlsafe(48))"
python -c "import secrets; print('CRON_SECRET=' + secrets.token_urlsafe(32))"
python -c "import secrets; print('ADMIN_TOKEN=' + secrets.token_urlsafe(32))"
python backend/scripts/gen_vapid.py
```

Keep these private. Never commit them to Git.

---

## 3. Configure Backend API (Render)

1. Push your branch to GitHub (after reviewing changes).
2. On [render.com](https://render.com), choose **New → Blueprint** and select this repository (`render.yaml` is preconfigured).
3. Set the required environment variables marked `sync: false`:
   - `DATABASE_URL` — Supabase pooler URI.
   - `CORS_ORIGINS` — exact Cloudflare Pages URL (e.g., `https://my-challenges.pages.dev`, no trailing slash).
   - `APP_URL` — same Cloudflare Pages URL (used in verification & password reset emails).
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:you@example.com`).
   - Email provider vars (see Section 5 below).
4. Deploy. On startup, the API runs idempotent database migrations automatically (`run_migrations()`).
5. Verify health check: open `https://<your-render-service>.onrender.com/api/health` → expect `{"status":"ok"}`.

To run migrations manually anytime:
```bash
cd backend && DATABASE_URL="postgresql://..." python -m app.migrations
```

---

## 4. Deploy Frontend & PWA (Cloudflare Pages)

1. Edit `frontend/js/config.js` and replace `https://YOUR-API.onrender.com` with your live Render API URL.
2. Update SEO placeholders with your live Cloudflare Pages URL:
   - `frontend/robots.txt` — uncomment and update `Sitemap:`.
   - `frontend/sitemap.xml` — replace `https://YOUR-APP.pages.dev`.
   - `frontend/index.html` — uncomment `<link rel="canonical">` and `<meta property="og:url">`.
3. On Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**:
   - **Production branch:** `main`
   - **Build command:** *(leave empty — pure static site)*
   - **Build output directory:** `frontend`
4. `frontend/_headers` automatically configures security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `X-Robots-Tag: noindex, nofollow` on `/app/*`, and `no-cache` for `sw.js`).
5. Confirm `CORS_ORIGINS` and `APP_URL` on Render match your live Cloudflare Pages domain **exactly** (scheme + host, no trailing slash).

---

## 5. Configure Transactional Email (Free Tier)

### Option A: Resend (Recommended — zero extra dependencies)
1. Create a free account at [resend.com](https://resend.com).
2. Verify a sending domain (or use Resend's sandbox sender only for testing your own inbox).
3. Set on Render:
   - `EMAIL_PROVIDER=resend`
   - `RESEND_API_KEY=re_...`
   - `EMAIL_FROM=My Challenges <noreply@yourdomain.com>`
4. Leave `REQUIRE_EMAIL_VERIFICATION=0` until you successfully verify receipt of both a verification email and a password reset email. Then optionally switch it to `1`.

### Option B: SMTP (Brevo, Mailtrap, Gmail App Password, etc.)
Set on Render:
- `EMAIL_PROVIDER=smtp`
- `SMTP_HOST`, `SMTP_PORT` (`587` for STARTTLS or `465` with `SMTP_USE_SSL=1`), `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`.

> **Important:** If `EMAIL_PROVIDER=none` (default), the API honestly reports `email_sent: false` and never pretends an email was sent.

---

## 6. Enable Scheduled Push Reminders (GitHub Actions)

1. In GitHub repo → **Settings → Secrets and variables → Actions**, add:
   - `API_URL` — your Render backend URL (no trailing slash).
   - `CRON_SECRET` — the exact `CRON_SECRET` value from Render.
2. In `.github/workflows/reminders.yml`, uncomment the `schedule:` / `cron:` lines.
3. Trigger **Send reminders → Run workflow** manually once to confirm `200 OK`.

---

## 7. Monitor Adoption Metrics Safely

Query aggregate metrics without exposing PII using the protected endpoint:

```bash
curl -H "X-Admin-Token: $ADMIN_TOKEN" https://<your-api>.onrender.com/api/admin/metrics
```

Or run the SQL queries in [`docs/METRICS.sql`](METRICS.sql) inside the Supabase SQL Editor.

---

## 8. Free-Tier Limits & Real-World Limitations

- **Render Free Web Service:** Spins down after ~15 min of inactivity; first wake-up takes 30–60s. Because the app is offline-first, users keep working immediately and sync retries when the server wakes. Also the in-memory rate limiter resets on restart/deploy.
- **GitHub Actions Cron:** Free scheduled workflows are best-effort and may be delayed by several minutes under GitHub load (so reminders are not guaranteed to the exact second). GitHub disables scheduled workflows on inactive public repos after 60 days without commits.
- **Supabase Free Tier:** 500 MB database limit; projects pause after 7 days of zero activity. No automated daily backups on the free plan.
- **Cloudflare Pages Free Tier:** Unlimited bandwidth, 500 builds/month.
- **Web Push Compatibility:**
  - **Android (Chrome/Edge/Firefox):** Supported in browser and installed PWA.
  - **Desktop (Chrome/Edge/Firefox):** Supported while browser/OS allows notifications.
  - **iPhone / iPad (iOS 16.4+):** Requires adding the app to the Home Screen first (Safari → Share → Add to Home Screen) and granting permission inside the installed app. Not supported in regular Safari tabs on iOS.
  - Do not rely on reminders for time-critical or medical alerts.
