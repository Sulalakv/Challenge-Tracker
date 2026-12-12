import os
import uuid

os.environ["DATABASE_URL"] = "sqlite:///./test.db"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

client = TestClient(app)


def signup():
    r = client.post("/api/auth/register", json={"email": f"{uuid.uuid4().hex[:8]}@t.dev", "password": "password123", "name": "T"})
    assert r.status_code == 201
    return r.json(), {"Authorization": "Bearer " + r.json()["token"]}


def item(key="c1", t=100, **kw):
    return {"kind": "challenge", "key": key, "data": {"name": "Study", **kw}, "updated_at": t}


def test_health():
    assert client.get("/api/health").json() == {"status": "ok"}


def test_register_login_and_errors():
    u, _ = signup()
    assert client.post("/api/auth/login", json={"email": u["email"], "password": "password123"}).status_code == 200
    assert client.post("/api/auth/login", json={"email": u["email"], "password": "nope"}).status_code == 401
    assert client.post("/api/auth/register", json={"email": u["email"], "password": "password123"}).status_code == 409
    assert client.post("/api/auth/register", json={"email": "bad", "password": "password123"}).status_code == 422


def test_sync_requires_auth():
    assert client.post("/api/sync", json={"since": 0, "items": []}).status_code == 401


def test_push_then_pull_on_other_device():
    _, h = signup()
    r = client.post("/api/sync", json={"since": 0, "items": [item()]}, headers=h).json()
    assert r["items"][0]["key"] == "c1"
    again = client.post("/api/sync", json={"since": r["rev"], "items": []}, headers=h).json()
    assert again["items"] == []


def test_last_write_wins():
    _, h = signup()
    client.post("/api/sync", json={"since": 0, "items": [item(t=200, v="new")]}, headers=h)
    r = client.post("/api/sync", json={"since": 0, "items": [item(t=100, v="old")]}, headers=h).json()
    assert r["items"][0]["data"]["v"] == "new"


def test_delete_tombstone_and_isolation():
    _, h1 = signup()
    _, h2 = signup()
    client.post("/api/sync", json={"since": 0, "items": [item()]}, headers=h1)
    gone = {**item(t=300), "deleted": True}
    r = client.post("/api/sync", json={"since": 0, "items": [gone]}, headers=h1).json()
    assert r["items"][0]["deleted"] is True
    assert client.post("/api/sync", json={"since": 0, "items": []}, headers=h2).json()["items"] == []
