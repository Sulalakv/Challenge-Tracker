import base64
import datetime as dt
import hashlib
import hmac
import os
import secrets
import uuid

import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPBearer
from sqlalchemy.orm import Session

from . import config
from .db import get_db
from .models import User

bearer = HTTPBearer(auto_error=False)
_SCRYPT = dict(n=2**14, r=8, p=1)
_ACTIVE_TOUCH_SECONDS = 300


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    return base64.b64encode(salt + hashlib.scrypt(password.encode("utf-8"), salt=salt, **_SCRYPT)).decode("ascii")


def verify_password(password: str, stored: str) -> bool:
    try:
        raw = base64.b64decode(stored)
        if len(raw) < 32:
            return False
        derived = hashlib.scrypt(password.encode("utf-8"), salt=raw[:16], **_SCRYPT)
        return hmac.compare_digest(raw[16:], derived)
    except Exception:
        return False


# Used to equalize timing when login is attempted for an unknown email.
_DUMMY_HASH = hash_password("not-a-real-user-password-timing-pad")


def dummy_verify() -> None:
    verify_password("timing-pad-check", _DUMMY_HASH)


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def make_opaque_token() -> tuple[str, str]:
    """Generate a URL-safe random token and return (raw_token, sha256_hash)."""
    raw = secrets.token_urlsafe(32)
    return raw, hash_token(raw)


def make_token(user_id: int, token_version: int = 1) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    exp = now + dt.timedelta(days=config.TOKEN_DAYS)
    payload = {
        "sub": str(user_id),
        "tv": int(token_version),
        "iat": int(now.timestamp()),
        "exp": exp,
        "jti": uuid.uuid4().hex,
    }
    return jwt.encode(payload, config.SECRET_KEY, algorithm="HS256")


def utcnow_naive() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)


def touch_user_activity(user: User, db: Session, now: dt.datetime | None = None) -> None:
    """Update user.last_active_at sparingly for privacy-friendly DAU/WAU metrics."""
    now = now or utcnow_naive()
    if user.last_active_at is None or (now - user.last_active_at).total_seconds() >= _ACTIVE_TOUCH_SECONDS:
        user.last_active_at = now
        db.add(user)
        db.commit()


def current_user(cred=Depends(bearer), db: Session = Depends(get_db)) -> User:
    if cred is None or not cred.credentials:
        raise HTTPException(401, "Missing authentication token", headers={"X-Auth-Code": "missing_token"})
    try:
        payload = jwt.decode(
            cred.credentials,
            config.SECRET_KEY,
            algorithms=["HS256"],
            options={"require": ["sub", "exp"]},
        )
        uid = int(payload["sub"])
        tv = int(payload.get("tv", 1))
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "Session expired. Please sign in again.", headers={"X-Auth-Code": "token_expired"})
    except (jwt.PyJWTError, ValueError, TypeError):
        raise HTTPException(401, "Invalid authentication token", headers={"X-Auth-Code": "token_invalid"})

    user = db.get(User, uid)
    if not user:
        raise HTTPException(
            401,
            "Account not found or has been deleted.",
            headers={"X-Auth-Code": "account_not_found"},
        )
    if tv != int(user.token_version or 1):
        raise HTTPException(
            401,
            "Session is no longer valid. Please sign in again.",
            headers={"X-Auth-Code": "token_revoked"},
        )
    touch_user_activity(user, db)
    return user
