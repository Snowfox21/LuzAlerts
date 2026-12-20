import logging
import re
from datetime import datetime, time, timedelta, timezone
from typing import Any

logger = logging.getLogger(__name__)

MESES = {
    "enero": 1, "febrero": 2, "marzo": 3, "abril": 4, "mayo": 5, "junio": 6,
    "julio": 7, "agosto": 8, "septiembre": 9, "octubre": 10, "noviembre": 11, "diciembre": 12
}

ZONA_PREFIX_RE = re.compile(r"^\s*ZONA\s*\d+\s*[:\-]?\s*", re.IGNORECASE)
BARRIO_RE = re.compile(r"Barrio\s+([^-–,.]+)(?:[-–,]\s*([^-–,.]+))?", re.IGNORECASE)
CIUDAD_RE = re.compile(r"Ciudad\s+de\s+([^-–,.]+)", re.IGNORECASE)
DEPT_PREFIX_RE = re.compile(r"^Departamentos?\s+de\s+", re.IGNORECASE)
EMDASH_SPLIT_RE = re.compile(r"\s*[–-]\s*")
MAX_GEOCODE_ATTEMPTS = 3


def _clean_segment(s: str) -> str:
    s = s.strip().strip(".,;:")
    s = DEPT_PREFIX_RE.sub("", s).strip()
    if "," in s:
        s = s.split(",", 1)[0].strip()
    return s


def build_geocode_queries(zona: str) -> list[str]:
    """
    Build a priority-ordered list of geocoding search queries for an ANDE zona string.
    Tries specific (Barrio + City) first, broadest (city only) last. Caller iterates
    until forward_geocode returns coordinates.
    """
    if not zona:
        return []
    stripped = ZONA_PREFIX_RE.sub("", zona).strip()
    if not stripped:
        return []

    candidates: list[str] = []

    m = BARRIO_RE.search(stripped)
    if m:
        b, c = m.groups()
        b = b.strip()
        c = c.strip() if c else None
        candidates.append(f"{b}, {c}" if c else b)

    m = CIUDAD_RE.search(stripped)
    if m:
        candidates.append(m.group(1).strip())

    # Many zonas put city + department at the end, after a period or em-dash chain.
    # Take the tail after the last period (if any) and split by em-dash for City/Dept.
    tail = stripped.rsplit(".", 1)[-1].strip()
    tail_segs = [s.strip() for s in EMDASH_SPLIT_RE.split(tail) if s.strip()]
    if len(tail_segs) >= 2:
        city_seg = _clean_segment(tail_segs[-2])
        dept_seg = _clean_segment(tail_segs[-1])
        if city_seg and dept_seg:
            candidates.append(f"{city_seg}, {dept_seg}")
        if city_seg:
            candidates.append(city_seg)
    elif len(tail_segs) == 1:
        only = _clean_segment(tail_segs[0])
        if only:
            candidates.append(only)

    seen: set[str] = set()
    result: list[str] = []
    for c in candidates:
        c = c.strip()
        if not c or len(c) < 3 or len(c) > 80:
            continue
        key = c.lower()
        if key in seen:
            continue
        seen.add(key)
        result.append(c)

    return result

# Время отключений ANDE ("De 07:00 a 17:00") хранится как есть — местное
# время Парагвая без пояса. Сравнивать его с datetime.utcnow() нельзя: UTC
# на 3 часа впереди, и отключение до 17:00 закрывалось (с пушем "volvió la
# luz") уже в 14:00. С октября 2024 Парагвай постоянно в UTC-3, без летнего
# времени — фиксированное смещение надежнее старой tzdata в образе.
PARAGUAY_TZ = timezone(timedelta(hours=-3))


def paraguay_now() -> datetime:
    """Текущее местное время Парагвая, naive — в той же шкале, что scheduled_*."""
    return datetime.now(PARAGUAY_TZ).replace(tzinfo=None)


def parse_spanish_date(title: str) -> datetime | None:
    """Extracts date from 'Trabajos programados en la Región... para el Martes, 24 de febrero de 2026'."""
    match = re.search(r"(\d{1,2})\s+de\s+([a-zA-Z]+)\s+de\s+(\d{4})", title, re.IGNORECASE)
    if not match:
        return None
    day, month_str, year = match.groups()
    month = MESES.get(month_str.lower())
    if not month:
        return None
    return datetime(int(year), month, int(day))

