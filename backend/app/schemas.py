from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


def _norm_email(v: str) -> str:
    return v.strip().lower()


class RegisterIn(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=254)
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(default="", max_length=80)

    _normalize_email = field_validator("email", mode="before")(_norm_email)


class LoginIn(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=128)

    _normalize_email = field_validator("email", mode="before")(_norm_email)


class TokenOut(BaseModel):
    token: str
    name: str
    email: str
    email_verified: bool = False
    verification_email_sent: bool | None = None
    verification_notice: str | None = None


class UserMeOut(BaseModel):
    name: str
    email: str
    email_verified: bool
    email_service_configured: bool
    created_at: str | None = None


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)


class ForgotPasswordIn(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=254)

    _normalize_email = field_validator("email", mode="before")(_norm_email)


class ResetPasswordIn(BaseModel):
    token: str = Field(min_length=16, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)


class VerifyEmailIn(BaseModel):
    token: str = Field(min_length=16, max_length=256)


class ResendVerificationIn(BaseModel):
    email: str | None = Field(default=None, max_length=254)

    @field_validator("email", mode="before")
    @classmethod
    def _clean(cls, v: str | None) -> str | None:
        return v.strip().lower() if isinstance(v, str) and v.strip() else None


class DeleteAccountIn(BaseModel):
    password: str = Field(min_length=1, max_length=128)
    confirm: Literal["DELETE"]


class MessageOut(BaseModel):
    ok: bool = True
    message: str
    email_sent: bool | None = None
    token: str | None = None
    name: str | None = None
    email: str | None = None
    email_verified: bool | None = None


class ItemIO(BaseModel):
    kind: Literal["challenge", "todo", "meta", "goal", "planner"]
    key: str = Field(min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_.:-]+$")
    data: dict[str, Any] = {}
    updated_at: int = Field(ge=0)
    deleted: bool = False


class PushKeys(BaseModel):
    p256dh: str = Field(min_length=1, max_length=200)
    auth: str = Field(min_length=1, max_length=100)


class PushIn(BaseModel):
    endpoint: str = Field(min_length=1, max_length=1000, pattern=r"^https://")
    keys: PushKeys
    tz_offset: int = Field(default=0, ge=-840, le=840)
    tz_name: str | None = Field(default=None, max_length=64)


class UnsubIn(BaseModel):
    endpoint: str = Field(min_length=1, max_length=1000)


class SyncIn(BaseModel):
    since: int = Field(default=0, ge=0)
    items: list[ItemIO] = Field(default_factory=list, max_length=500)


class SyncOut(BaseModel):
    rev: int
    items: list[ItemIO]
