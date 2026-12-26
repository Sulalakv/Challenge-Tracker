"""Protected aggregate adoption metrics (zero personal user data exposed)."""
import datetime as dt
import hmac
import json

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import config
from ..db import get_db
from ..models import Item, PushSub, User
from ..reminders import is_done
from ..security import utcnow_naive

router = APIRouter(prefix="/admin", tags=["admin"])


def _require_admin(x_admin_token: str = Header(default="")) -> None:
    if not config.ADMIN_TOKEN:
        raise HTTPException(503, "Admin metrics endpoint is not configured.")
    if not hmac.compare_digest(x_admin_token, config.ADMIN_TOKEN):
        raise HTTPException(401, "Invalid admin token.")


@router.get("/metrics")
def metrics(
    _: None = Depends(_require_admin),
    db: Session = Depends(get_db),
):
    now = utcnow_naive()
    day_ago = now - dt.timedelta(days=1)
    week_ago = now - dt.timedelta(days=7)

    total_users = db.scalar(select(func.count(User.id))) or 0
    verified_users = db.scalar(select(func.count(User.id)).where(User.email_verified == True)) or 0  # noqa: E712
    dau = db.scalar(select(func.count(User.id)).where(User.last_active_at >= day_ago)) or 0
    wau = db.scalar(select(func.count(User.id)).where(User.last_active_at >= week_ago)) or 0
    active_push_subs = db.scalar(select(func.count(PushSub.id))) or 0

    total_challenges = 0
    completed_challenges = 0
    completed_tasks = 0
    completed_todos = 0

    items = db.scalars(
        select(Item).where(Item.deleted == False, Item.kind.in_(["challenge", "todo"]))  # noqa: E712
    ).all()
    for row in items:
        try:
            doc = json.loads(row.data)
        except Exception:
            continue
        if row.kind == "challenge":
            total_challenges += 1
            if doc.get("status") == "completed":
                completed_challenges += 1
            tasks_by_id = {t.get("id"): t for t in (doc.get("tasks") or []) if isinstance(t, dict) and t.get("id")}
            logs = doc.get("logs") or {}
            if isinstance(logs, dict):
                for day_logs in logs.values():
                    if not isinstance(day_logs, dict):
                        continue
                    for tid, entry in day_logs.items():
                        task = tasks_by_id.get(tid)
                        if task and isinstance(entry, dict) and entry.get("s") != "skip" and is_done(task, entry):
                            completed_tasks += 1
        elif row.kind == "todo":
            for t_item in (doc.get("items") or []):
                if isinstance(t_item, dict) and t_item.get("s") == "done":
                    completed_todos += 1

    return {
        "generated_at": now.isoformat() + "Z",
        "total_users": total_users,
        "verified_users": verified_users,
        "daily_active_users": dau,
        "weekly_active_users": wau,
        "total_challenges": total_challenges,
        "completed_challenges": completed_challenges,
        "total_completed_tasks": completed_tasks + completed_todos,
        "completed_challenge_tasks": completed_tasks,
        "completed_todo_items": completed_todos,
        "active_push_subscriptions": active_push_subs,
    }
