import asyncio
import base64
import binascii
import hashlib
import hmac
import json
import os
import re
import secrets
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional
from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from fastapi.staticfiles import StaticFiles
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
from sqlalchemy import ForeignKey, String, delete, select, text, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL:
    database_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "kazoku.db"))
    DATABASE_URL = f"sqlite+aiosqlite:///{database_path.replace(os.sep, '/')}"

UPLOAD_DIR = os.path.join(os.getcwd(), "static", "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)

engine = create_async_engine(DATABASE_URL, echo=False)
AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)
TOKEN_SECRET_ENV = os.getenv("TOKEN_SECRET")
TOKEN_SECRET_FILE = Path(__file__).resolve().parents[1] / ".token_secret"
if TOKEN_SECRET_ENV:
    TOKEN_SECRET = TOKEN_SECRET_ENV
else:
    try:
        if TOKEN_SECRET_FILE.exists():
            TOKEN_SECRET = TOKEN_SECRET_FILE.read_text(encoding="utf-8").strip()
        else:
            TOKEN_SECRET = secrets.token_urlsafe(48)
            TOKEN_SECRET_FILE.write_text(TOKEN_SECRET, encoding="utf-8")
    except OSError as error:
        raise RuntimeError(
            f"Не удалось прочитать или создать локальный секрет сессии: {TOKEN_SECRET_FILE}"
        ) from error
if len(TOKEN_SECRET) < 32:
    raise RuntimeError("TOKEN_SECRET должен содержать минимум 32 символа")
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
    if origin.strip()
]
bearer_scheme = HTTPBearer(auto_error=False)
SESSION_COOKIE = "kazoku_session"
TREE_COOKIE = "kazoku_tree_owner"
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"


class Base(DeclarativeBase):
    pass


class MemberORM(Base):
    __tablename__ = "members"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    gender: Mapped[str] = mapped_column(String(10), nullable=False)
    birth_date: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    biography: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    photo_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    owner_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)


class UserORM(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)


class SharedAccessORM(Base):
    __tablename__ = "shared_access"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    member_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)


class RelationshipORM(Base):
    __tablename__ = "relationships"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    parent_id: Mapped[int] = mapped_column(ForeignKey("members.id", ondelete="CASCADE"))
    child_id: Mapped[int] = mapped_column(ForeignKey("members.id", ondelete="CASCADE"))
    type: Mapped[str] = mapped_column(String(20), default="parent-child", nullable=False)


@asynccontextmanager
async def lifespan(_: FastAPI):
    for attempt in range(15):
        try:
            async with engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
                await conn.execute(
                    text("ALTER TABLE members ADD COLUMN IF NOT EXISTS owner_id INTEGER")
                )
                await conn.execute(
                    text(
                        """
                        CREATE TABLE IF NOT EXISTS shared_access (
                            id SERIAL PRIMARY KEY,
                            owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                            member_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE
                        )
                        """
                    )
                )
                await conn.execute(
                    text("DELETE FROM relationships WHERE parent_id = child_id")
                )
            break
        except (OperationalError, Exception):
            if attempt == 14:
                raise
            await asyncio.sleep(2)
    yield


app = FastAPI(title="Kazoku API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/static", StaticFiles(directory="static"), name="static")


