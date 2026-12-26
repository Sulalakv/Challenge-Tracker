"""Comprehensive backend tests for Smart Daily & Weekly Planner sync, isolation, export, deletion, recurrence, and reminders."""
import datetime as dt
import os
import shutil
import sqlite3
import tempfile
import uuid

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select

from app import migrations
from app.db import SessionLocal
from app.main import app
from app.models import Item
from app.reminders import due, is_personal_due, is_task_due
from app.security import utcnow_naive

client = TestClient(app)


def signup(name="PlannerUser"):
    email = f"{uuid.uuid4().hex[:8]}@planner.dev"
    r = client.post("/api/auth/register", json={"email": email, "password": "password123", "name": name})
    assert r.status_code == 201
    data = r.json()
    return data, {"Authorization": "Bearer " + data["token"]}


def test_planner_sync_cross_device_and_lww():
    _, h = signup()
    items = [
        {"kind": "planner", "key": "settings", "data": {"dayStart": "06:30", "dayEnd": "22:00", "defaultDur": 30}, "updated_at": 100},
        {"kind": "planner", "key": "ev_breakfast", "data": {"id": "ev_breakfast", "title": "Breakfast", "cat": "Meals", "start": "07:30", "end": "08:00", "dur": 30, "fixed": True, "rule": {"type": "daily"}}, "updated_at": 100},
        {"kind": "planner", "key": "day_2026-12-26", "data": {"date": "2026-12-26", "entries": {"c1:t1": {"cid": "c1", "tid": "t1", "start": "09:30", "end": "10:30", "dur": 60}}}, "updated_at": 100},
    ]
    r1 = client.post("/api/sync", json={"since": 0, "items": items}, headers=h)
    assert r1.status_code == 200
    body1 = r1.json()
    assert len(body1["items"]) == 3

    # Stale update loses to newer server copy (LWW)
    stale = {"kind": "planner", "key": "ev_breakfast", "data": {"id": "ev_breakfast", "title": "Old"}, "updated_at": 50}
    r2 = client.post("/api/sync", json={"since": 0, "items": [stale]}, headers=h).json()
    breakfast = next(i for i in r2["items"] if i["key"] == "ev_breakfast")
    assert breakfast["data"]["title"] == "Breakfast"

    # Newer delete tombstone wins and propagates incrementally to second device
    gone = {"kind": "planner", "key": "ev_breakfast", "data": {}, "updated_at": 200, "deleted": True}
    r3 = client.post("/api/sync", json={"since": body1["rev"], "items": [gone]}, headers=h).json()
    assert r3["rev"] > body1["rev"]
    assert len(r3["items"]) == 1 and r3["items"][0]["key"] == "ev_breakfast" and r3["items"][0]["deleted"] is True


def test_planner_user_isolation_export_and_account_deletion():
    u1, h1 = signup("Alice")
    u2, h2 = signup("Bob")

    client.post("/api/sync", json={"since": 0, "items": [
        {"kind": "planner", "key": "settings", "data": {"dayStart": "07:00", "dayEnd": "21:00"}, "updated_at": 100},
        {"kind": "planner", "key": "ev_walk", "data": {"id": "ev_walk", "title": "Morning walk", "cat": "Morning & Night", "start": "06:30", "end": "07:30", "rule": {"type": "daily"}}, "updated_at": 100},
        {"kind": "planner", "key": "ev_deleted", "data": {}, "updated_at": 150, "deleted": True},
        {"kind": "planner", "key": "day_2026-12-26", "data": {"date": "2026-12-26", "entries": {}}, "updated_at": 100},
    ]}, headers=h1)
    client.post("/api/sync", json={"since": 0, "items": [
        {"kind": "planner", "key": "ev_bob", "data": {"id": "ev_bob", "title": "Bob lunch"}, "updated_at": 100},
    ]}, headers=h2)

    # Bob cannot see Alice's planner items
    bob_items = client.post("/api/sync", json={"since": 0, "items": []}, headers=h2).json()["items"]
    assert [i["key"] for i in bob_items] == ["ev_bob"]

    # Export includes non-deleted planner data only
    exp = client.get("/api/auth/export", headers=h1).json()
    assert exp["planner"]["settings"]["dayStart"] == "07:00"
    assert len(exp["planner"]["events"]) == 1 and exp["planner"]["events"][0]["id"] == "ev_walk"
    assert "2026-12-26" in exp["planner"]["days"]

    # Deleting Alice removes all her planner items; Bob's remain intact
    d = client.post("/api/auth/delete-account", json={"password": "password123", "confirm": "DELETE"}, headers=h1)
    assert d.status_code == 200
    with SessionLocal() as db:
        rows = db.scalars(select(Item).where(Item.kind == "planner")).all()
        assert len(rows) == 1 and rows[0].key == "ev_bob"


