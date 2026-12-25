from collections.abc import AsyncGenerator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.core.config import settings


class CargoBase(DeclarativeBase):
    """Dedicated SQLAlchemy base for isolated cargo_v2_* tables."""


_cargo_engine = None
_cargo_session_maker = None


def _get_session_maker() -> async_sessionmaker[AsyncSession]:
    global _cargo_engine, _cargo_session_maker
    if _cargo_session_maker is None:
        if not settings.ca_database_url or not settings.ca_database_url.strip():
            raise RuntimeError(
                "CA_DATABASE_URL is not configured. Refusing to fall back to production DATABASE_URL."
            )
        _cargo_engine = create_async_engine(
            settings.ca_database_url,
            echo=False,
            pool_size=5,
            max_overflow=10,
            pool_pre_ping=True,
        )
        _cargo_session_maker = async_sessionmaker(
            _cargo_engine,
            class_=AsyncSession,
            expire_on_commit=False,
        )
    return _cargo_session_maker


async def get_cargo_db() -> AsyncGenerator[AsyncSession, None]:
    session_maker = _get_session_maker()
    async with session_maker() as session:
        try:
            yield session
        finally:
            await session.close()


async def dispose_cargo_engine() -> None:
    global _cargo_engine, _cargo_session_maker
    if _cargo_engine is not None:
        await _cargo_engine.dispose()
        _cargo_engine = None
        _cargo_session_maker = None
