"""Comprehensive launch-readiness tests covering auth lifecycle, security, sync, push dedup, metrics, and migrations."""
import datetime as dt
import os
import shutil
import sqlite3
import tempfile
import uuid

from fastapi.testclient import TestClient
import jwt
from sqlalchemy import create_engine, select

from app import config, email_service, migrations
from app.db import SessionLocal
from app.main import app
from app.models import AuthToken, Item, PushSent, PushSub, User
from app.reminders import due, is_done, match_window, record_sent
from app.routers import push as push_router
from app.security import hash_token, utcnow_naive

client = TestClient(app)


def signup(email=None, password="password123", name="Tester"):
    email = email or f"{uuid.uuid4().hex[:8]}@t.dev"
    r = client.post("/api/auth/register", json={"email": email, "password": password, "name": name})
    assert r.status_code == 201
    data = r.json()
    return data, {"Authorization": "Bearer " + data["token"]}


def test_security_headers_and_expired_token():
    r = client.get("/api/health")
    assert r.headers.get("X-Content-Type-Options") == "nosniff"
    assert r.headers.get("X-Frame-Options") == "DENY"
    assert "Referrer-Policy" in r.headers

    u, _ = signup()
    expired = jwt.encode(
        {"sub": "1", "tv": 1, "exp": dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=5)},
        config.SECRET_KEY,
        algorithm="HS256",
    )
    res = client.post("/api/sync", json={"since": 0, "items": []}, headers={"Authorization": "Bearer " + expired})
    assert res.status_code == 401
    assert res.headers.get("X-Auth-Code") == "token_expired"
    # Missing token
    miss = client.post("/api/sync", json={"since": 0, "items": []})
    assert miss.status_code == 401
    assert miss.headers.get("X-Auth-Code") == "missing_token"
    assert u["email_verified"] is False


