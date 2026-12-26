"""Settings come from environment variables (12-factor); safe defaults are for local dev only."""
import logging
import os

logger = logging.getLogger("challenge_tracker.config")

ENV = os.getenv("ENV", "development").strip().lower()
IS_PROD = ENV in ("production", "prod")

_DEV_SECRET = "dev-only-insecure-secret-key-change-in-production-0000"
SECRET_KEY = os.getenv("SECRET_KEY", _DEV_SECRET)

if IS_PROD and (SECRET_KEY == _DEV_SECRET or len(SECRET_KEY) < 32):
    raise RuntimeError(
        "SECRET_KEY must be set to a random string of at least 32 characters when ENV=production."
    )

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./app.db").replace("postgres://", "postgresql://", 1)

_raw_cors = os.getenv("CORS_ORIGINS", "" if IS_PROD else "*")
CORS_ORIGINS = [o.strip().rstrip("/") for o in _raw_cors.split(",") if o.strip()]
if IS_PROD and ("*" in CORS_ORIGINS or not CORS_ORIGINS):
    logger.warning(
        "CORS_ORIGINS is empty or contains '*' in production. "
        "Set CORS_ORIGINS to your exact frontend origin(s), e.g. https://your-app.pages.dev."
    )

APP_URL = os.getenv("APP_URL", "http://localhost:5500").rstrip("/")
TOKEN_DAYS = int(os.getenv("TOKEN_DAYS", "30"))

# Token lifetimes
RESET_TOKEN_MINUTES = int(os.getenv("RESET_TOKEN_MINUTES", "30"))
VERIFY_TOKEN_HOURS = int(os.getenv("VERIFY_TOKEN_HOURS", "24"))

# Rate limits (attempts per window)
RATE_LOGIN = int(os.getenv("RATE_LOGIN", "8"))               # per IP+email per 5 min
RATE_REGISTER = int(os.getenv("RATE_REGISTER", "10"))        # per IP per hour
RATE_FORGOT = int(os.getenv("RATE_FORGOT", "5"))             # per IP+email per hour
RATE_FORGOT_IP = int(os.getenv("RATE_FORGOT_IP", "15"))      # per IP per hour
RATE_RESET = int(os.getenv("RATE_RESET", "10"))              # per IP per hour
RATE_VERIFY = int(os.getenv("RATE_VERIFY", "15"))            # per IP per hour
RATE_RESEND = int(os.getenv("RATE_RESEND", "5"))             # per IP+email per hour
RATE_CHANGE_PW = int(os.getenv("RATE_CHANGE_PW", "8"))       # per user per 15 min
RATE_DELETE_ACCOUNT = int(os.getenv("RATE_DELETE_ACCOUNT", "5"))  # per user per hour
RATE_SYNC = int(os.getenv("RATE_SYNC", "120"))               # per user per min

# Email delivery (free-tier providers: "resend", "smtp", or "none")
EMAIL_PROVIDER = os.getenv("EMAIL_PROVIDER", "none").strip().lower()
EMAIL_FROM = os.getenv("EMAIL_FROM", "").strip()
EMAIL_REPLY_TO = os.getenv("EMAIL_REPLY_TO", "").strip()
RESEND_API_KEY = os.getenv("RESEND_API_KEY", "").strip()
SMTP_HOST = os.getenv("SMTP_HOST", "").strip()
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "").strip()
SMTP_PASS = os.getenv("SMTP_PASS", "")
SMTP_USE_SSL = os.getenv("SMTP_USE_SSL", "0").strip().lower() in ("1", "true", "yes")
EMAIL_DEV_LOG = os.getenv("EMAIL_DEV_LOG", "0").strip().lower() in ("1", "true", "yes")
REQUIRE_EMAIL_VERIFICATION = os.getenv("REQUIRE_EMAIL_VERIFICATION", "0").strip().lower() in ("1", "true", "yes")

# Web push reminders (generate keys with scripts/gen_vapid.py)
VAPID_PUBLIC_KEY = os.getenv("VAPID_PUBLIC_KEY", "")
VAPID_PRIVATE_KEY = os.getenv("VAPID_PRIVATE_KEY", "")
VAPID_SUBJECT = os.getenv("VAPID_SUBJECT", "mailto:you@example.com")
CRON_SECRET = os.getenv("CRON_SECRET", "")
REMINDER_WINDOW_MIN = int(os.getenv("REMINDER_WINDOW_MIN", "7"))

# Protected aggregate adoption metrics endpoint
ADMIN_TOKEN = os.getenv("ADMIN_TOKEN", "")
