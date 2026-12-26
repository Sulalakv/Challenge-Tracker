"""Idempotent, versioned schema migrations compatible with both SQLite and PostgreSQL.

Run manually with:
    python -m app.migrations
Also called safely during application startup.
"""
import datetime as dt
import logging

from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine

from .db import Base, engine
from . import models  # noqa: F401 - register ORM tables on Base.metadata

logger = logging.getLogger("challenge_tracker.migrations")


def _columns(conn, table: str) -> set[str]:
    return {c["name"] for c in inspect(conn).get_columns(table)}


def _indexes(conn, table: str) -> set[str]:
    return {i["name"] for i in inspect(conn).get_indexes(table) if i.get("name")}


def _m001_auth_verification_and_revocation(conn) -> None:
    """Add email verification, token revocation version, and activity tracking to users."""
    cols = _columns(conn, "users")
    dialect = conn.dialect.name
    bool_true = "1" if dialect == "sqlite" else "TRUE"
    bool_false = "0" if dialect == "sqlite" else "FALSE"

    if "email_verified" not in cols:
        conn.execute(text(f"ALTER TABLE users ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT {bool_false}"))
        # Safe migration strategy: grandfather pre-existing accounts so nobody is locked out.
        conn.execute(text(f"UPDATE users SET email_verified = {bool_true}"))
    if "verified_at" not in cols:
        conn.execute(text("ALTER TABLE users ADD COLUMN verified_at TIMESTAMP"))
        conn.execute(
            text("UPDATE users SET verified_at = CURRENT_TIMESTAMP WHERE email_verified = " + bool_true + " AND verified_at IS NULL")
        )
    if "token_version" not in cols:
        conn.execute(text("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1"))
    if "last_active_at" not in cols:
        conn.execute(text("ALTER TABLE users ADD COLUMN last_active_at TIMESTAMP"))

    idx = _indexes(conn, "users")
    if "ix_users_last_active_at" not in idx:
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_users_last_active_at ON users (last_active_at)"))


def _m002_push_dedup_and_tz(conn) -> None:
    """Add IANA timezone support and update timestamp to push_subs."""
    cols = _columns(conn, "push_subs")
    if "tz_name" not in cols:
        conn.execute(text("ALTER TABLE push_subs ADD COLUMN tz_name VARCHAR(64)"))
    if "updated_at" not in cols:
        conn.execute(text("ALTER TABLE push_subs ADD COLUMN updated_at TIMESTAMP"))


def _m003_sync_indexes(conn) -> None:
    """Add composite indexes used by incremental sync and metrics queries."""
    idx = _indexes(conn, "items")
    if "ix_items_user_rev" not in idx:
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_items_user_rev ON items (user_id, rev)"))
    if "ix_items_user_kind_deleted" not in idx:
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_items_user_kind_deleted ON items (user_id, kind, deleted)"))


MIGRATIONS = [
    ("001_auth_verification_and_revocation", _m001_auth_verification_and_revocation),
    ("002_push_dedup_and_tz", _m002_push_dedup_and_tz),
    ("003_sync_indexes", _m003_sync_indexes),
]


def run_migrations(target_engine: Engine | None = None) -> list[str]:
    """Ensure base tables exist and apply any pending versioned migrations. Returns newly applied versions."""
    eng = target_engine or engine
    # Create any brand-new tables (auth_tokens, push_sent, schema_migrations, etc.) without touching existing data.
    Base.metadata.create_all(eng)
    applied_now: list[str] = []

    with eng.begin() as conn:
        rows = conn.execute(text("SELECT version FROM schema_migrations")).fetchall()
        done = {r[0] for r in rows}
        for version, fn in MIGRATIONS:
            if version in done:
                continue
            logger.info("Applying database migration: %s", version)
            fn(conn)
            conn.execute(
                text("INSERT INTO schema_migrations (version, applied_at) VALUES (:v, :t)"),
                {"v": version, "t": dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)},
            )
            applied_now.append(version)

    return applied_now


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    applied = run_migrations()
    print("Applied migrations:", applied if applied else "none (already up to date)")
