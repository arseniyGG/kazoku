import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from .config import DATABASE_URL
from .models import Base

engine = create_async_engine(DATABASE_URL, echo=False)
AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def get_db() -> AsyncSession:
    async with AsyncSessionLocal() as session:
        yield session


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
                        "ALTER TABLE members ADD COLUMN IF NOT EXISTS is_alive BOOLEAN NOT NULL DEFAULT TRUE"
                    )
                )
                await conn.execute(
                    text("ALTER TABLE members ADD COLUMN IF NOT EXISTS death_date VARCHAR(20)")
                )
                await conn.execute(
                    text(
                        "ALTER TABLE relationships ADD COLUMN IF NOT EXISTS marriage_date VARCHAR(20)"
                    )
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