def parse_time_range(horario_str: str, base_date: datetime) -> tuple[datetime | None, datetime | None]:
    """Extracts start and end times from 'De 07:00 a 17:00 horas'."""
    match = re.search(r"De\s+(\d{1,2}):(\d{2})\s+a\s+(\d{1,2}):(\d{2})", horario_str, re.IGNORECASE)
    if not match:
        return None, None
    h1, m1, h2, m2 = map(int, match.groups())
    start = datetime.combine(base_date.date(), time(h1, m1))
    end = datetime.combine(base_date.date(), time(h2, m2))
    
    # Handle overnight planned outages just in case
    if end < start:
        end += timedelta(days=1)
        
    return start, end

def outage_minutes(start: datetime | None, end: datetime | None) -> float | None:
    """Cuánto duró un corte de ANDE según su horario (las dos horas son locales).

    Sin inicio o con un horario raro (fin antes del inicio, más de 3 días)
    no hay número: el push dice solo que volvió la luz.
    """
    if start is None or end is None:
        return None
    minutes = (end - start).total_seconds() / 60
    if minutes <= 0 or minutes > 3 * 24 * 60:
        return None
    return minutes


async def mark_resolved_outages() -> None:
    """
    Finds outages whose scheduled_end has passed and status is still active/planned,
    marks them resolved, and notifies users within 5 km that power has been restored.
    """
    from app.database import AsyncSessionLocal
    from app.models import Outage, OutageStatus
    from app.notifications import (
        RESOLVED_PUSH_TITLE,
        notify_users_near_outage,
        resolved_push_body,
    )
    from sqlalchemy import select

    # Для сравнения с scheduled_end — местное время; resolved_at, как и
    # остальные служебные метки, остается в UTC.
    now = paraguay_now()
    resolved_at = datetime.now(timezone.utc).replace(tzinfo=None)
    async with AsyncSessionLocal() as session:
        stmt = select(Outage).where(
            Outage.scheduled_end != None,
            Outage.scheduled_end < now,
            Outage.status.in_([OutageStatus.active, OutageStatus.planned]),
        )
        candidates = (await session.execute(stmt)).scalars().all()

        if not candidates:
            return

        notify_targets: list[tuple[float, float, str, float | None]] = []
        for outage in candidates:
            outage.status = OutageStatus.resolved
            outage.resolved_at = resolved_at
            if outage.latitude is not None and outage.longitude is not None:
                notify_targets.append((outage.latitude, outage.longitude, outage.title,
                                       outage_minutes(outage.scheduled_start, outage.scheduled_end)))

        await session.commit()

        for lat, lon, title, minutes in notify_targets:
            await notify_users_near_outage(
                session,
                lat,
                lon,
                title=title,
                body=resolved_push_body(minutes),
                push_title=RESOLVED_PUSH_TITLE,
                resolved=True,
            )

    logger.info(f"Marked {len(candidates)} outages as resolved.")


async def auto_resolve_expired_reports() -> None:
    """Закрывает пользовательские метки, которым вышел срок жизни.

    Логика живет в backend (app.crowdsource), здесь только прогон по расписанию:
    источник правды один, а тесты бэкенда покрывают ее без зависимостей скрейпера.
    """
    from app.crowdsource import auto_resolve_expired_reports as _auto_resolve
    from app.crowdsource import recount_active_reports
    from app.database import AsyncSessionLocal

    async with AsyncSessionLocal() as session:
        closed = await _auto_resolve(session)
        # Después de cerrar los vencidos se recalculan las zonas de los
        # activos: así suman los reportes que quedaron cortos (por ejemplo,
        # creados cuando el geocoder no devolvió la ciudad).
        recounted = await recount_active_reports(session)
    logger.info(f"Auto-resolved {closed} expired user reports.")
    logger.info(f"Recounted {recounted} active user reports.")


async def send_report_reminders() -> None:
    """Recordatorio "¿Volvió la luz?" a los autores de reportes abiertos hace 24 h.

    La lógica vive en el backend (app.report_reminder); acá solo se corre,
    desde un job propio cada hora (main.run_report_reminders).
    """
    from app.database import AsyncSessionLocal
    from app.report_reminder import send_report_reminders as _send

    async with AsyncSessionLocal() as session:
        marked = await _send(session)
    logger.info(f"Report reminders: {marked} reports.")


