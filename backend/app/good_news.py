"""Buenas noticias (docs/design/buenas-noticias.md): dónde volvió la luz.

Todo sale de lo que ya tenemos: cortes de la ANDE que se cerraron, avisos
«hay luz» de vecinos y zonas verdes del temporal (medios). No guarda nada.
"""
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.districts import PARAGUAY_OFFSET
from app.models import HazardReport, HazardStatus, Outage, OutageSource, OutageStatus, UserReport
from app.report_lifecycle import utcnow_naive as utcnow

PERIODS = (1, 24)
MAX_ITEMS = 50


def _minutes(start: datetime | None, end: datetime | None) -> int | None:
    """Duración de un corte; sin dato o con un horario raro (más de 3 días), None."""
    if start is None or end is None:
        return None
    m = (end - start).total_seconds() / 60
    return round(m) if 0 < m <= 3 * 24 * 60 else None


async def good_news(db: AsyncSession, hours: int, now: datetime | None = None) -> list[dict]:
    """Lo bueno de las últimas `hours` horas, lo más nuevo primero."""
    now = now or utcnow()
    lo = now - timedelta(hours=hours)
    items: list[dict] = []

    # 1. Cortes de la ANDE que se cerraron.
    outages = (await db.execute(
        select(Outage).where(
            Outage.source == OutageSource.ande_official,
            Outage.status == OutageStatus.resolved,
            Outage.resolved_at >= lo, Outage.resolved_at <= now,
        )
    )).scalars().all()
    for o in outages:
        start = o.scheduled_start + PARAGUAY_OFFSET if o.scheduled_start else o.created_at
        end = o.scheduled_end + PARAGUAY_OFFSET if o.scheduled_end else o.resolved_at
        items.append({
            "kind": "restored", "place": (o.barrio or "").strip() or None, "city": None,
            "count": 1, "minutes": _minutes(start, end), "at": o.resolved_at,
            "latitude": o.latitude, "longitude": o.longitude,
        })

    # 2. Vecinos que marcaron «hay luz», juntos por barrio (o ciudad).
    # Por barrio y ciudad: «Centro» de Luque y «Centro» de Asunción son dos lugares.
    place = func.coalesce(func.nullif(func.trim(UserReport.barrio), ""), UserReport.city)
    city_col = func.coalesce(UserReport.city, "")
    rows = (await db.execute(
        select(place, city_col, func.count(), func.max(UserReport.created_at),
               func.avg(UserReport.latitude), func.avg(UserReport.longitude))
        .where(UserReport.kind == "hay_luz", UserReport.created_at >= lo, UserReport.created_at <= now)
        .group_by(place, city_col)
    )).all()
    for name, city, count, at, lat, lon in rows:
        items.append({
            "kind": "hay_luz", "place": name, "city": city if city and city != name else None,
            "count": int(count), "minutes": None, "at": at, "latitude": lat, "longitude": lon,
        })

    # 3. Zonas verdes del temporal: los medios dicen que volvió la luz.
    zones = (await db.execute(
        select(HazardReport).where(
            HazardReport.kind == "power", HazardReport.status == HazardStatus.published,
            HazardReport.hidden_by_flags.is_(False),
            HazardReport.published_at >= lo, HazardReport.published_at <= now,
        )
    )).scalars().all()
    for z in zones:
        items.append({
            "kind": "power_zone", "place": z.barrio or z.city, "city": z.city if z.barrio else None,
            "count": 1, "minutes": None, "at": z.published_at,
            "latitude": z.latitude, "longitude": z.longitude,
        })

    items.sort(key=lambda i: i["at"], reverse=True)
    return items[:MAX_ITEMS]
