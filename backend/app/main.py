import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.router import api_router
from app.core.config import settings

logger = logging.getLogger("uvicorn")

origins = [origin.strip().strip("'\"") for origin in settings.cors_origins.split(",") if origin.strip()]

_tracker_task: asyncio.Task | None = None
_takeoff_guard_task: asyncio.Task | None = None


async def _tracking_loop():
    """Background polling loop: sync IF flights and aircraft locations every 60 seconds."""
    from app.core.database import async_session
    from app.services.if_tracking_service import tracker, check_completed_flights
    from app.services.if_sync_service import sync_all_aircraft_locations_optimized

    while True:
        try:
            async with async_session() as db:
                await tracker.sync(db)
                await check_completed_flights(db)
                await sync_all_aircraft_locations_optimized(db)
        except Exception as exc:
            logger.error(f"IF tracking background sync failed: {exc}")
        await asyncio.sleep(60)


async def _takeoff_guard_loop():
    """Release 2-leg bookings that did not take off before their deadline."""
    from app.core.database import async_session
    from app.services.guards import enforce_takeoff_deadline_guard
    from app.services.oryxgate import OryxGateClient

    while True:
        try:
            async with async_session() as db, OryxGateClient() as oryxgate:
                await enforce_takeoff_deadline_guard(db, oryxgate)
        except Exception as exc:
            logger.error(f"Takeoff deadline guard failed: {exc}")
        await asyncio.sleep(settings.takeoff_guard_interval_seconds)


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _tracker_task, _takeoff_guard_task
    # Safe DB constraint relaxation for group-free operations
    try:
        from app.core.database import async_session
        from sqlalchemy import text
        async with async_session() as db:
            await db.execute(text("ALTER TABLE live_flight_schedule MODIFY group_id INT NULL"))
            await db.execute(text("ALTER TABLE live_schedule_waves MODIFY group_id INT NULL"))
            await db.commit()
    except Exception as e:
        logger.warning(f"Note on ALTER TABLE group_id: {e}")

    _tracker_task = asyncio.create_task(_tracking_loop())
    logger.info("IF tracking background worker started")
    _takeoff_guard_task = None
    if settings.oryxgate_api_token and settings.takeoff_guard_interval_seconds:
        _takeoff_guard_task = asyncio.create_task(_takeoff_guard_loop())
        logger.info("Takeoff deadline guard started")
    else:
        logger.warning("Takeoff deadline guard is off: no OryxGate token, or the interval is 0")
    yield
    for task in (_tracker_task, _takeoff_guard_task):
        if task is None:
            continue
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
    logger.info("IF tracking background worker stopped")


app = FastAPI(title="QRV Live API", version="0.1.0", lifespan=lifespan)

logger.info(f"Loaded CORS origins: {origins}")

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=r"https://.*\.qatarivirtual\.(com|xyz)|http://localhost:.*|http://127\.0\.0\.1:.*",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition", "Content-Type"],
)

app.include_router(api_router, prefix="/api")


@app.get("/health")
async def health_check():
    return {
        "status": "ok",
        "version": "0.1.1",
        "built_at": "2026-07-17T11:05:24Z",
        "description": "Auto-deployment verification test"
    }