async def cleanup_old_data(days: int = 30) -> None:
    """Deletes outages and user reports older than `days` days."""
    from app.database import AsyncSessionLocal
    from app.models import Outage, UserReport
    from sqlalchemy import delete

    cutoff = datetime.utcnow() - timedelta(days=days)
    async with AsyncSessionLocal() as session:
        r1 = await session.execute(
            delete(Outage).where(
                (Outage.scheduled_end < cutoff) |
                ((Outage.scheduled_end == None) & (Outage.created_at < cutoff))
            )
        )
        r2 = await session.execute(
            delete(UserReport).where(UserReport.created_at < cutoff)
        )
        await session.commit()
    logger.info(f"Cleanup done: removed {r1.rowcount} outages, {r2.rowcount} user reports older than {days} days.")
    await cleanup_hazards_and_feedback(days)


async def cleanup_hazards_and_feedback(days: int = 30) -> None:
    """Averías (con sus fotos), mensajes de soporte y accesos de moderación viejos.

    Una avería se borra a los `days` días de creada; las fotos se borran del
    volumen compartido con el backend (MEDIA_DIR).
    """
    from app.database import AsyncSessionLocal
    from app.models import FeedbackMessage, HazardReport, ModerationCode, ModerationSession
    from app.photos import delete_photos
    from sqlalchemy import delete, select

    cutoff = datetime.utcnow() - timedelta(days=days)
    async with AsyncSessionLocal() as session:
        old = (await session.execute(
            select(HazardReport.id, HazardReport.photo_original, HazardReport.photo_public)
            .where(HazardReport.created_at < cutoff)
        )).all()
        for _, original, public in old:
            delete_photos(original, public)
        if old:
            await session.execute(delete(HazardReport).where(HazardReport.id.in_([r[0] for r in old])))
        # Una conversación de soporte vive 30 días desde su último mensaje
        # (respuestas.md); sus respuestas se van con ella (ON DELETE CASCADE).
        r_fb = await session.execute(delete(FeedbackMessage).where(FeedbackMessage.last_activity_at < cutoff))
        await session.execute(delete(ModerationCode).where(ModerationCode.created_at < cutoff))
        await session.execute(delete(ModerationSession).where(ModerationSession.expires_at < datetime.utcnow()))
        await session.commit()
    logger.info(f"Cleanup: {len(old)} hazards, {r_fb.rowcount} feedback messages older than {days} days.")


async def retry_feedback() -> None:
    """Reintentar los «Reportar un problema» que no salieron por correo."""
    from app.database import AsyncSessionLocal
    from app.support_mail import retry_unsent_feedback

    async with AsyncSessionLocal() as session:
        sent = await retry_unsent_feedback(session)
    if sent:
        logger.info(f"Feedback retry: {sent} messages sent.")


