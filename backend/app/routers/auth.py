import datetime as dt
import json

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .. import config, email_service
from ..db import get_db
from ..limiter import client_ip, hit
from ..models import AuthToken, Item, PushSent, PushSub, User
from ..schemas import (
    ChangePasswordIn,
    DeleteAccountIn,
    ForgotPasswordIn,
    LoginIn,
    MessageOut,
    RegisterIn,
    ResendVerificationIn,
    ResetPasswordIn,
    TokenOut,
    UserMeOut,
    VerifyEmailIn,
)
from ..security import (
    current_user,
    dummy_verify,
    hash_password,
    hash_token,
    make_opaque_token,
    make_token,
    touch_user_activity,
    utcnow_naive,
    verify_password,
)

router = APIRouter(prefix="/auth", tags=["auth"])

_FORGOT_GENERIC_MSG = (
    "If an account exists for that email address, we have sent a password reset link. "
    "Please check your inbox and spam folder."
)
_RESEND_GENERIC_MSG = (
    "If that email address is registered and unverified, we have sent a new verification link."
)


def _issue_auth_token(db: Session, user_id: int, purpose: str, lifetime: dt.timedelta) -> str:
    """Invalidate any prior unused tokens for this user+purpose and create a fresh hashed single-use token."""
    now = utcnow_naive()
    db.execute(
        delete(AuthToken).where(
            AuthToken.user_id == user_id,
            AuthToken.purpose == purpose,
            AuthToken.used_at.is_(None),
        )
    )
    raw, digest = make_opaque_token()
    db.add(
        AuthToken(
            user_id=user_id,
            purpose=purpose,
            token_hash=digest,
            expires_at=now + lifetime,
        )
    )
    db.commit()
    return raw


def _consume_token(db: Session, raw_token: str, purpose: str) -> tuple[AuthToken, User]:
    digest = hash_token(raw_token.strip())
    rec = db.scalar(select(AuthToken).where(AuthToken.token_hash == digest, AuthToken.purpose == purpose))
    now = utcnow_naive()
    if not rec or rec.used_at is not None or rec.expires_at < now:
        raise HTTPException(400, "This link is invalid or has expired. Please request a new one.")
    user = db.get(User, rec.user_id)
    if not user:
        raise HTTPException(400, "This link is invalid or has expired. Please request a new one.")
    return rec, user


