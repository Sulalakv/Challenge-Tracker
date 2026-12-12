"""Offline-first sync. The client pushes records it changed and pulls everything newer than its last `rev`.
Conflict rule: last-write-wins per record using the client's edit timestamp."""
import json
import time

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Item, User
from ..schemas import ItemIO, SyncIn, SyncOut
from ..security import current_user

router = APIRouter(tags=["sync"])
MAX_DOC = 500_000  # bytes per record


@router.post("/sync", response_model=SyncOut)
def sync(body: SyncIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    now = int(time.time() * 1000)
    for it in body.items:
        doc = json.dumps(it.data)
        if len(doc) > MAX_DOC:
            raise HTTPException(413, f"{it.kind} {it.key} is too large")
        row = db.scalar(select(Item).where(Item.user_id == user.id, Item.kind == it.kind, Item.key == it.key))
        if row and row.updated_at > it.updated_at:
            continue  # server copy is newer -> keep it
        if not row:
            row = Item(user_id=user.id, kind=it.kind, key=it.key)
            db.add(row)
        row.data, row.updated_at, row.deleted, row.rev = doc, it.updated_at, it.deleted, now
    db.commit()
    rows = db.scalars(select(Item).where(Item.user_id == user.id, Item.rev > body.since)).all()
    out = [ItemIO(kind=r.kind, key=r.key, data=json.loads(r.data), updated_at=r.updated_at, deleted=r.deleted) for r in rows]
    return SyncOut(rev=max([r.rev for r in rows], default=body.since), items=out)