async def normalize_and_save_outages(raw_outages: list[dict[str, Any]]) -> dict[str, int]:
    """
    Takes raw dictionaries parsed from ANDE, cleans them, applies geocoding,
    and saves them to the PostgreSQL database.
    """
    logger.info(f"Received {len(raw_outages)} raw outages to process.")
    # These counters describe the ANDE pipeline. Media fallback rows are
    # intentionally excluded so a healthy ANDE empty round cannot be hidden by
    # news items.
    ande_rows = [row for row in raw_outages if row.get("source") != "media"]
    stats = {"rows_seen": len(ande_rows), "rows_parsed_ok": 0, "rows_after_filter": 0, "events_written": 0}
    if not raw_outages:
        return stats

    from app.database import AsyncSessionLocal
    from app.models import Outage, OutageSource, OutageStatus
    from app.geocoding import forward_geocode
    from app.notifications import notify_users_near_outage
    from sqlalchemy.future import select

    async with AsyncSessionLocal() as session:
        new_outage_coords: list[tuple[float, float, str]] = []  # (lat, lon, title)

        for raw in raw_outages:
            title = raw.get("title", "")
            zona = raw.get("zona", "")
            horario = raw.get("horario", "")
            raw_text = raw.get("raw", "")
            
            base_date = parse_spanish_date(title)
            is_ande_row = raw.get("source") != "media"
            if base_date and is_ande_row:
                stats["rows_parsed_ok"] += 1
            start_time, end_time = None, None
            if base_date:
                start_time, end_time = parse_time_range(horario, base_date)

            # Skip historical outages — ANDE keeps old articles on their site.
            # 1 день запаса, как и раньше; сравниваем в местном времени Парагвая.
            if end_time and end_time < paraguay_now() - timedelta(days=1):
                logger.info("Skipping historical outage '%s' (ended %s)", title, end_time)
                continue
            if is_ande_row:
                stats["rows_after_filter"] += 1

            # Resolve the storage source/status. Media (news) outages are stored as
            # OutageSource.twitter — the existing 'external / non-official' value —
            # to avoid a DB enum migration; the outlet name is inside the title.
            src = raw.get("source", "")
            if src == "media":
                outage_source, outage_status = OutageSource.twitter, OutageStatus.active
            elif src == "ande_emergency":
                outage_source, outage_status = OutageSource.ande_official, OutageStatus.active
            else:
                outage_source, outage_status = OutageSource.ande_official, OutageStatus.planned

            # Deduplication. ANDE items are identified by their exact raw text; media
            # items (whose raw summary can be empty/volatile) by their title, which
            # carries the outlet + headline and is stable per article.
            if outage_source == OutageSource.twitter:
                dedup_stmt = select(Outage).where(
                    Outage.source == OutageSource.twitter,
                    Outage.title == title,
                )
            else:
                dedup_stmt = select(Outage).where(
                    Outage.source == OutageSource.ande_official,
                    Outage.ande_id == raw.get("ande_id"),
                    Outage.description == raw_text,
                )
            existing = (await session.execute(dedup_stmt)).scalars().first()
            if existing:
                # Notas guardadas antes de decodificar las entidades HTML: se corrige
                # el texto si la nota sigue en el feed. No es un corte nuevo, no avisa.
                if outage_source == OutageSource.twitter and raw_text and existing.description != raw_text:
                    existing.description = raw_text
                continue

            # Geocoding: try a priority-ordered chain of progressively simpler
            # queries derived from the zona string, stop at the first hit.
            queries = build_geocode_queries(zona) or [zona]
            geo_data: dict[str, Any] = {"lat": None, "lon": None, "display_name": None, "barrio": None}
            for q in queries[:MAX_GEOCODE_ATTEMPTS]:
                if not q:
                    continue
                geo_data = await forward_geocode(f"{q}, Paraguay")
                if geo_data.get("lat"):
                    break

            outage_lat = geo_data.get("lat")
            outage_lon = geo_data.get("lon")
            outage = Outage(
                ande_id=raw.get("ande_id"),
                source=outage_source,
                status=outage_status,
                title=title,
                description=raw_text,
                scheduled_start=start_time,
                scheduled_end=end_time,
                latitude=outage_lat,
                longitude=outage_lon,
                location=f"POINT({outage_lon} {outage_lat})" if outage_lat else None,
                barrio=geo_data.get("barrio") or (zona if "ZONA" not in zona.upper() else None)
            )
            session.add(outage)
            if is_ande_row:
                stats["events_written"] += 1

            if outage_lat and outage_lon:
                new_outage_coords.append((outage_lat, outage_lon, title))

        await session.commit()

        for lat, lon, outage_title in new_outage_coords:
            await notify_users_near_outage(session, lat, lon, outage_title)

    logger.info("Saved outages to DB.")
    await warn_if_no_upcoming_outages()
    return stats


async def warn_if_no_upcoming_outages(stale_after_days: int = 2) -> None:
    """
    Emits a WARNING if ANDE has not published any outage scheduled for the future
    within the last `stale_after_days` days. Helps surface cases where ANDE stops
    publishing trabajos programados (data gap, not a scraper bug).
    """
    from app.database import AsyncSessionLocal
    from app.models import Outage, OutageSource
    from sqlalchemy import func, select

    now = paraguay_now()  # scheduled_end — местное время Парагвая
    async with AsyncSessionLocal() as session:
        upcoming_stmt = select(func.count()).select_from(Outage).where(
            Outage.source == OutageSource.ande_official,
            Outage.scheduled_end > now,
        )
        upcoming = (await session.execute(upcoming_stmt)).scalar_one()
        if upcoming > 0:
            return

        latest_stmt = select(func.max(Outage.scheduled_start)).where(
            Outage.source == OutageSource.ande_official,
        )
        latest = (await session.execute(latest_stmt)).scalar_one()

    if latest is None:
        logger.warning(
            "ANDE staleness alert: no official outages in DB and none upcoming. "
            "ANDE may have stopped publishing 'trabajos programados' or the page structure changed."
        )
        return

    age_days = (now - latest).days
    if age_days >= stale_after_days:
        logger.warning(
            "ANDE staleness alert: no upcoming outages — latest published outage is %d days old (%s). "
            "ANDE may have stopped publishing 'trabajos programados' or the page structure changed.",
            age_days, latest.isoformat(timespec="minutes"),
        )