@router.post("/register", response_model=TokenOut, status_code=201)
def register(body: RegisterIn, request: Request, db: Session = Depends(get_db)):
    hit(f"reg:{client_ip(request)}", config.RATE_REGISTER, 3600)
    email = body.email
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "Email already registered")
    user = User(
        email=email,
        name=body.name.strip() or email.split("@")[0],
        pw_hash=hash_password(body.password),
        email_verified=False,
        token_version=1,
        last_active_at=utcnow_naive(),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    raw_verify = _issue_auth_token(db, user.id, "verify_email", dt.timedelta(hours=config.VERIFY_TOKEN_HOURS))
    sent, reason = email_service.send_verification_email(user.email, user.name, raw_verify)
    notice = None
    if not sent:
        notice = (
            "Your account was created, but verification email delivery is not configured yet."
            if reason in ("not_configured", "dev_logged")
            else "Your account was created, but the verification email could not be sent right now. You can resend it from your Profile page."
        )

    return TokenOut(
        token=make_token(user.id, user.token_version),
        name=user.name,
        email=user.email,
        email_verified=user.email_verified,
        verification_email_sent=sent,
        verification_notice=notice,
    )


@router.post("/login", response_model=TokenOut)
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    ip = client_ip(request)
    hit(f"login:{ip}:{body.email}", config.RATE_LOGIN, 300)
    user = db.scalar(select(User).where(User.email == body.email))
    if not user:
        dummy_verify()
        raise HTTPException(401, "Wrong email or password")
    if not verify_password(body.password, user.pw_hash):
        raise HTTPException(401, "Wrong email or password")
    if config.REQUIRE_EMAIL_VERIFICATION and not user.email_verified:
        raise HTTPException(403, "Please verify your email address before signing in.")
    touch_user_activity(user, db)
    return TokenOut(
        token=make_token(user.id, user.token_version),
        name=user.name,
        email=user.email,
        email_verified=bool(user.email_verified),
    )


@router.get("/me", response_model=UserMeOut)
def me(user: User = Depends(current_user)):
    return UserMeOut(
        name=user.name,
        email=user.email,
        email_verified=bool(user.email_verified),
        email_service_configured=email_service.is_configured(),
        created_at=user.created_at.isoformat() if user.created_at else None,
    )


@router.post("/change-password", response_model=MessageOut)
def change_password(
    body: ChangePasswordIn,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    hit(f"chpw:{user.id}", config.RATE_CHANGE_PW, 900)
    if not verify_password(body.current_password, user.pw_hash):
        raise HTTPException(400, "Current password is incorrect.")
    if body.new_password != body.confirm_password:
        raise HTTPException(400, "New password and confirmation do not match.")
    if body.new_password == body.current_password:
        raise HTTPException(400, "New password must be different from your current password.")

    user.pw_hash = hash_password(body.new_password)
    user.token_version = int(user.token_version or 1) + 1  # Revoke all stale sessions on other devices
    # Invalidate any outstanding reset tokens as well.
    db.execute(
        delete(AuthToken).where(
            AuthToken.user_id == user.id,
            AuthToken.purpose == "reset_password",
            AuthToken.used_at.is_(None),
        )
    )
    db.add(user)
    db.commit()

    return MessageOut(
        ok=True,
        message="Password updated. Other signed-in devices will need to sign in again.",
        token=make_token(user.id, user.token_version),
        name=user.name,
        email=user.email,
        email_verified=bool(user.email_verified),
    )


@router.post("/forgot-password", response_model=MessageOut)
def forgot_password(body: ForgotPasswordIn, request: Request, db: Session = Depends(get_db)):
    ip = client_ip(request)
    hit(f"forgot_ip:{ip}", config.RATE_FORGOT_IP, 3600)
    hit(f"forgot:{ip}:{body.email}", config.RATE_FORGOT, 3600)

    user = db.scalar(select(User).where(User.email == body.email))
    if not user:
        # Constant-like response prevents account enumeration.
        return MessageOut(ok=True, message=_FORGOT_GENERIC_MSG, email_sent=None)

    raw_reset = _issue_auth_token(db, user.id, "reset_password", dt.timedelta(minutes=config.RESET_TOKEN_MINUTES))
    sent, reason = email_service.send_password_reset_email(user.email, user.name, raw_reset)
    if not sent and reason == "not_configured":
        return MessageOut(
            ok=False,
            message="Password reset email service is not configured on this server yet.",
            email_sent=False,
        )
    return MessageOut(ok=True, message=_FORGOT_GENERIC_MSG, email_sent=sent)


@router.post("/reset-password", response_model=MessageOut)
def reset_password(body: ResetPasswordIn, request: Request, db: Session = Depends(get_db)):
    hit(f"reset:{client_ip(request)}", config.RATE_RESET, 3600)
    if body.new_password != body.confirm_password:
        raise HTTPException(400, "New password and confirmation do not match.")

    rec, user = _consume_token(db, body.token, "reset_password")
    now = utcnow_naive()
    rec.used_at = now
    user.pw_hash = hash_password(body.new_password)
    user.token_version = int(user.token_version or 1) + 1  # Revoke every existing session
    # Invalidate any other pending reset tokens for this user.
    db.execute(
        delete(AuthToken).where(
            AuthToken.user_id == user.id,
            AuthToken.purpose == "reset_password",
            AuthToken.id != rec.id,
            AuthToken.used_at.is_(None),
        )
    )
    db.add(rec)
    db.add(user)
    db.commit()
    return MessageOut(ok=True, message="Password has been reset. You can now log in with your new password.")


@router.post("/verify-email", response_model=MessageOut)
def verify_email(body: VerifyEmailIn, request: Request, db: Session = Depends(get_db)):
    hit(f"verify:{client_ip(request)}", config.RATE_VERIFY, 3600)
    rec, user = _consume_token(db, body.token, "verify_email")
    now = utcnow_naive()
    rec.used_at = now
    user.email_verified = True
    user.verified_at = now
    db.execute(
        delete(AuthToken).where(
            AuthToken.user_id == user.id,
            AuthToken.purpose == "verify_email",
            AuthToken.id != rec.id,
            AuthToken.used_at.is_(None),
        )
    )
    db.add(rec)
    db.add(user)
    db.commit()
    return MessageOut(ok=True, message="Your email address has been verified.", email_verified=True)


@router.post("/resend-verification", response_model=MessageOut)
def resend_verification(
    body: ResendVerificationIn,
    request: Request,
    db: Session = Depends(get_db),
):
    ip = client_ip(request)
    target_email = body.email
    if not target_email:
        raise HTTPException(400, "Email address is required.")
    hit(f"resend:{ip}:{target_email}", config.RATE_RESEND, 3600)

    if not email_service.is_configured() and not (config.EMAIL_DEV_LOG and not config.IS_PROD):
        return MessageOut(
            ok=False,
            message="Email delivery is not configured on this server yet.",
            email_sent=False,
        )

    user = db.scalar(select(User).where(User.email == target_email))
    if not user or user.email_verified:
        return MessageOut(ok=True, message=_RESEND_GENERIC_MSG, email_sent=None)

    raw_verify = _issue_auth_token(db, user.id, "verify_email", dt.timedelta(hours=config.VERIFY_TOKEN_HOURS))
    sent, _ = email_service.send_verification_email(user.email, user.name, raw_verify)
    if not sent:
        return MessageOut(
            ok=False,
            message="Could not send verification email right now. Please try again later.",
            email_sent=False,
        )
    return MessageOut(ok=True, message=_RESEND_GENERIC_MSG, email_sent=True)


@router.post("/logout-all", response_model=MessageOut)
def logout_all(user: User = Depends(current_user), db: Session = Depends(get_db)):
    user.token_version = int(user.token_version or 1) + 1
    db.add(user)
    db.commit()
    return MessageOut(ok=True, message="Signed out from all devices.")


@router.get("/export")
def export_account_data(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Export all user-owned non-deleted data as portable JSON."""
    rows = db.scalars(
        select(Item).where(Item.user_id == user.id, Item.deleted == False)  # noqa: E712
    ).all()
    export: dict = {
        "exported_at": utcnow_naive().isoformat() + "Z",
        "account": {"email": user.email, "name": user.name, "email_verified": bool(user.email_verified)},
        "name": user.name,
        "cats": [],
        "ch": [],
        "goals": [],
        "todos": {},
        "planner": {"settings": None, "events": [], "days": {}},
    }
    for r in rows:
        try:
            doc = json.loads(r.data)
        except Exception:
            doc = {}
        if r.kind == "challenge":
            export["ch"].append(doc)
        elif r.kind == "goal":
            export["goals"].append(doc)
        elif r.kind == "todo":
            export["todos"][r.key] = doc
        elif r.kind == "planner":
            if r.key == "settings":
                export["planner"]["settings"] = doc
            elif r.key.startswith("ev_"):
                export["planner"]["events"].append(doc)
            elif r.key.startswith("day_"):
                export["planner"]["days"][r.key[4:]] = doc
        elif r.kind == "meta":
            export["name"] = doc.get("name") or export["name"]
            export["cats"] = doc.get("cats") or []
    return export


@router.post("/delete-account", response_model=MessageOut)
def delete_account(
    body: DeleteAccountIn,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    hit(f"delacc:{user.id}", config.RATE_DELETE_ACCOUNT, 3600)
    if not verify_password(body.password, user.pw_hash):
        raise HTTPException(400, "Password is incorrect. Account was not deleted.")

    # Explicit cleanup works identically on SQLite and PostgreSQL even if cascade pragmas vary.
    sub_ids = list(db.scalars(select(PushSub.id).where(PushSub.user_id == user.id)).all())
    if sub_ids:
        db.execute(delete(PushSent).where(PushSent.sub_id.in_(sub_ids)))
    db.execute(delete(PushSub).where(PushSub.user_id == user.id))
    db.execute(delete(AuthToken).where(AuthToken.user_id == user.id))
    db.execute(delete(Item).where(Item.user_id == user.id))
    db.delete(user)
    db.commit()
    return MessageOut(ok=True, message="Your account and associated server data have been permanently deleted.")