@app.middleware("http")
async def security_headers(request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    return response


async def get_db() -> AsyncSession:
    async with AsyncSessionLocal() as session:
        yield session


class AuthCredentials(BaseModel):
    email: str
    password: str


class InviteRequest(BaseModel):
    email: str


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
            password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=len(expected)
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
        return base64.urlsafe_b64encode(json.dumps(value, separators=(",", ":")).encode()).decode().rstrip("=")

    signing_input = f"{encode(header)}.{encode(payload)}"
    signature = hmac.new(TOKEN_SECRET.encode(), signing_input.encode(), hashlib.sha256).digest()
    return f"{signing_input}.{base64.urlsafe_b64encode(signature).decode().rstrip('=')}"


def decode_token(token: str) -> int:
    try:
        header, payload, signature = token.split(".")
        signing_input = f"{header}.{payload}"
        expected = hmac.new(TOKEN_SECRET.encode(), signing_input.encode(), hashlib.sha256).digest()
        actual = base64.urlsafe_b64decode(signature + "=" * (-len(signature) % 4))
        if not hmac.compare_digest(actual, expected):
            raise ValueError
        data = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        if int(data["exp"]) < int(datetime.now(timezone.utc).timestamp()):
            raise ValueError
        return int(data["sub"])
    except (ValueError, KeyError, TypeError, OverflowError, binascii.Error, json.JSONDecodeError):
        raise HTTPException(status_code=401, detail="Сессия недействительна")


async def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> UserORM:
    token = request.cookies.get(SESSION_COOKIE) or (credentials.credentials if credentials else None)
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


async def tree_owner_id(user: UserORM, db: AsyncSession, request: Request | None = None) -> int:
    selected = request.cookies.get(TREE_COOKIE) if request else None
    if selected and selected.isdigit():
        selected_id = int(selected)
        if selected_id in await accessible_owner_ids(user, db):
            return selected_id
    return user.id


def validate_name(name: str) -> str:
    trimmed = name.strip()
    if not trimmed or not re.fullmatch(r"^[A-Za-zА-Яа-яЁё\s-]+$", trimmed):
        raise HTTPException(status_code=400, detail="ФИО должно содержать только буквы, пробелы и дефисы")
    return trimmed


def validate_birth_date(value: Optional[str]) -> Optional[str]:
    if value in (None, ""):
        return None
    if re.fullmatch(r"^\d{4}$", value.strip()):
        return value.strip()
    if re.fullmatch(r"^\d{2}\.\d{2}\.\d{4}$", value.strip()):
        return value.strip()
    raise HTTPException(status_code=400, detail="Дата рождения должна быть в формате DD.MM.YYYY или YYYY")


def gedcom_date(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    parts = value.strip().split()
    months = {
        "JAN": "01", "FEB": "02", "MAR": "03", "APR": "04",
        "MAY": "05", "JUN": "06", "JUL": "07", "AUG": "08",
        "SEP": "09", "OCT": "10", "NOV": "11", "DEC": "12",
    }
    if len(parts) >= 3 and parts[1].upper() in months and parts[2].isdigit():
        return f"{parts[0].zfill(2)}.{months[parts[1].upper()]}.{parts[2]}"
    return parts[-1] if parts[-1].isdigit() and len(parts[-1]) == 4 else None


def parse_gedcom(content: str) -> tuple[dict[str, dict], dict[str, dict]]:
    individuals: dict[str, dict] = {}
    families: dict[str, dict] = {}
    current = None
    current_type = None
    last_tag = None
    for raw_line in content.splitlines():
        parts = raw_line.strip().split(" ", 2)
        if len(parts) < 2:
            continue
        level = parts[0]
        if level == "0":
            current = parts[1]
            current_type = parts[2] if len(parts) > 2 else ""
            if "INDI" in current_type:
                individuals[current] = {"name": "Unknown", "gender": "male", "birth_date": None}
            elif "FAM" in current_type:
                families[current] = {"husb": None, "wife": None, "chil": []}
            last_tag = None
            continue
        if not current or not parts[1].strip():
            continue
        tag = parts[1]
        value = parts[2] if len(parts) > 2 else ""
        if current in individuals:
            person = individuals[current]
            if tag == "NAME":
                person["name"] = re.sub(r"\s+", " ", value.replace("/", "")).strip()
            elif tag == "SEX":
                person["gender"] = "female" if value.upper() == "F" else "male"
            elif tag == "DATE" and last_tag == "BIRT":
                person["birth_date"] = gedcom_date(value)
        elif current in families:
            family = families[current]
            if tag == "HUSB": family["husb"] = value
            elif tag == "WIFE": family["wife"] = value
            elif tag == "CHIL": family["chil"].append(value)
        last_tag = tag
    return individuals, families


def serialize_member(member: MemberORM) -> dict:
    photo_url = member.photo_url
    if photo_url and not photo_url.startswith("http"):
        photo_url = f"http://127.0.0.1:8000{photo_url}"
    return {
        "id": str(member.id),
        "label": member.name,
        "gender": member.gender,
        "birth_date": member.birth_date,
        "biography": member.biography,
        "photo_url": photo_url,
    }


@app.get("/health")
async def healthcheck():
    return {"status": "ok"}


@app.post("/api/auth/register")
async def register(credentials: AuthCredentials, response: Response, db: AsyncSession = Depends(get_db)):
    email = normalize_email(credentials.email)
    if len(credentials.password) < 8:
        raise HTTPException(status_code=400, detail="Пароль должен содержать минимум 8 символов")
    if len(credentials.password) > 128:
        raise HTTPException(status_code=400, detail="Пароль слишком длинный")

    existing = await db.execute(select(UserORM).where(UserORM.email == email))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Пользователь с таким email уже зарегистрирован")

    has_users = (await db.execute(select(UserORM.id).limit(1))).scalar_one_or_none() is not None
    user = UserORM(email=email, password_hash=hash_password(credentials.password))
    db.add(user)
    await db.flush()
    if not has_users:
        await db.execute(update(MemberORM).where(MemberORM.owner_id.is_(None)).values(owner_id=user.id))
    await db.commit()
    await db.refresh(user)
    response.set_cookie(SESSION_COOKIE, encode_token(user.id), httponly=True, secure=COOKIE_SECURE, samesite="lax", max_age=7 * 24 * 60 * 60)
    return {"user": {"id": user.id, "email": user.email}}


@app.post("/api/auth/login")
async def login(credentials: AuthCredentials, response: Response, db: AsyncSession = Depends(get_db)):
    email = normalize_email(credentials.email)
    result = await db.execute(select(UserORM).where(UserORM.email == email))
    user = result.scalar_one_or_none()
    if not user or not verify_password(credentials.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Неверный email или пароль")
    response.set_cookie(SESSION_COOKIE, encode_token(user.id), httponly=True, secure=COOKIE_SECURE, samesite="lax", max_age=7 * 24 * 60 * 60)
    return {"user": {"id": user.id, "email": user.email}}


@app.post("/api/auth/logout")
async def logout(response: Response):
    response.delete_cookie(SESSION_COOKIE, httponly=True, secure=COOKIE_SECURE, samesite="lax")
    return {"status": "success"}


@app.get("/api/auth/me")
async def current_user(user: UserORM = Depends(get_current_user)):
    return {"id": user.id, "email": user.email}


@app.post("/api/collaboration/invite")
async def invite_collaborator(
    credentials: InviteRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    email = normalize_email(credentials.email)
    if email == user.email:
        raise HTTPException(status_code=400, detail="Нельзя пригласить самого себя")
    owner_id = await tree_owner_id(user, db, request)
    result = await db.execute(select(UserORM).where(UserORM.email == email))
    invited = result.scalar_one_or_none()
    if not invited:
        raise HTTPException(
            status_code=404,
            detail="Пользователь с таким email не найден в текущем аккаунт-сервисе. Зарегистрируйте его на этом же адресе backend и повторите приглашение.",
        )
    existing = await db.execute(
        select(SharedAccessORM).where(
            SharedAccessORM.owner_id == owner_id,
            SharedAccessORM.member_id == invited.id,
        )
    )
    if existing.scalar_one_or_none():
        return {"status": "exists", "email": invited.email}
    db.add(SharedAccessORM(owner_id=owner_id, member_id=invited.id))
    await db.commit()
    return {"status": "success", "email": invited.email}


@app.get("/api/collaboration/members")
async def collaboration_members(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    owner_id = await tree_owner_id(user, db, request)
    access_rows = (
        await db.execute(
            select(SharedAccessORM).where(SharedAccessORM.owner_id == owner_id)
        )
    ).scalars().all()
    member_ids = [row.member_id for row in access_rows]
    users = (
        await db.execute(select(UserORM).where(UserORM.id.in_(member_ids or [-1])))
    ).scalars().all()
    owner = await db.get(UserORM, owner_id)
    result = [{"id": owner_id, "email": owner.email, "role": "owner"}] if owner else []
    result.extend(
        {"id": item.id, "email": item.email, "role": "editor"}
        for item in users
        if item.id != owner_id
    )
    return result


@app.delete("/api/collaboration/{member_id}")
async def remove_collaborator(
    member_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    owner_id = await tree_owner_id(user, db, request)
    if member_id == user.id:
        access = await db.execute(
            select(SharedAccessORM).where(
                SharedAccessORM.owner_id == owner_id,
                SharedAccessORM.member_id == user.id,
            )
        )
    elif user.id == owner_id:
        access = await db.execute(
            select(SharedAccessORM).where(
                SharedAccessORM.owner_id == owner_id,
                SharedAccessORM.member_id == member_id,
            )
        )
    else:
        raise HTTPException(status_code=403, detail="Только владелец может отключать участников")

    relation = access.scalar_one_or_none()
    if not relation:
        raise HTTPException(status_code=404, detail="Доступ к дереву не найден")
    await db.delete(relation)
    await db.commit()
    return {"status": "success"}


@app.delete("/api/collaboration")
async def disable_collaboration(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    owner_id = await tree_owner_id(user, db, request)
    if user.id != owner_id:
        raise HTTPException(status_code=403, detail="Только владелец может отключить совместную работу")
    await db.execute(delete(SharedAccessORM).where(SharedAccessORM.owner_id == owner_id))
    await db.commit()
    return {"status": "success"}


@app.get("/api/collaboration/trees")
async def collaboration_trees(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    owner_ids = await accessible_owner_ids(user, db)
    users = (await db.execute(select(UserORM).where(UserORM.id.in_(owner_ids)).order_by(UserORM.id))).scalars().all()
    selected_owner_id = await tree_owner_id(user, db, request)
    return [
        {
            "id": item.id,
            "email": item.email,
            "is_owner": item.id == user.id,
            "is_selected": item.id == selected_owner_id,
        }
        for item in users
    ]


@app.post("/api/collaboration/trees/{owner_id}/select")
async def select_tree(
    owner_id: int,
    response: Response,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    if owner_id not in await accessible_owner_ids(user, db):
        raise HTTPException(status_code=403, detail="У вас нет доступа к этому дереву")
    response.set_cookie(TREE_COOKIE, str(owner_id), httponly=True, secure=COOKIE_SECURE, samesite="lax", max_age=7 * 24 * 60 * 60)
    return {"status": "success", "owner_id": owner_id}


async def ensure_parent_spouse_links(db: AsyncSession, owner_id: int) -> bool:
    members = (
        await db.execute(select(MemberORM).where(MemberORM.owner_id == owner_id))
    ).scalars().all()
    member_by_id = {member.id: member for member in members}
    member_ids = list(member_by_id) or [-1]
    relationships = (
        await db.execute(
            select(RelationshipORM).where(
                RelationshipORM.parent_id.in_(member_ids),
                RelationshipORM.child_id.in_(member_ids),
            )
        )
    ).scalars().all()
    parent_groups: dict[int, list[int]] = {}
    spouse_pairs: set[frozenset[int]] = set()
    for relationship in relationships:
        if relationship.type == "parent-child":
            parent_groups.setdefault(relationship.child_id, []).append(relationship.parent_id)
        elif relationship.type == "spouse":
            spouse_pairs.add(frozenset((relationship.parent_id, relationship.child_id)))

    changed = False
    for parent_ids in parent_groups.values():
        for index, first_id in enumerate(parent_ids):
            first = member_by_id.get(first_id)
            if not first:
                continue
            for second_id in parent_ids[index + 1:]:
                second = member_by_id.get(second_id)
                if not second or first.gender == second.gender:
                    continue
                pair = frozenset((first_id, second_id))
                if pair in spouse_pairs:
                    continue
                db.add(
                    RelationshipORM(
                        parent_id=first_id,
                        child_id=second_id,
                        type="spouse",
                    )
                )
                spouse_pairs.add(pair)
                changed = True
    if changed:
        await db.commit()
    return changed


@app.get("/api/tree")
async def get_tree(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    owner_id = await tree_owner_id(user, db, request)
    await ensure_parent_spouse_links(db, owner_id)
    members = (await db.execute(select(MemberORM).where(MemberORM.owner_id == owner_id))).scalars().all()
    member_ids = [member.id for member in members]
    relationships = (
        await db.execute(
            select(RelationshipORM).where(
                RelationshipORM.parent_id.in_(member_ids or [-1]),
                RelationshipORM.child_id.in_(member_ids or [-1]),
                RelationshipORM.parent_id != RelationshipORM.child_id,
            )
        )
    ).scalars().all()
    nodes = [
        {
            "id": str(member.id),
            "type": "custom",
            "position": {"x": 0, "y": 0},
            "data": serialize_member(member),
        }
        for member in members
    ]

    seen_edges: set[tuple[int, int, str]] = set()
    edges = []
    for rel in relationships:
        key = (
            min(rel.parent_id, rel.child_id),
            max(rel.parent_id, rel.child_id),
            rel.type,
        )
        if key in seen_edges:
            continue
        seen_edges.add(key)
        edges.append(
            {
                "id": f"e{rel.id}",
                "source": str(rel.parent_id),
                "target": str(rel.child_id),
                "type": rel.type,
                "label": rel.type,
            }
        )

    return {"nodes": nodes, "edges": edges}


@app.get("/api/export/gedcom", response_class=PlainTextResponse)
async def export_gedcom(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    owner_id = await tree_owner_id(user, db, request)
    members = (await db.execute(select(MemberORM).where(MemberORM.owner_id == owner_id))).scalars().all()
    member_ids = [member.id for member in members]
    relationships = (
        await db.execute(
            select(RelationshipORM).where(
                RelationshipORM.parent_id.in_(member_ids or [-1]),
                RelationshipORM.child_id.in_(member_ids or [-1]),
            )
        )
    ).scalars().all()
    members_by_id = {member.id: member for member in members}
    lines = ["0 HEAD", "1 CHAR UTF-8"]
    for member in members:
        ged_id = f"@I{member.id}@"
        lines.extend([f"0 {ged_id} INDI", f"1 NAME {member.name}"])
        lines.append(f"1 SEX {'F' if member.gender == 'female' else 'M'}")
        if member.birth_date:
            lines.extend(["1 BIRT", f"2 DATE {member.birth_date}"])
    spouse_edges = [rel for rel in relationships if rel.type == "spouse"]
    parent_edges = [rel for rel in relationships if rel.type == "parent-child"]
    families: list[tuple[int | None, int | None, list[int]]] = []
    for rel in spouse_edges:
        children = [edge.child_id for edge in parent_edges if edge.parent_id in {rel.parent_id, rel.child_id}]
        families.append((rel.parent_id, rel.child_id, sorted(set(children))))
    for index, rel in enumerate(spouse_edges, start=1):
        children = families[index - 1][2]
        first = members_by_id.get(rel.parent_id)
        second = members_by_id.get(rel.child_id)
        husband, wife = (first, second) if first and first.gender == "male" else (second, first)
        if not husband or not wife:
            continue
        lines.extend([f"0 @F{index}@ FAM", f"1 HUSB @I{husband.id}@", f"1 WIFE @I{wife.id}@"])
        lines.extend(f"1 CHIL @I{child_id}@" for child_id in children)
    lines.append("0 TRLR")
    return "\n".join(lines) + "\n"


@app.post("/api/import/gedcom")
async def import_gedcom(
    request: Request,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    if not file.filename or not file.filename.lower().endswith((".ged", ".gedcom")):
        raise HTTPException(status_code=400, detail="Загрузите файл .ged или .gedcom")
    content = (await file.read()).decode("utf-8-sig", errors="replace")
    individuals, families = parse_gedcom(content)
    if not individuals:
        raise HTTPException(status_code=400, detail="В GEDCOM не найдены люди")

    owner_id = await tree_owner_id(user, db, request)
    imported: dict[str, MemberORM] = {}
    for ged_id, person in individuals.items():
        member = MemberORM(
            name=validate_name(person["name"]),
            gender=person["gender"],
            birth_date=validate_birth_date(person.get("birth_date")),
            owner_id=owner_id,
        )
        db.add(member)
        imported[ged_id] = member
    await db.flush()
    spouse_pairs: set[tuple[int, int]] = set()
    parent_child_pairs: set[tuple[int, int]] = set()
    for family in families.values():
        husband = imported.get(family.get("husb"))
        wife = imported.get(family.get("wife"))
        if husband and wife:
            pair = tuple(sorted((husband.id, wife.id)))
            if pair not in spouse_pairs:
                spouse_pairs.add(pair)
                db.add(RelationshipORM(parent_id=husband.id, child_id=wife.id, type="spouse"))
        for child_id in family.get("chil", []):
            child = imported.get(child_id)
            if not child:
                continue
            for parent in (husband, wife):
                if parent:
                    if parent.id == child.id:
                        continue
                    pair = (parent.id, child.id)
                    if pair not in parent_child_pairs:
                        parent_child_pairs.add(pair)
                        db.add(RelationshipORM(parent_id=parent.id, child_id=child.id, type="parent-child"))
    await db.commit()
    return {"status": "success", "imported_members": len(imported), "imported_families": len(families)}


@app.post("/api/members")
async def create_member(
    request: Request,
    label: str = Form(...),
    gender: str = Form(...),
    birth_date: Optional[str] = Form(None),
    biography: Optional[str] = Form(None),
    photo: Optional[UploadFile] = File(None),
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    validated_name = validate_name(label)
    normalized_gender = gender.strip().lower()
    if normalized_gender not in {"male", "female"}:
        raise HTTPException(status_code=400, detail="Пол должен быть male или female")
    validated_birth_date = validate_birth_date(birth_date)

    photo_url = None
    if photo and photo.filename:
        if not photo.content_type or not photo.content_type.startswith("image/"):
            raise HTTPException(status_code=400, detail="Файл должен быть изображением")
        ext = os.path.splitext(photo.filename)[1] or ".jpg"
        unique_name = f"{uuid.uuid4()}{ext}"
        file_path = os.path.join(UPLOAD_DIR, unique_name)
        with open(file_path, "wb") as file:
            file.write(await photo.read())
        photo_url = f"/static/uploads/{unique_name}"

    member = MemberORM(
        name=validated_name,
        gender=normalized_gender,
        birth_date=validated_birth_date,
        biography=(biography.strip()[:500] if biography else None),
        photo_url=photo_url,
        owner_id=await tree_owner_id(user, db, request),
    )
    db.add(member)
    await db.commit()
    await db.refresh(member)
    return serialize_member(member)


@app.put("/api/members/{member_id}")
async def update_member(
    member_id: int,
    request: Request,
    label: Optional[str] = Form(None),
    biography: Optional[str] = Form(None),
    photo: Optional[UploadFile] = File(None),
    remove_photo: bool = Form(False),
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    member = await db.get(MemberORM, member_id)
    if not member or member.owner_id != await tree_owner_id(user, db, request):
        raise HTTPException(status_code=404, detail="Member not found")

    if biography is not None:
        member.biography = biography.strip()[:500] if biography.strip() else None
    if label is not None:
        member.label = label.strip()[:200]

    if remove_photo and member.photo_url:
        file_path = os.path.join(os.getcwd(), member.photo_url.lstrip("/"))
        if os.path.exists(file_path):
            os.remove(file_path)
        member.photo_url = None

    if photo is not None and photo.filename:
        if not photo.content_type or not photo.content_type.startswith("image/"):
            raise HTTPException(status_code=400, detail="Файл должен быть изображением")
        if member.photo_url:
            old_file = os.path.join(os.getcwd(), member.photo_url.lstrip("/"))
            if os.path.exists(old_file):
                os.remove(old_file)

        ext = os.path.splitext(photo.filename)[1] or ".jpg"
        unique_name = f"{uuid.uuid4()}{ext}"
        file_path = os.path.join(UPLOAD_DIR, unique_name)
        with open(file_path, "wb") as file:
            file.write(await photo.read())
        member.photo_url = f"/static/uploads/{unique_name}"

    await db.commit()
    await db.refresh(member)
    return serialize_member(member)


@app.delete("/api/members/{member_id}")
async def delete_member(
    member_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    member = await db.get(MemberORM, member_id)
    if not member or member.owner_id != await tree_owner_id(user, db, request):
        raise HTTPException(status_code=404, detail="Member not found")

    if member.photo_url:
        file_path = os.path.join(os.getcwd(), member.photo_url.lstrip("/"))
        if os.path.exists(file_path):
            os.remove(file_path)

    await db.execute(
        delete(RelationshipORM).where(
            (RelationshipORM.parent_id == member_id) | (RelationshipORM.child_id == member_id)
        )
    )
    await db.delete(member)
    await db.commit()
    return {"status": "success"}


@app.delete("/api/tree")
async def clear_tree(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    owner_id = await tree_owner_id(user, db, request)
    members = (
        await db.execute(select(MemberORM).where(MemberORM.owner_id == owner_id))
    ).scalars().all()
    member_ids = [member.id for member in members]

    if member_ids:
        await db.execute(
            delete(RelationshipORM).where(
                (RelationshipORM.parent_id.in_(member_ids))
                | (RelationshipORM.child_id.in_(member_ids))
            )
        )
        for member in members:
            if member.photo_url:
                file_path = os.path.join(os.getcwd(), member.photo_url.lstrip("/"))
                if os.path.exists(file_path):
                    os.remove(file_path)
        await db.execute(delete(MemberORM).where(MemberORM.owner_id == owner_id))

    await db.commit()
    return {"status": "success", "deleted_members": len(member_ids)}


@app.post("/api/relationships")
async def create_relationship(
    request: Request,
    parent_id: int = Query(...),
    child_id: int = Query(...),
    type: str = Query("parent-child"),
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    relationship_type = type.lower().strip()
    if relationship_type not in {"parent-child", "spouse"}:
        raise HTTPException(status_code=400, detail="Unsupported relationship type")

    if parent_id == child_id:
        raise HTTPException(status_code=400, detail="Связь не может указывать на того же человека")

    parent = await db.get(MemberORM, parent_id)
    child = await db.get(MemberORM, child_id)
    owner_id = await tree_owner_id(user, db, request)
    if not parent or not child or parent.owner_id != owner_id or child.owner_id != owner_id:
        raise HTTPException(status_code=404, detail="One or both members were not found")

    if relationship_type == "spouse" and parent.gender == child.gender:
        raise HTTPException(
            status_code=400,
            detail="Супругами могут быть только мужчина и женщина",
        )

    relationship_filter = (
        (
            (RelationshipORM.parent_id == parent_id)
            & (RelationshipORM.child_id == child_id)
        )
        | (
            (RelationshipORM.parent_id == child_id)
            & (RelationshipORM.child_id == parent_id)
        )
        if relationship_type == "spouse"
        else (
            (RelationshipORM.parent_id == parent_id)
            & (RelationshipORM.child_id == child_id)
        )
    )
    existing = await db.execute(
        select(RelationshipORM).where(
            relationship_filter,
            RelationshipORM.type == relationship_type,
        )
    )
    if existing.scalars().first():
        if relationship_type == "parent-child":
            parents_result = await db.execute(
                select(RelationshipORM).where(
                    RelationshipORM.type == "parent-child",
                    RelationshipORM.child_id == child_id,
                )
            )
            for parent_rel in parents_result.scalars().all():
                other_parent_id = parent_rel.parent_id
                if other_parent_id == parent_id:
                    continue
                other_parent = await db.get(MemberORM, other_parent_id)
                if not other_parent or other_parent.gender == parent.gender:
                    continue
                spouse_exists = await db.execute(
                    select(RelationshipORM).where(
                        RelationshipORM.type == "spouse",
                        (
                            (
                                (RelationshipORM.parent_id == parent_id)
                                & (RelationshipORM.child_id == other_parent_id)
                            )
                            | (
                                (RelationshipORM.parent_id == other_parent_id)
                                & (RelationshipORM.child_id == parent_id)
                            )
                        ),
                    )
                )
                if not spouse_exists.scalars().first():
                    db.add(
                        RelationshipORM(
                            parent_id=parent_id,
                            child_id=other_parent_id,
                            type="spouse",
                        )
                    )
            await db.commit()
        return {"status": "exists"}

    rel = RelationshipORM(parent_id=parent_id, child_id=child_id, type=relationship_type)
    db.add(rel)
    if relationship_type == "parent-child":
        # Make the new parent-child row visible to the query below before
        # looking for the child's other parents.
        await db.flush()
        parents_result = await db.execute(
            select(RelationshipORM).where(
                RelationshipORM.type == "parent-child",
                RelationshipORM.child_id == child_id,
            )
        )
        for parent_rel in parents_result.scalars().all():
            other_parent_id = parent_rel.parent_id
            if other_parent_id == parent_id:
                continue
            other_parent = await db.get(MemberORM, other_parent_id)
            if not other_parent or other_parent.gender == parent.gender:
                continue
            spouse_exists = await db.execute(
                select(RelationshipORM).where(
                    RelationshipORM.type == "spouse",
                    (
                        (
                            (RelationshipORM.parent_id == parent_id)
                            & (RelationshipORM.child_id == other_parent_id)
                        )
                        | (
                            (RelationshipORM.parent_id == other_parent_id)
                            & (RelationshipORM.child_id == parent_id)
                        )
                    ),
                )
            )
            if not spouse_exists.scalars().first():
                db.add(
                    RelationshipORM(
                        parent_id=parent_id,
                        child_id=other_parent_id,
                        type="spouse",
                    )
                )
    await db.commit()
    await db.refresh(rel)
    return {"id": rel.id, "status": "success"}


@app.delete("/api/relationships/{rel_id}")
async def delete_relationship(
    rel_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    rel = await db.get(RelationshipORM, rel_id)
    parent = await db.get(MemberORM, rel.parent_id) if rel else None
    owner_id = await tree_owner_id(user, db, request)
    if not rel or not parent or parent.owner_id != owner_id:
        raise HTTPException(status_code=404, detail="Relationship not found")
    await db.delete(rel)
    await db.commit()
    return {"status": "success"}
