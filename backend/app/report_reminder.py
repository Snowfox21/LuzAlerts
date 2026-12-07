"""Recordatorio "¿Volvió la luz?" para el autor de un reporte abierto.

Especificación: docs/design/recordatorio-reporte.md.

- Un solo aviso por reporte, al autor, REPORT_REMINDER_HOURS horas después de
  crearlo y solo si el reporte sigue abierto.
- Si en ese momento es de noche en Paraguay (22:00–08:00), se espera a las 08:00.
- Lo corre el scraper en un job propio cada hora (scraper/main.py), aparte del
  scrapeo, que en prod va cada 4 h: un único proceso y una sola instancia del
  job, así que el aviso no sale dos veces.
"""
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import User, UserReport
from app.notifications import _drop_web_push_subscriptions, _send_expo_push, _send_web_push
from app.report_lifecycle import active_report_clause, utcnow_naive

logger = logging.getLogger(__name__)

# Paraguay está en UTC-3 todo el año desde octubre de 2024 (sin horario de verano).
PARAGUAY_TZ = timezone(timedelta(hours=-3))
QUIET_START_HOUR = 22  # desde las 22:00…
QUIET_END_HOUR = 8     # …hasta las 08:00 no se mandan recordatorios

# Ventana máxima: la noche corre el aviso hasta 10 h. Un reporte más viejo que
# esto ya no recibe recordatorio; así el primer despliegue no les manda el
# aviso de golpe a todos los reportes abiertos de los últimos 4 días.
REMINDER_WINDOW = timedelta(hours=12)

PUSH_TITLE = "¿Volvió la luz?"
REMINDER_TYPE = "report_reminder"


def is_quiet_hour(now_utc: datetime) -> bool:
    """¿Es de noche en Paraguay? now_utc es UTC naive, como created_at."""
    hour = now_utc.replace(tzinfo=timezone.utc).astimezone(PARAGUAY_TZ).hour
    return hour >= QUIET_START_HOUR or hour < QUIET_END_HOUR


def reminder_body(report: UserReport, now_utc: datetime) -> str:
    """Texto del aviso: "Ayer reportaste un corte en Villa Morra. Si ya volvió, cerrá el reporte."

    "Ayer" o "Anteayer" según la fecha de Paraguay: un reporte de las 23:00
    cuyo aviso espera a las 08:00 de dos días después ya no es "de ayer".
    """
    created_day = report.created_at.replace(tzinfo=timezone.utc).astimezone(PARAGUAY_TZ).date()
    today = now_utc.replace(tzinfo=timezone.utc).astimezone(PARAGUAY_TZ).date()
    when = "Ayer" if (today - created_day).days <= 1 else "Anteayer"
    place = report.barrio or report.city
    where = f" en {place}" if place else ""
    return f"{when} reportaste un corte{where}. Si ya volvió, cerrá el reporte."


async def send_report_reminders(db: AsyncSession, now: datetime | None = None) -> int:
    """Mandar el recordatorio a los autores que corresponda. Devuelve cuántos se marcaron.

    El reporte se marca (reminder_sent_at) aunque el autor no tenga push o los
    tenga apagados: el aviso es uno solo y no se reintenta en la próxima hora.
    """
    now = now or utcnow_naive()
    if is_quiet_hour(now):
        return 0

    due = now - timedelta(hours=settings.REPORT_REMINDER_HOURS)
    rows = (await db.execute(
        select(UserReport, User)
        .join(User, User.id == UserReport.user_id)
        .where(
            active_report_clause(now),
            UserReport.reminder_sent_at.is_(None),
            UserReport.created_at <= due,
            UserReport.created_at > due - REMINDER_WINDOW,
        )
        .order_by(UserReport.id)
    )).all()
    if not rows:
        return 0

    # Primero se marca y se guarda, después se manda: si el envío se cae a la
    # mitad, alguien se queda sin aviso, pero nadie lo recibe dos veces.
    for report, _ in rows:
        report.reminder_sent_at = now
    await db.commit()

    expired: list[str] = []
    sent = 0
    for report, user in rows:
        # Quien apagó los dos tipos de aviso en Ajustes no quiere pushes de la app.
        if not (user.notify_outages or user.notify_resolved):
            continue
        body = reminder_body(report, now)
        data = {"type": REMINDER_TYPE, "report_id": report.id}
        if user.fcm_token:
            await _send_expo_push([user.fcm_token], PUSH_TITLE, body, data)
            sent += 1
        if user.web_push_subscription:
            expired += await _send_web_push([user.web_push_subscription], PUSH_TITLE, body, data)
            sent += 1
    if expired:
        await _drop_web_push_subscriptions(db, expired)

    logger.info("Report reminders: %d reports marked, %d pushes sent", len(rows), sent)
    return len(rows)
