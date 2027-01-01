from fastapi import APIRouter

from app.api import admin_if, bookings as bookings_v1, fleet_ops, guards, my_statistics, staff_analytics, staff_ops, staff_planner, staff_stats, telemetry
from app.api.endpoints import (
    admin,
    aircraft,
    auth,
    bookings,
    charts,
    discovery,
    efb,
    groups,
    if_live,
    pilots,
    routes,
    schedules,
    settings,
    tracking,
    transfers,
    handbook,
    bidding,
    cargo,
    sso,
    vip,
)

api_router = APIRouter()

api_router.include_router(auth.router)
api_router.include_router(sso.router)
api_router.include_router(pilots.router)
api_router.include_router(discovery.router)
api_router.include_router(aircraft.router)
api_router.include_router(groups.router)
api_router.include_router(routes.router)
api_router.include_router(schedules.router)
api_router.include_router(bookings.router)
api_router.include_router(transfers.router)
api_router.include_router(settings.router)
api_router.include_router(efb.router)
api_router.include_router(charts.router)
api_router.include_router(admin.router)
api_router.include_router(if_live.router)
api_router.include_router(tracking.router)
api_router.include_router(handbook.router)
api_router.include_router(bidding.router)
api_router.include_router(cargo.router)
api_router.include_router(vip.router)
api_router.include_router(telemetry.router)
api_router.include_router(fleet_ops.router)
api_router.include_router(guards.router)
api_router.include_router(staff_ops.router)
api_router.include_router(staff_planner.router)
api_router.include_router(bookings_v1.router)
api_router.include_router(admin_if.router)
api_router.include_router(staff_stats.router)
api_router.include_router(staff_analytics.router)
api_router.include_router(my_statistics.router)
