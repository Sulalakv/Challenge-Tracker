"""Flexible schema: every synced record (challenge, daily to-do, profile) is one JSON document in `items`.
This lets users define any challenge shape without schema migrations."""
from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(80))
    pw_hash: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[DateTime] = mapped_column(DateTime, server_default=func.now())


class PushSub(Base):
    __tablename__ = "push_subs"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    endpoint: Mapped[str] = mapped_column(Text, unique=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    tz_offset: Mapped[int] = mapped_column(default=0)  # JS getTimezoneOffset(): minutes behind UTC


class Item(Base):
    __tablename__ = "items"
    __table_args__ = (UniqueConstraint("user_id", "kind", "key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    key: Mapped[str] = mapped_column(String(64))
    data: Mapped[str] = mapped_column(Text, default="{}")
    updated_at: Mapped[int] = mapped_column(BigInteger)  # client edit time (ms) -> last-write-wins
    rev: Mapped[int] = mapped_column(BigInteger, index=True)  # server write time (ms) -> incremental pull
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)
