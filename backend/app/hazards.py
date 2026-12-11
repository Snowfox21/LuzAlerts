"""Lógica común de averías: qué se ve en el mapa, contexto para la moderación
y el aviso al autor."""
import logging
from datetime import timedelta

from geoalchemy2.functions import ST_Distance, ST_DWithin, ST_MakePoint, ST_SetSRID
from geoalchemy2.types import Geography
from sqlalchemy import and_, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import (
    HazardCategory, HazardReport, HazardStatus, Outage, OutageSource, OutageStatus, User, UserReport,
)
from app.i18n import Localized, text_for
from app.notifications import _drop_web_push_subscriptions, _send_expo_push, _send_web_push
from app.report_lifecycle import active_report_clause, utcnow_naive as utcnow

logger = logging.getLogger(__name__)

CATEGORY_LABELS = {
    HazardCategory.cable: "Cable caído",
    HazardCategory.poste: "Poste caído o inclinado",
    HazardCategory.chispas: "Chispas, fuego o explosión",
    HazardCategory.arbol_cables: "Árbol o rama sobre los cables",
    HazardCategory.arbol_calle: "Árbol caído en la calle",
    HazardCategory.otra: "Otra avería",
}

# Motivos de rechazo (docs/design/moderacion.md) → texto del aviso al autor.
REJECT_REASONS = {
    "no_averia": "En la foto no se ve una avería.",
    "no_se_entiende": "La foto no se entiende.",
    "ubicacion": "La ubicación no coincide con la foto.",
    "duplicada": "Ya está publicada en el mapa.",
    "inapropiado": None,  # sin aviso; bloquea al dispositivo
}

FLAG_REASONS = {"se_ve_mi_casa", "persona", "no_es_averia", "ya_no_esta", "otro"}


def storm_active_clause(now=None):
    """¿Hay un temporal en curso? (docs/design/modo-temporal.md)

    Una zona roja de medios dentro de su vida: publicada, o quitada porque volvió
    la luz en esa ciudad (reviewed_by="auto:restored"). Las zonas verdes viven
    solo mientras esto sea cierto.
    """
    from sqlalchemy import exists
    from sqlalchemy.orm import aliased
    now = now or utcnow()
    red = aliased(HazardReport)
    return exists().where(
        red.source == "media", red.kind == "zone",
        or_(red.status == HazardStatus.published, red.reviewed_by == "auto:restored"),
        func.coalesce(red.refreshed_at, red.published_at) > now - timedelta(hours=settings.HAZARD_MEDIA_HOURS),
    )


def visible_hazard_clause(now=None):
    """Publicada, sin ocultar por denuncias, abierta y dentro de su vida."""
    now = now or utcnow()
    return and_(
        # Las zonas verdes («volvió la luz») solo mientras dura el temporal.
        or_(HazardReport.kind != "power", storm_active_clause(now)),
        HazardReport.status == HazardStatus.published,
        HazardReport.hidden_by_flags.is_(False),
        HazardReport.resolved_at.is_(None),
        or_(
            and_(HazardReport.source == "user",
                 HazardReport.published_at > now - timedelta(hours=settings.HAZARD_AUTO_RESOLVE_HOURS)),
            and_(HazardReport.source == "media",
                 func.coalesce(HazardReport.refreshed_at, HazardReport.published_at)
                 > now - timedelta(hours=settings.HAZARD_MEDIA_HOURS)),
        ),
    )


def _geog(lon, lat):
    return cast(ST_SetSRID(ST_MakePoint(lon, lat), 4326), Geography(srid=4326))


async def moderation_context(db: AsyncSession, hazard: HazardReport) -> dict:
    """Datos que ayudan a decidir: reportes «sin luz» cerca, corte ANDE cercano
    y la historia del remitente (sin mostrar su ID)."""
    here = _geog(hazard.longitude, hazard.latitude)
    reports_near = (await db.execute(
        select(func.count(UserReport.id)).where(
            active_report_clause(),
            ST_DWithin(_geog(UserReport.longitude, UserReport.latitude), here, 300),
        )
    )).scalar_one()
    nearest = (await db.execute(
        select(ST_Distance(_geog(Outage.longitude, Outage.latitude), here).label("d")).where(
            Outage.source == OutageSource.ande_official,
            Outage.status == OutageStatus.active,
            Outage.latitude.is_not(None), Outage.longitude.is_not(None),
        ).order_by("d").limit(1)
    )).scalar_one_or_none()
    if hazard.user_id is None:
        return {
            "reports_within_300m": reports_near,
            "nearest_active_ande_m": round(nearest) if nearest is not None else None,
            "sender": {"alias": "Fuente externa", "published": 0, "rejected": 0},
        }
    history = dict((await db.execute(
        select(HazardReport.status, func.count(HazardReport.id))
        .where(HazardReport.user_id == hazard.user_id, HazardReport.id != hazard.id)
        .group_by(HazardReport.status)
    )).all())
    return {
        "reports_within_300m": reports_near,
        "nearest_active_ande_m": round(nearest) if nearest is not None else None,
        "sender": {
            "alias": f"#{(hazard.user_id * 2654435761) % 0xFFFF:04X}",
            "published": history.get(HazardStatus.published, 0) + history.get(HazardStatus.removed, 0),
            "rejected": history.get(HazardStatus.rejected, 0),
        },
    }


async def notify_author(db: AsyncSession, hazard: HazardReport, title: Localized, body: Localized) -> None:
    if hazard.user_id is None:  # de un medio: no hay a quién avisar
        return
    user = await db.get(User, hazard.user_id)
    if user is None:
        return
    data = {"type": "hazard", "hazard_id": hazard.id, "status": hazard.status.value}
    title, body = text_for(title, user.locale), text_for(body, user.locale)
    try:
        if user.fcm_token:
            await _send_expo_push([user.fcm_token], title, body, data)
        if user.web_push_subscription:
            expired = await _send_web_push([user.web_push_subscription], title, body, data)
            if expired:
                await _drop_web_push_subscriptions(db, expired)
    except Exception as e:  # el push nunca frena la moderación
        logger.warning("No se pudo avisar al autor de la avería %s: %s", hazard.id, e)
