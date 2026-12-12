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
    kind: Literal["challenge", "todo", "meta"]
    key: str = Field(max_length=64)
    data: dict[str, Any] = {}
    updated_at: int
    deleted: bool = False


class SyncIn(BaseModel):
    since: int = 0
    items: list[ItemIO] = Field(default_factory=list, max_length=500)


class SyncOut(BaseModel):
    rev: int
    items: list[ItemIO]
