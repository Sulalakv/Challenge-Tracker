from typing import Any, Literal

from pydantic import BaseModel, Field


class RegisterIn(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=254)
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(default="", max_length=80)


class LoginIn(BaseModel):
    email: str
    password: str


class TokenOut(BaseModel):
    token: str
    name: str
    email: str


class ItemIO(BaseModel):
    kind: Literal["challenge", "todo", "meta", "goal"]
    key: str = Field(max_length=64)
    data: dict[str, Any] = {}
    updated_at: int
    deleted: bool = False


class PushKeys(BaseModel):
    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=100)


class PushIn(BaseModel):
    endpoint: str = Field(max_length=1000)
    keys: PushKeys
    tz_offset: int = Field(default=0, ge=-840, le=840)


class UnsubIn(BaseModel):
    endpoint: str = Field(max_length=1000)


class SyncIn(BaseModel):
    since: int = 0
    items: list[ItemIO] = Field(default_factory=list, max_length=500)


class SyncOut(BaseModel):
    rev: int
    items: list[ItemIO]
