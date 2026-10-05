import os
import secrets
from pathlib import Path

DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL:
    database_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "kazoku.db"))
    DATABASE_URL = f"sqlite+aiosqlite:///{database_path.replace(os.sep, '/')}"

UPLOAD_DIR = os.path.join(os.getcwd(), "static", "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)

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
    for origin in os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000",
    ).split(",")
    if origin.strip()
]

SESSION_COOKIE = "kazoku_session"
TREE_COOKIE = "kazoku_tree_owner"
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"
