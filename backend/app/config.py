"""Settings come from environment variables (12-factor); safe defaults are for local dev only."""
import os

SECRET_KEY = os.getenv("SECRET_KEY", "dev-secret-change-me")
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./app.db").replace("postgres://", "postgresql://", 1)
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "*").split(",")]
TOKEN_DAYS = int(os.getenv("TOKEN_DAYS", "30"))
