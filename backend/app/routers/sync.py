"""Offline-first sync. The client pushes records it changed and pulls everything newer than its last `rev`.
Conflict rule: last-write-wins per record using the client's edit timestamp (deletes win exact ties)."""
import json
import time

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import config
from ..db import get_db
from ..limiter import hit
from ..models import Item, User
from ..schemas import ItemIO, SyncIn, SyncOut
from ..security import current_user

router = APIRouter(tags=["sync"])
MAX_DOC = 500_000  # UTF-8 bytes per record


@router.post("/sync", response_model=SyncOut)
def sync(body: SyncIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    hit(f"sync:{user.id}", config.RATE_SYNC, 60)

    max_rev = db.scalar(select(func.max(Item.rev)).where(Item.user_id == user.id)) or 0
    now = max(int(time.time() * 1000), int(max_rev) + 1)

    wrote = False
    for it in body.items:
        doc = "{}" if it.deleted else json.dumps(it.data, ensure_ascii=False)
        if len(doc.encode("utf-8")) > MAX_DOC:
            raise HTTPException(413, f"{it.kind} {it.key} is too large")
        row = db.scalar(
            select(Item).where(Item.user_id == user.id, Item.kind == it.kind, Item.key == it.key)
        )
        if row:
            # Server wins if newer, or on exact timestamp tie when server holds a tombstone delete.
            if row.updated_at > it.updated_at:
                continue
            if row.updated_at == it.updated_at and row.deleted and not it.deleted:
                continue
            if row.updated_at == it.updated_at and row.deleted == it.deleted and row.data == doc:
                continue
        else:
            row = Item(user_id=user.id, kind=it.kind, key=it.key)
            db.add(row)
        row.data = doc
        row.updated_at = it.updated_at
        row.deleted = it.deleted
        row.rev = now
        wrote = True

    if wrote:
        db.commit()

    rows = db.scalars(
        select(Item)
        .where(Item.user_id == user.id, Item.rev > body.since)
        .order_by(Item.rev.asc())
    ).all()
    out: list[ItemIO] = []
    for r in rows:
        try:
            parsed = json.loads(r.data) if r.data else {}
            if not isinstance(parsed, dict):
                parsed = {}
        except Exception:
            parsed = {}
        out.append(
            ItemIO(
                kind=r.kind,
                key=r.key,
                data=parsed,
                updated_at=r.updated_at,
                deleted=bool(r.deleted),
            )
        )
    new_rev = max([r.rev for r in rows], default=body.since)
    return SyncOut(rev=new_rev, items=out)
