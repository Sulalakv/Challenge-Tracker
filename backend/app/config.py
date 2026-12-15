"""Settings come from environment variables (12-factor); safe defaults are for local dev only."""
import os

SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret-change-me")
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./app.db").replace("postgres://", "postgresql://", 1)
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "*").split(",")]
TOKEN_DAYS = int(os.getenv("TOKEN_DAYS", "30"))

# Rate limits (attempts per window)
RATE_LOGIN = int(os.getenv("RATE_LOGIN", "8"))        # per IP+email per 5 min
RATE_REGISTER = int(os.getenv("RATE_REGISTER", "10"))  # per IP per hour

# Web push reminders (generate keys with scripts/gen_vapid.py)
VAPID_PUBLIC_KEY = os.getenv("VAPID_PUBLIC_KEY", "")
VAPID_PRIVATE_KEY = os.getenv("VAPID_PRIVATE_KEY", "")
VAPID_SUBJECT = os.getenv("VAPID_SUBJECT", "mailto:you@example.com")
CRON_SECRET = os.getenv("CRON_SECRET", "")
REMINDER_WINDOW_MIN = int(os.getenv("REMINDER_WINDOW_MIN", "7"))
