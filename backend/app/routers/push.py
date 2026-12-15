"""Web push: subscribe devices, and a cron-protected /push/tick that sends reminders that are due."""
import datetime as dt
import hmac
import json

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import config
from ..db import get_db
from ..models import PushSub, User
from ..reminders import due
from ..schemas import PushIn, UnsubIn
from ..security import current_user

router = APIRouter(prefix="/push", tags=["push"])


@router.get("/key")
def public_key():
    if not config.VAPID_PUBLIC_KEY:
        raise HTTPException(503, "Push reminders are not configured on the server")
    return {"key": config.VAPID_PUBLIC_KEY}


@router.post("/subscribe", status_code=201)
def subscribe(body: PushIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    sub = db.scalar(select(PushSub).where(PushSub.endpoint == body.endpoint)) or PushSub(endpoint=body.endpoint)
    sub.user_id, sub.p256dh, sub.auth, sub.tz_offset = user.id, body.keys.p256dh, body.keys.auth, body.tz_offset
    db.add(sub)
    db.commit()
    return {"ok": True}


@router.post("/unsubscribe")
def unsubscribe(body: UnsubIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    sub = db.scalar(select(PushSub).where(PushSub.endpoint == body.endpoint, PushSub.user_id == user.id))
    if sub:
        db.delete(sub)
        db.commit()
    return {"ok": True}


def _send(sub: PushSub, payload: dict):
    from pywebpush import WebPushException, webpush
    try:
        webpush({"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}}, json.dumps(payload),
                vapid_private_key=config.VAPID_PRIVATE_KEY, vapid_claims={"sub": config.VAPID_SUBJECT})
        return True
    except WebPushException as e:
        return None if e.response is not None and e.response.status_code in (404, 410) else False  # None = expired


@router.post("/tick")
def tick(x_cron_secret: str = Header(default=""), db: Session = Depends(get_db)):
    """Called every ~5 minutes by GitHub Actions / cron-job.org."""
    if not config.CRON_SECRET or not config.VAPID_PRIVATE_KEY:
        raise HTTPException(503, "Push reminders are not configured")
    if not hmac.compare_digest(x_cron_secret, config.CRON_SECRET):
        raise HTTPException(401, "Bad cron secret")
    now = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)
    sent = 0
    for sub, payload in due(db, now, config.REMINDER_WINDOW_MIN):
        res = _send(sub, payload)
        if res is None:
            db.delete(sub)
        sent += bool(res)
    db.commit()
    return {"sent": sent}
