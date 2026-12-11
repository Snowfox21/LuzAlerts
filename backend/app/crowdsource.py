import logging

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import UserReport
from app.i18n import tr
from app.notifications import notify_users_near_outage
from app.report_lifecycle import (
    RESOLUTION_AUTO,
    active_report_clause,
    alive_since_column,
    expiry_cutoff,
)
from app.report_zones import ZoneAnchor, reports_in_zone

logger = logging.getLogger(__name__)


async def check_and_confirm_reports(db: AsyncSession, anchor: UserReport) -> int:
    """Recalcular el contador de la zona del reporte `anchor` y confirmarla.

    La zona la define app.report_zones: la ciudad entera en una ciudad
    común, el barrio y los de al lado en Asunción. Cuenta vecinos distintos,
    no reportes: una misma persona con dos reportes en la zona suma uno,
    si no podría confirmar un corte ella sola.

    Devuelve cuántos vecinos distintos reportaron en la zona.
    """
    reports = await reports_in_zone(db, ZoneAnchor.from_report(anchor))
    count = len({r.user_id for r in reports})
    reached = count >= settings.REPORT_THRESHOLD
    # Antes de marcar: quiénes ya estaban confirmados y quiénes se suman ahora.
    already = [(r.latitude, r.longitude) for r in reports if r.confirmed]
    joining = [(r.latitude, r.longitude) for r in reports if not r.confirmed]

    # El contador se guarda también por debajo del umbral: la pantalla del
    # reporte muestra "2 de 3" y sin esto siempre diría 0. Nunca lo bajamos,
    # para no restarle a un reporte que ya sumó en otro grupo.
    for r in reports:
        r.confirmation_count = max(r.confirmation_count or 0, count)
        if reached:
            r.confirmed = True
    await db.commit()

    # La zona puede ser una ciudad entera, así que se avisa a quien esté
    # cerca de cualquiera de los reportes que se confirman ahora, no solo del
    # último. Quien ya recibió el aviso por un reporte confirmado antes no lo
    # recibe de nuevo: el cuarto vecino de la misma cuadra no dispara otro
    # push, pero uno en la otra punta de la ciudad sí avisa a los suyos.
    # «Hay luz» no avisa a nadie: el push es para cortes confirmados.
    if reached and joining and (anchor.kind or "sin_luz") == "sin_luz":
        place = anchor.barrio or anchor.city

        def body(locale: str) -> str:
            if place:
                return tr(locale, "push.outage_confirmed.body", place=place)
            return tr(locale, "push.outage_confirmed.body_no_place")

        # El punto principal viaja en el push (data.lat/lon): el del reporte
        # que disparó la confirmación, si es uno de los que se suman.
        main = (anchor.latitude, anchor.longitude)
        if main not in joining:
            main = joining[0]
        others = [p for p in joining if p != main]
        await notify_users_near_outage(
            db, main[0], main[1], body("es"), body=body, extra_points=others, exclude_points=already
        )

    return count


# Radio en el que un reporte nuevo cuenta como confirmación de los del mismo
# tipo (les renueva el vencimiento de 12 h).
CONFIRM_RADIUS_M = {"sin_luz": 1500, "hay_luz": 500}


async def refresh_nearby_reports(db: AsyncSession, report: UserReport, now=None, at: tuple[float, float] | None = None) -> int:
    """Un reporte nuevo confirma a los activos del mismo tipo cerca: les renueva
    last_confirmed_at. Solo al crear o confirmar, nunca en el recuento periódico
    (si no, nada vencería nunca)."""
    from geoalchemy2.functions import ST_DWithin
    from geoalchemy2.types import Geography
    from sqlalchemy import cast
    from app.report_lifecycle import utcnow_naive

    kind = report.kind or "sin_luz"
    lat, lon = at if at is not None else (report.latitude, report.longitude)
    result = await db.execute(
        update(UserReport)
        .where(
            active_report_clause(),
            UserReport.kind == kind,
            UserReport.id != report.id,
            ST_DWithin(cast(UserReport.location, Geography(srid=4326)),
                       cast(func.ST_SetSRID(func.ST_MakePoint(lon, lat), 4326), Geography(srid=4326)),
                       CONFIRM_RADIUS_M.get(kind, 1500)),
        )
        .values(last_confirmed_at=now or utcnow_naive())
        .execution_options(synchronize_session=False)
    )
    await db.commit()
    return result.rowcount or 0


async def recount_active_reports(db: AsyncSession) -> int:
    """Recalcular las zonas de todos los reportes activos.

    Corre en el mantenimiento periódico del scraper. Arregla los contadores
    que quedaron cortos: reportes anteriores a las zonas por ciudad, o
    reportes que se crearon cuando el geocoder no devolvió la ciudad.
    Devuelve cuántos reportes cambiaron de contador o de estado.
    """
    reports = (await db.execute(select(UserReport).where(active_report_clause()))).scalars().all()
    before = {r.id: (r.confirmation_count or 0, r.confirmed) for r in reports}
    for report in reports:
        await check_and_confirm_reports(db, report)
    return sum(1 for r in reports if (r.confirmation_count or 0, r.confirmed) != before[r.id])


async def auto_resolve_expired_reports(db: AsyncSession) -> int:
    """Закрыть метки, которым больше REPORT_AUTO_RESOLVE_HOURS часов.

    resolved_at ставится равным моменту истечения срока (created_at + срок),
    а не моменту прогона: дата показывается пользователю строкой
    "La luz volvio el ...", и она не должна зависеть от того, когда именно
    проснулся планировщик. Плюс ровно это же значение считает читающая
    сторона, так что БД и выдача не расходятся.

    Идемпотентна: берет только метки с resolved_at IS NULL, поэтому закрытые
    вручную не перезаписываются, а повторный прогон ничего не меняет.
    """
    stmt = (
        update(UserReport)
        .where(
            UserReport.resolved_at.is_(None),
            alive_since_column() <= expiry_cutoff(),
        )
        .values(
            # make_interval(years, months, weeks, days, hours) — срок берется
            # из настройки, литерала в SQL нет. Считается от последнего
            # подтверждения, как и в active_report_clause.
            resolved_at=alive_since_column()
            + func.make_interval(0, 0, 0, 0, settings.REPORT_AUTO_RESOLVE_HOURS),
            resolved_reason=RESOLUTION_AUTO,
            is_active=False,
        )
    )
    result = await db.execute(stmt)
    await db.commit()
    closed = result.rowcount or 0
    if closed:
        logger.info(
            "Auto-resolved %s user reports older than %sh",
            closed,
            settings.REPORT_AUTO_RESOLVE_HOURS,
        )
    return closed
