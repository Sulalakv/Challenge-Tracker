from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import config
from ..db import get_db
from ..limiter import client_ip, hit
from ..models import User
from ..schemas import LoginIn, RegisterIn, TokenOut
from ..security import hash_password, make_token, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=TokenOut, status_code=201)
def register(body: RegisterIn, request: Request, db: Session = Depends(get_db)):
    hit(f"reg:{client_ip(request)}", config.RATE_REGISTER, 3600)
    email = body.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "Email already registered")
    user = User(email=email, name=body.name.strip() or email.split("@")[0], pw_hash=hash_password(body.password))
    db.add(user)
    db.commit()
    return TokenOut(token=make_token(user.id), name=user.name, email=user.email)


@router.post("/login", response_model=TokenOut)
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    hit(f"login:{client_ip(request)}:{body.email.lower()}", config.RATE_LOGIN, 300)
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if not user or not verify_password(body.password, user.pw_hash):
        raise HTTPException(401, "Wrong email or password")
    return TokenOut(token=make_token(user.id), name=user.name, email=user.email)
