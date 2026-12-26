"""Web push: subscribe devices, and a cron-protected /push/tick that sends deduplicated due reminders."""
import hmac
import json
import logging

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .. import config
from ..db import get_db
from ..models import PushSent, PushSub, User
from ..reminders import due, prune_sent, record_sent
from ..schemas import PushIn, UnsubIn
from ..security import current_user, utcnow_naive

logger = logging.getLogger("challenge_tracker.push")
router = APIRouter(prefix="/push", tags=["push"])


@router.get("/key")
def public_key():
    if not config.VAPID_PUBLIC_KEY:
        raise HTTPException(503, "Push reminders are not configured on the server")
    return {"key": config.VAPID_PUBLIC_KEY}


@router.get("/status")
def status(_: User = Depends(current_user)):
    configured = bool(config.VAPID_PUBLIC_KEY and config.VAPID_PRIVATE_KEY and config.CRON_SECRET)
    return {"configured": configured, "window_minutes": config.REMINDER_WINDOW_MIN}


@router.post("/subscribe", status_code=201)
def subscribe(body: PushIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    sub = db.scalar(select(PushSub).where(PushSub.endpoint == body.endpoint))
    if sub is None:
        sub = PushSub(endpoint=body.endpoint)
    elif sub.user_id != user.id:
        # Device switched accounts: clear previous user's dedup records so reminders stay isolated.
        db.execute(delete(PushSent).where(PushSent.sub_id == sub.id))
    sub.user_id = user.id
    sub.p256dh = body.keys.p256dh
    sub.auth = body.keys.auth
    sub.tz_offset = body.tz_offset
    sub.tz_name = (body.tz_name or "").strip()[:64] or None
    sub.updated_at = utcnow_naive()
    db.add(sub)
    db.commit()
    return {"ok": True}


@router.post("/unsubscribe")
def unsubscribe(body: UnsubIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    sub = db.scalar(select(PushSub).where(PushSub.endpoint == body.endpoint, PushSub.user_id == user.id))
    if sub:
        db.execute(delete(PushSent).where(PushSent.sub_id == sub.id))
        db.delete(sub)
        db.commit()
    return {"ok": True}


def _send(sub: PushSub, payload: dict):
    from pywebpush import WebPushException, webpush
    try:
        webpush(
            {"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}},
            json.dumps(payload),
            vapid_private_key=config.VAPID_PRIVATE_KEY,
            vapid_claims={"sub": config.VAPID_SUBJECT},
            ttl=3600,
        )
        return True
    except WebPushException as e:
        code = e.response.status_code if e.response is not None else None
        if code in (404, 410):
            return None  # expired subscription -> remove
        logger.warning("WebPush failed status=%s", code)
        return False
    except Exception as exc:
        logger.warning("WebPush error: %s", type(exc).__name__)
        return False


@router.post("/tick")
def tick(x_cron_secret: str = Header(default=""), db: Session = Depends(get_db)):
    """Called every ~5 minutes by GitHub Actions / cron scheduler."""
    if not config.CRON_SECRET or not config.VAPID_PRIVATE_KEY:
        raise HTTPException(503, "Push reminders are not configured")
    if not hmac.compare_digest(x_cron_secret, config.CRON_SECRET):
        raise HTTPException(401, "Bad cron secret")

    now = utcnow_naive()
    sent = 0
    expired_ids: set[int] = set()
    pending = due(db, now, config.REMINDER_WINDOW_MIN, include_dedup=True)

    for sub, payload, dedup_key in pending:
        if sub.id in expired_ids:
            continue
        res = _send(sub, payload)
        if res is None:
            expired_ids.add(sub.id)
            db.execute(delete(PushSent).where(PushSent.sub_id == sub.id))
            db.delete(sub)
        elif res:
            record_sent(db, dedup_key)
            sent += 1

    pruned = prune_sent(db, now, keep_days=7)
    db.commit()
    return {"checked": len(pending), "sent": sent, "expired_removed": len(expired_ids), "pruned": pruned}
