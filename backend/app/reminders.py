"""Finds which task reminders are due right now for each push subscription (pure logic, easy to test)."""
import datetime as dt
import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Item, PushSub


def is_done(task: dict, log: dict | None) -> bool:
    log = log or {}
    if log.get("s") == "skip":
        return True  # skipped -> don't nag
    kind = task.get("type")
    if kind in ("check", "yesno"):
        return log.get("s") == "done"
    if kind == "notes":
        return bool(log.get("n"))
    v = log.get("v")
    if v in (None, ""):
        return False
    try:
        return float(v) >= (float(task.get("target") or 0) or (100 if kind == "percent" else 1e-9))
    except ValueError:
        return False


def reminder_times(task: dict) -> list[str]:
    return [s.strip() for s in (task.get("rem") or task.get("time") or "").split(",") if ":" in s]


def in_window(times: list[str], local: dt.datetime, window: int) -> bool:
    now = local.hour * 60 + local.minute
    for s in times:
        try:
            h, m = s.split(":")
            if 0 <= now - (int(h) * 60 + int(m)) < window:
                return True
        except ValueError:
            continue
    return False


def due(db: Session, now_utc: dt.datetime, window: int) -> list[tuple[PushSub, dict]]:
    out = []
    for sub in db.scalars(select(PushSub)).all():
        local = now_utc - dt.timedelta(minutes=sub.tz_offset)
        day, wd = local.date().isoformat(), (local.weekday() + 1) % 7  # JS: Sunday = 0
        rows = db.scalars(select(Item).where(Item.user_id == sub.user_id, Item.kind == "challenge", Item.deleted == False)).all()  # noqa: E712
        for row in rows:
            c = json.loads(row.data)
            if c.get("status") != "active" or not (c.get("start", "") <= day <= c.get("end", "9999")):
                continue
            for t in c.get("tasks", []):
                days = t.get("days") or []
                if (t.get("off") and day >= t["off"]) or (t.get("from") or "") > day or (len(days) > wd and days[wd] is False):
                    continue
                if not t.get("remOn") or is_done(t, (c.get("logs", {}).get(day) or {}).get(t.get("id"))):
                    continue
                if in_window(reminder_times(t), local, window):
                    out.append((sub, {"title": t.get("name", "Reminder"), "body": c.get("name", ""), "tag": f"{row.key}-{t.get('id')}"}))
    return out
