from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from . import config
from .db import engine
from .migrations import run_migrations
from .routers import auth, metrics, push, sync

logger = logging.getLogger("challenge_tracker")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    run_migrations(engine)
    yield


app = FastAPI(
    title="Challenge Tracker API",
    version="1.1.0",
    docs_url="/docs" if not config.IS_PROD else None,
    redoc_url="/redoc" if not config.IS_PROD else None,
    lifespan=lifespan,
)

# Ensure migrations also run if app is imported directly in tests without lifespan trigger.
run_migrations(engine)

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Cron-Secret", "X-Admin-Token"],
    expose_headers=["X-Auth-Code", "Retry-After"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "geolocation=(), microphone=(), camera=()")
    if config.IS_PROD:
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(_request: Request, exc: Exception):
    logger.exception("Unhandled server error: %s", type(exc).__name__)
    return JSONResponse(status_code=500, content={"detail": "Internal server error. Please try again later."})


app.include_router(auth.router, prefix="/api")
app.include_router(sync.router, prefix="/api")
app.include_router(push.router, prefix="/api")
app.include_router(metrics.router, prefix="/api")


@app.get("/api/health", tags=["meta"])
def health():
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:
        return JSONResponse(status_code=503, content={"status": "error", "db": "unavailable"})
    return {"status": "ok"}