def test_recurrence_rules_backend():
    chal = {"start": "2026-12-01", "end": "2026-12-31"}
    # Alternate day starting Dec 1 -> due Dec 1, 3, 5; not Dec 2, 4
    alt = {"id": "t1", "from": "2026-12-01", "recur": {"type": "alternate", "anchor": "2026-12-01"}}
    assert is_task_due(chal, alt, "2026-12-01") is True
    assert is_task_due(chal, alt, "2026-12-02") is False
    assert is_task_due(chal, alt, "2026-12-03") is True
    assert is_task_due(chal, alt, "2027-01-01") is False  # past challenge end

    # Interval every 3 days
    iv = {"id": "t2", "recur": {"type": "interval", "every": 3, "anchor": "2026-12-01"}}
    assert is_task_due(chal, iv, "2026-12-04") is True
    assert is_task_due(chal, iv, "2026-12-05") is False

    # Removed task (off date)
    off_task = {"id": "t3", "days": [True] * 7, "off": "2026-12-10"}
    assert is_task_due(chal, off_task, "2026-12-09") is True
    assert is_task_due(chal, off_task, "2026-12-10") is False

    # Personal activity once vs alternate vs hidden override
    ev_once = {"rule": {"type": "once", "date": "2026-12-26"}}
    assert is_personal_due(ev_once, "2026-12-26") is True
    assert is_personal_due(ev_once, "2026-12-27") is False
    ev_alt = {"rule": {"type": "alternate", "date": "2026-12-20"}, "overrides": {"2026-12-22": {"hidden": True}}}
    assert is_personal_due(ev_alt, "2026-12-20") is True
    assert is_personal_due(ev_alt, "2026-12-21") is False
    assert is_personal_due(ev_alt, "2026-12-22") is False  # hidden override


def test_planner_reminders_deduplicate_challenge_reminders():
    _, h = signup()
    # Active challenge task with reminder at 08:00
    chal = {
        "name": "Study",
        "status": "active",
        "start": "2026-12-01",
        "end": "2026-12-31",
        "tasks": [{"id": "t1", "name": "Python", "type": "check", "time": "08:00", "remOn": True, "rem": "08:00", "days": [True] * 7}],
        "logs": {},
    }
    # Planner entry for the SAME task at the SAME reminder time (must NOT duplicate!)
    day_plan = {
        "date": "2026-12-14",
        "entries": {
            "c1:t1": {"cid": "c1", "tid": "t1", "start": "08:00", "end": "09:00", "remOn": True, "rem": "08:00"},
        },
    }
    # Personal routine reminder at 08:00 (independent -> MUST fire!)
    ev_personal = {
        "id": "ev_tea",
        "title": "Morning Tea",
        "cat": "Meals",
        "start": "08:00",
        "end": "08:15",
        "remOn": True,
        "rem": "08:00",
        "rule": {"type": "daily"},
        "doneDates": {},
        "overrides": {},
    }
    client.post("/api/sync", json={"since": 0, "items": [
        {"kind": "challenge", "key": "c1", "data": chal, "updated_at": 1},
        {"kind": "planner", "key": "day_2026-12-14", "data": day_plan, "updated_at": 1},
        {"kind": "planner", "key": "ev_tea", "data": ev_personal, "updated_at": 1},
    ]}, headers=h)
    client.post("/api/push/subscribe", json={
        "endpoint": "https://push.example/" + uuid.uuid4().hex,
        "keys": {"p256dh": "k", "auth": "a"},
        "tz_offset": 0,
        "tz_name": "UTC",
    }, headers=h)

    with SessionLocal() as db:
        hits = due(db, dt.datetime(2026, 12, 14, 8, 2), 7)
    titles = [p["title"] for _, p in hits]
    assert titles.count("Python") == 1, f"Challenge reminder duplicated: {titles}"
    assert titles.count("Morning Tea") == 1


def test_existing_database_compatibility_with_planner_records():
    """Copy existing app.db (if present) and verify planner items coexist with existing rows without destructive changes."""
    src = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "app.db"))
    with tempfile.TemporaryDirectory(prefix="ct-pl-compat-") as td:
        tmp_db = os.path.join(td, "copy.db")
        if os.path.exists(src):
            shutil.copy2(src, tmp_db)
        eng = create_engine(f"sqlite:///{tmp_db}")
        try:
            migrations.run_migrations(eng)
            conn = sqlite3.connect(tmp_db)
            before_items = conn.execute("SELECT COUNT(*) FROM items").fetchone()[0]
            conn.close()
            assert migrations.run_migrations(eng) == []
            # Verify planner kind inserts cleanly alongside existing records
            conn = sqlite3.connect(tmp_db)
            conn.execute(
                'INSERT INTO items (user_id, kind, "key", data, updated_at, rev, deleted) VALUES (1, ?, ?, ?, 1, 1, 0)',
                ("planner", "settings", '{"dayStart":"06:00","dayEnd":"22:30"}'),
            )
            conn.commit()
            after_items = conn.execute("SELECT COUNT(*) FROM items").fetchone()[0]
            conn.close()
            assert after_items == before_items + 1
        finally:
            eng.dispose()