def test_change_password_and_session_revocation():
    u, old_h = signup()
    # Wrong current password
    r = client.post(
        "/api/auth/change-password",
        json={"current_password": "wrongpassword", "new_password": "newpassword123", "confirm_password": "newpassword123"},
        headers=old_h,
    )
    assert r.status_code == 400
    # Mismatched confirmation
    r = client.post(
        "/api/auth/change-password",
        json={"current_password": "password123", "new_password": "newpassword123", "confirm_password": "different123"},
        headers=old_h,
    )
    assert r.status_code == 400
    # Same as current password
    r = client.post(
        "/api/auth/change-password",
        json={"current_password": "password123", "new_password": "password123", "confirm_password": "password123"},
        headers=old_h,
    )
    assert r.status_code == 400
    # Success
    r = client.post(
        "/api/auth/change-password",
        json={"current_password": "password123", "new_password": "newpassword123", "confirm_password": "newpassword123"},
        headers=old_h,
    )
    assert r.status_code == 200
    new_h = {"Authorization": "Bearer " + r.json()["token"]}
    # Old session token is revoked
    revoked = client.get("/api/auth/me", headers=old_h)
    assert revoked.status_code == 401
    assert revoked.headers.get("X-Auth-Code") == "token_revoked"
    # New session token works
    assert client.get("/api/auth/me", headers=new_h).status_code == 200
    # Old password no longer logs in, new password does
    assert client.post("/api/auth/login", json={"email": u["email"], "password": "password123"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": u["email"], "password": "newpassword123"}).status_code == 200


def test_forgot_and_reset_password_flow(monkeypatch):
    sent_tokens = {}

    def fake_send_reset(to_email, name, token):
        sent_tokens[to_email] = token
        return True, "sent"

    monkeypatch.setattr(email_service, "send_password_reset_email", fake_send_reset)
    monkeypatch.setattr(email_service, "is_configured", lambda: True)

    u, old_h = signup()
    # Unknown email returns same generic message (anti-enumeration)
    unk = client.post("/api/auth/forgot-password", json={"email": "nobody@example.com"})
    known = client.post("/api/auth/forgot-password", json={"email": u["email"]})
    assert unk.status_code == 200 and known.status_code == 200
    assert unk.json()["message"] == known.json()["message"]
    assert "nobody@example.com" not in sent_tokens
    tok = sent_tokens[u["email"]]

    # Confirm mismatch rejected
    bad = client.post("/api/auth/reset-password", json={"token": tok, "new_password": "newpassword9", "confirm_password": "otherpassword"})
    assert bad.status_code == 400
    # Valid reset succeeds
    ok = client.post("/api/auth/reset-password", json={"token": tok, "new_password": "newpassword9", "confirm_password": "newpassword9"})
    assert ok.status_code == 200
    # Token is single-use
    reuse = client.post("/api/auth/reset-password", json={"token": tok, "new_password": "anotherpass9", "confirm_password": "anotherpass9"})
    assert reuse.status_code == 400
    # Existing session is revoked
    revoked = client.get("/api/auth/me", headers=old_h)
    assert revoked.status_code == 401
    assert revoked.headers.get("X-Auth-Code") == "token_revoked"
    # Can log in with new password
    assert client.post("/api/auth/login", json={"email": u["email"], "password": "newpassword9"}).status_code == 200

    # Expired token rejected
    client.post("/api/auth/forgot-password", json={"email": u["email"]})
    tok2 = sent_tokens[u["email"]]
    with SessionLocal() as db:
        row = db.scalar(select(AuthToken).where(AuthToken.token_hash == hash_token(tok2)))
        row.expires_at = utcnow_naive() - dt.timedelta(minutes=1)
        db.commit()
    exp = client.post("/api/auth/reset-password", json={"token": tok2, "new_password": "expiredpass9", "confirm_password": "expiredpass9"})
    assert exp.status_code == 400


def test_email_verification_and_rate_limit(monkeypatch):
    sent = {}

    def fake_send_verify(to_email, name, token):
        sent[to_email] = token
        return True, "sent"

    monkeypatch.setattr(email_service, "send_verification_email", fake_send_verify)
    monkeypatch.setattr(email_service, "is_configured", lambda: True)

    u, h = signup()
    assert u["email_verified"] is False
    assert u["verification_email_sent"] is True
    tok = sent[u["email"]]
    assert client.get("/api/auth/me", headers=h).json()["email_verified"] is False

    res = client.post("/api/auth/verify-email", json={"token": tok})
    assert res.status_code == 200
    assert client.get("/api/auth/me", headers=h).json()["email_verified"] is True

    # Reusing verification token fails
    assert client.post("/api/auth/verify-email", json={"token": tok}).status_code == 400

    # Resend rate limit (3/hr per IP+email in conftest)
    codes = [client.post("/api/auth/resend-verification", json={"email": u["email"]}).status_code for _ in range(4)]
    assert codes == [200, 200, 200, 429]


def test_unconfigured_email_never_claims_sent(monkeypatch):
    monkeypatch.setattr(email_service, "is_configured", lambda: False)
    monkeypatch.setattr(config, "EMAIL_PROVIDER", "none")
    monkeypatch.setattr(config, "EMAIL_DEV_LOG", False)
    u, _ = signup()
    assert u["verification_email_sent"] is False
    forgot = client.post("/api/auth/forgot-password", json={"email": u["email"]}).json()
    assert forgot["ok"] is False and forgot["email_sent"] is False


def test_logout_all_revokes_session():
    _, h = signup()
    assert client.get("/api/auth/me", headers=h).status_code == 200
    assert client.post("/api/auth/logout-all", headers=h).status_code == 200
    r = client.get("/api/auth/me", headers=h)
    assert r.status_code == 401 and r.headers.get("X-Auth-Code") == "token_revoked"


def test_export_and_account_deletion_prevents_resurrection():
    u1, h1 = signup(name="Alice")
    u2, h2 = signup(name="Bob")

    client.post(
        "/api/sync",
        json={"since": 0, "items": [
            {"kind": "challenge", "key": "c1", "data": {"name": "Alice Challenge", "status": "active"}, "updated_at": 100},
            {"kind": "goal", "key": "g1", "data": {"title": "Alice Goal"}, "updated_at": 100},
            {"kind": "todo", "key": "2026-12-25", "data": {"items": [{"id": "1", "t": "Hi", "s": "done"}]}, "updated_at": 100},
        ]},
        headers=h1,
    )
    client.post(
        "/api/sync",
        json={"since": 0, "items": [{"kind": "challenge", "key": "c2", "data": {"name": "Bob Challenge"}, "updated_at": 100}]},
        headers=h2,
    )
    client.post(
        "/api/push/subscribe",
        json={"endpoint": "https://push.example/" + uuid.uuid4().hex, "keys": {"p256dh": "k", "auth": "a"}, "tz_offset": 0},
        headers=h1,
    )

    exp = client.get("/api/auth/export", headers=h1).json()
    assert exp["account"]["email"] == u1["email"]
    assert len(exp["ch"]) == 1 and exp["ch"][0]["name"] == "Alice Challenge"
    assert len(exp["goals"]) == 1 and "2026-12-25" in exp["todos"]

    # Wrong password / bad confirmation rejected
    assert client.post("/api/auth/delete-account", json={"password": "wrong", "confirm": "DELETE"}, headers=h1).status_code == 400
    assert client.post("/api/auth/delete-account", json={"password": "password123", "confirm": "NO"}, headers=h1).status_code == 422

    # Valid deletion
    d = client.post("/api/auth/delete-account", json={"password": "password123", "confirm": "DELETE"}, headers=h1)
    assert d.status_code == 200

    # Stale offline device cannot sync or resurrect deleted data
    stale = client.post(
        "/api/sync",
        json={"since": 0, "items": [{"kind": "challenge", "key": "c1", "data": {"name": "Zombie"}, "updated_at": 999999}]},
        headers=h1,
    )
    assert stale.status_code == 401
    assert stale.headers.get("X-Auth-Code") == "account_not_found"

    # Server DB has zero records left for Alice, Bob untouched
    with SessionLocal() as db:
        assert db.scalar(select(User).where(User.email == u1["email"])) is None
        bob = db.scalar(select(User).where(User.email == u2["email"]))
        assert bob is not None
        assert len(db.scalars(select(Item)).all()) == 1
        assert len(db.scalars(select(PushSub)).all()) == 0
        # Only Bob's verification token remains; Alice's was deleted.
        remaining_tokens = db.scalars(select(AuthToken)).all()
        assert len(remaining_tokens) == 1 and remaining_tokens[0].user_id == bob.id


def test_sync_delete_wins_tie_and_monotonic_rev():
    _, h = signup()
    r1 = client.post("/api/sync", json={"since": 0, "items": [{"kind": "challenge", "key": "x1", "data": {"n": 1}, "updated_at": 500}]}, headers=h).json()
    r2 = client.post("/api/sync", json={"since": r1["rev"], "items": [{"kind": "challenge", "key": "x1", "data": {}, "updated_at": 500, "deleted": True}]}, headers=h).json()
    assert r2["rev"] > r1["rev"]
    assert r2["items"][0]["deleted"] is True
    # Stale edit with identical timestamp cannot undelete tombstone
    r3 = client.post("/api/sync", json={"since": 0, "items": [{"kind": "challenge", "key": "x1", "data": {"n": 2}, "updated_at": 500, "deleted": False}]}, headers=h).json()
    assert r3["items"][0]["deleted"] is True


def test_push_dedup_expired_cleanup_and_midnight_wrap(monkeypatch):
    assert is_done({"type": "rating"}, {"v": 3}) is True
    assert is_done({"type": "rating"}, {"v": 0}) is False
    assert match_window(["23:58"], dt.datetime(2026, 12, 15, 0, 2), 7) == "23:58"

    _, h = signup()
    task = {"id": "t1", "name": "Stretch", "type": "check", "time": "08:00", "remOn": True, "days": [True] * 7}
    chal = {"name": "Morning", "status": "active", "start": "2026-12-01", "end": "2026-12-31", "tasks": [task], "logs": {}}
    client.post("/api/sync", json={"since": 0, "items": [{"kind": "challenge", "key": "c9", "data": chal, "updated_at": 1}]}, headers=h)
    ep = "https://push.example/" + uuid.uuid4().hex
    client.post("/api/push/subscribe", json={"endpoint": ep, "keys": {"p256dh": "k", "auth": "a"}, "tz_offset": 0, "tz_name": "UTC"}, headers=h)

    with SessionLocal() as db:
        first = due(db, dt.datetime(2026, 12, 14, 8, 1), 7, include_dedup=True)
        assert len(first) == 1
        assert first[0][1]["url"] == "./app/?challenge=c9"
        record_sent(db, first[0][2])
        db.commit()
        # Second tick 4 minutes later (still inside 7-min window) must NOT duplicate!
        second = due(db, dt.datetime(2026, 12, 14, 8, 5), 7, include_dedup=True)
        assert second == []

    # Switching accounts on the same device endpoint clears old dedup rows & reassigns owner
    _, h2 = signup()
    client.post("/api/push/subscribe", json={"endpoint": ep, "keys": {"p256dh": "k2", "auth": "a2"}, "tz_offset": 0}, headers=h2)
    with SessionLocal() as db:
        assert len(db.scalars(select(PushSent)).all()) == 0

    # Expired subscription (410 Gone) is deleted automatically on /push/tick
    chal2 = {"name": "Evening", "status": "active", "start": "2020-01-01", "end": "2035-12-31", "tasks": [
        {"id": "tx", "name": "AlwaysDue", "type": "check", "time": "00:00", "remOn": True, "days": [True] * 7}
    ], "logs": {}}
    client.post("/api/sync", json={"since": 0, "items": [{"kind": "challenge", "key": "ce", "data": chal2, "updated_at": 1}]}, headers=h2)
    now_utc = dt.datetime.now(dt.timezone.utc)
    hhmm = now_utc.strftime("%H:%M")
    chal2["tasks"][0]["time"] = hhmm
    client.post("/api/sync", json={"since": 0, "items": [{"kind": "challenge", "key": "ce", "data": chal2, "updated_at": 2}]}, headers=h2)
    monkeypatch.setattr(push_router, "_send", lambda _sub, _payload: None)
    tk = client.post("/api/push/tick", headers={"X-Cron-Secret": "test-cron-secret"})
    assert tk.status_code == 200
    assert tk.json()["expired_removed"] == 1
    with SessionLocal() as db:
        assert db.scalar(select(PushSub).where(PushSub.endpoint == ep)) is None


def test_admin_metrics_endpoint_protected_and_accurate():
    # Wrong token rejected
    assert client.get("/api/admin/metrics").status_code == 401
    assert client.get("/api/admin/metrics", headers={"X-Admin-Token": "wrong"}).status_code == 401

    _, h = signup()
    chal = {
        "name": "Habit",
        "status": "completed",
        "tasks": [{"id": "t1", "name": "Read", "type": "check"}, {"id": "t2", "name": "Run", "type": "duration", "target": 30}],
        "logs": {"2026-12-25": {"t1": {"s": "done"}, "t2": {"v": 45}}},
    }
    client.post("/api/sync", json={"since": 0, "items": [
        {"kind": "challenge", "key": "c1", "data": chal, "updated_at": 1},
        {"kind": "todo", "key": "2026-12-25", "data": {"items": [{"id": "a", "t": "Call", "s": "done"}, {"id": "b", "t": "Shop", "s": ""}]}, "updated_at": 1},
    ]}, headers=h)

    res = client.get("/api/admin/metrics", headers={"X-Admin-Token": "test-admin-secret-token"})
    assert res.status_code == 200
    m = res.json()
    assert m["total_users"] == 1
    assert m["daily_active_users"] == 1
    assert m["weekly_active_users"] == 1
    assert m["total_challenges"] == 1
    assert m["completed_challenges"] == 1
    assert m["completed_challenge_tasks"] == 2
    assert m["completed_todo_items"] == 1
    assert m["total_completed_tasks"] == 3
    # Ensure no PII leaks
    assert "email" not in m and "users" not in m


def test_migration_preserves_existing_sqlite_db():
    """Verify legacy database migration, data preservation and idempotency."""
    with tempfile.TemporaryDirectory(prefix="ct-mig-") as td:
        legacy_db = os.path.join(td, "legacy.db")

        conn = sqlite3.connect(legacy_db)
        try:
            conn.execute("""
                CREATE TABLE users (
                    id INTEGER PRIMARY KEY,
                    email VARCHAR(254) UNIQUE NOT NULL,
                    name VARCHAR(80) NOT NULL,
                    pw_hash VARCHAR(200) NOT NULL,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
                )
            """)

            conn.execute("""
                CREATE TABLE push_subs (
                    id INTEGER PRIMARY KEY,
                    user_id INTEGER NOT NULL,
                    endpoint TEXT UNIQUE NOT NULL,
                    p256dh VARCHAR(200) NOT NULL,
                    auth VARCHAR(100) NOT NULL,
                    tz_offset INTEGER NOT NULL
                )
            """)

            conn.execute("""
                CREATE TABLE items (
                    id INTEGER PRIMARY KEY,
                    user_id INTEGER NOT NULL,
                    kind VARCHAR(20) NOT NULL,
                    "key" VARCHAR(64) NOT NULL,
                    data TEXT NOT NULL,
                    updated_at BIGINT NOT NULL,
                    rev BIGINT NOT NULL,
                    deleted BOOLEAN NOT NULL,
                    UNIQUE(user_id, kind, "key")
                )
            """)

            conn.execute("""
                INSERT INTO users (email, name, pw_hash)
                VALUES ('old@example.com', 'Old', 'hash')
            """)

            conn.execute("""
                INSERT INTO items
                (user_id, kind, "key", data, updated_at, rev, deleted)
                VALUES (1, 'challenge', 'c1', '{}', 1, 1, 0)
            """)

            conn.commit()
        finally:
            conn.close()

        eng = create_engine(f"sqlite:///{legacy_db}")

        try:
            applied1 = migrations.run_migrations(eng)

            assert "001_auth_verification_and_revocation" in applied1
            assert "002_push_dedup_and_tz" in applied1
            assert "003_sync_indexes" in applied1

            # Migrations must not run twice.
            assert migrations.run_migrations(eng) == []

            conn = sqlite3.connect(legacy_db)
            try:
                assert conn.execute(
                    "SELECT COUNT(*) FROM users"
                ).fetchone()[0] == 1

                assert conn.execute(
                    "SELECT COUNT(*) FROM items"
                ).fetchone()[0] == 1

                assert conn.execute(
                    "SELECT COUNT(*) FROM users WHERE email_verified != 1"
                ).fetchone()[0] == 0

            finally:
                conn.close()

        finally:
            eng.dispose()