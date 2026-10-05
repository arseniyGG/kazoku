import base64
import binascii
import hashlib
import hmac
import json
import re
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .config import SESSION_COOKIE, TOKEN_SECRET, TREE_COOKIE
from .database import get_db
from .models import SharedAccessORM, UserORM

bearer_scheme = HTTPBearer(auto_error=False)


def normalize_email(email: str) -> str:
    normalized = email.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", normalized):
        raise HTTPException(status_code=400, detail="Введите корректный email")
    return normalized


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32
    )
    return "scrypt${}${}".format(
        base64.urlsafe_b64encode(salt).decode(),
        base64.urlsafe_b64encode(digest).decode(),
    )


def verify_password(password: str, stored: str) -> bool:
    try:
        _, salt_value, digest_value = stored.split("$", 2)
        salt = base64.urlsafe_b64decode(salt_value.encode())
        expected = base64.urlsafe_b64decode(digest_value.encode())
        actual = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=2**14,
            r=8,
            p=1,
            dklen=len(expected),
        )
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def encode_token(user_id: int) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": str(user_id),
        "exp": int((datetime.now(timezone.utc) + timedelta(days=7)).timestamp()),
    }

    def encode(value: dict) -> str:
        return (
            base64.urlsafe_b64encode(
                json.dumps(value, separators=(",", ":")).encode()
            )
            .decode()
            .rstrip("=")
        )

    signing_input = f"{encode(header)}.{encode(payload)}"
    signature = hmac.new(
        TOKEN_SECRET.encode(), signing_input.encode(), hashlib.sha256
    ).digest()
    return (
        f"{signing_input}."
        f"{base64.urlsafe_b64encode(signature).decode().rstrip('=')}"
    )


def decode_token(token: str) -> int:
    try:
        header, payload, signature = token.split(".")
        signing_input = f"{header}.{payload}"
        expected = hmac.new(
            TOKEN_SECRET.encode(), signing_input.encode(), hashlib.sha256
        ).digest()
        actual = base64.urlsafe_b64decode(signature + "=" * (-len(signature) % 4))
        if not hmac.compare_digest(actual, expected):
            raise ValueError
        data = json.loads(
            base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4))
        )
        if int(data["exp"]) < int(datetime.now(timezone.utc).timestamp()):
            raise ValueError
        return int(data["sub"])
    except (
        ValueError,
        KeyError,
        TypeError,
        OverflowError,
        binascii.Error,
        json.JSONDecodeError,
    ):
        raise HTTPException(status_code=401, detail="Сессия недействительна")


async def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> UserORM:
    token = request.cookies.get(SESSION_COOKIE) or (
        credentials.credentials if credentials else None
    )
    if not token:
        raise HTTPException(status_code=401, detail="Требуется вход в аккаунт")
    user = await db.get(UserORM, decode_token(token))
    if not user:
        raise HTTPException(status_code=401, detail="Пользователь не найден")
    return user


async def accessible_owner_ids(user: UserORM, db: AsyncSession) -> list[int]:
    shared = await db.execute(
        select(SharedAccessORM.owner_id).where(SharedAccessORM.member_id == user.id)
    )
    return [user.id, *shared.scalars().all()]


async def tree_owner_id(
    user: UserORM,
    db: AsyncSession,
    request: Request | None = None,
) -> int:
    selected = request.cookies.get(TREE_COOKIE) if request else None
    if selected and selected.isdigit():
        selected_id = int(selected)
        if selected_id in await accessible_owner_ids(user, db):
            return selected_id
    return user.id
