from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import COOKIE_SECURE, SESSION_COOKIE
from ..database import get_db
from ..models import MemberORM, UserORM
from ..schemas import AuthCredentials
from ..security import (
    encode_token,
    get_current_user,
    hash_password,
    normalize_email,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register")
async def register(
    credentials: AuthCredentials,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    email = normalize_email(credentials.email)
    if len(credentials.password) < 8:
        raise HTTPException(
            status_code=400,
            detail="Пароль должен содержать минимум 8 символов",
        )
    if len(credentials.password) > 128:
        raise HTTPException(status_code=400, detail="Пароль слишком длинный")

    existing = await db.execute(select(UserORM).where(UserORM.email == email))
    if existing.scalar_one_or_none():
        raise HTTPException(
            status_code=409,
            detail="Пользователь с таким email уже зарегистрирован",
        )

    has_users = (
        await db.execute(select(UserORM.id).limit(1))
    ).scalar_one_or_none() is not None
    user = UserORM(email=email, password_hash=hash_password(credentials.password))
    db.add(user)
    await db.flush()
    if not has_users:
        await db.execute(
            update(MemberORM)
            .where(MemberORM.owner_id.is_(None))
            .values(owner_id=user.id)
        )
    await db.commit()
    await db.refresh(user)
    response.set_cookie(
        SESSION_COOKIE,
        encode_token(user.id),
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
        max_age=7 * 24 * 60 * 60,
    )
    return {"user": {"id": user.id, "email": user.email}}


@router.post("/login")
async def login(
    credentials: AuthCredentials,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    email = normalize_email(credentials.email)
    result = await db.execute(select(UserORM).where(UserORM.email == email))
    user = result.scalar_one_or_none()
    if not user or not verify_password(credentials.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Неверный email или пароль")
    response.set_cookie(
        SESSION_COOKIE,
        encode_token(user.id),
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
        max_age=7 * 24 * 60 * 60,
    )
    return {"user": {"id": user.id, "email": user.email}}


@router.post("/logout")
async def logout(response: Response):
    response.delete_cookie(
        SESSION_COOKIE,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
    )
    return {"status": "success"}


@router.get("/me")
async def current_user(user: UserORM = Depends(get_current_user)):
    return {"id": user.id, "email": user.email}
