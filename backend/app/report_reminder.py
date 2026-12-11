"""Recordatorio al autor de un reporte vecinal antes de que venza.

Especificación: docs/design/recordatorio-reporte.md y docs/design/modo-temporal.md.

- Un reporte vence REPORT_AUTO_RESOLVE_HOURS (12 h) después de su última
  confirmación. A las REPORT_REMINDER_HOURS (10 h) se le pregunta al autor si
  sigue igual; si contesta «Sigo sin luz», se renueva y, 10 h después, se le
  vuelve a preguntar. Un aviso por ciclo (reminder_sent_at >= la confirmación).
- Si en ese momento es de noche en Paraguay (22:00–08:00), no sale.
- Lo corre el scraper en un job propio cada hora (scraper/main.py), aparte del
  scrapeo: un único proceso y una sola instancia del job.
"""
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.i18n import tr
from app.models import User, UserReport
from app.notifications import _drop_web_push_subscriptions, _send_expo_push, _send_web_push
from app.report_lifecycle import active_report_clause, alive_since_column, utcnow_naive

logger = logging.getLogger(__name__)

# Paraguay está en UTC-3 todo el año desde octubre de 2024 (sin horario de verano).
PARAGUAY_TZ = timezone(timedelta(hours=-3))
QUIET_START_HOUR = 22  # desde las 22:00…
QUIET_END_HOUR = 8     # …hasta las 08:00 no se mandan recordatorios

PUSH_TITLE = "push.reminder.title_sin_luz"
PUSH_TITLE_HAY_LUZ = "push.reminder.title_hay_luz"
REMINDER_TYPE = "report_reminder"


def is_quiet_hour(now_utc: datetime) -> bool:
    """¿Es de noche en Paraguay? now_utc es UTC naive, como created_at."""
    hour = now_utc.replace(tzinfo=timezone.utc).astimezone(PARAGUAY_TZ).hour
    return hour >= QUIET_START_HOUR or hour < QUIET_END_HOUR


def reminder_body(report: UserReport, now_utc: datetime, locale: str = "es") -> str:
    """«Hace 10 h reportaste un corte en Villa Morra. Si nadie lo confirma, en 2 h se quita del mapa.»"""
    since = report.last_confirmed_at or report.created_at
    hours = max(1, round((now_utc - since).total_seconds() / 3600))
    left = max(1, settings.REPORT_AUTO_RESOLVE_HOURS - hours)
    place = report.barrio or report.city
    where = tr(locale, "push.reminder.where", place=place) if place else ""
    key = "push.reminder.body_hay_luz" if report.kind == "hay_luz" else "push.reminder.body_sin_luz"
    return tr(locale, key, hours=hours, where=where, left=left)


async def send_report_reminders(db: AsyncSession, now: datetime | None = None) -> int:
    """Mandar el recordatorio a los autores que corresponda. Devuelve cuántos se marcaron.

    El reporte se marca (reminder_sent_at) aunque el autor no tenga push o los
    tenga apagados: el aviso es uno solo y no se reintenta en la próxima hora.
    """
    now = now or utcnow_naive()
    if is_quiet_hour(now):
        return 0

    due = now - timedelta(hours=settings.REPORT_REMINDER_HOURS)
    since = alive_since_column()
    rows = (await db.execute(
        select(UserReport, User)
        .join(User, User.id == UserReport.user_id)
        .where(
            active_report_clause(now),  # todavía no venció
            since <= due,
            # Uno por ciclo: no se le avisó desde la última confirmación.
            or_(UserReport.reminder_sent_at.is_(None), UserReport.reminder_sent_at < since),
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
        body = reminder_body(report, now, user.locale)
        data = {"type": REMINDER_TYPE, "report_id": report.id}
        if report.kind == "hay_luz":
            data["kind"] = "hay_luz"  # la app abre la versión «hay luz» de la pantalla
        title = tr(user.locale, PUSH_TITLE_HAY_LUZ if report.kind == "hay_luz" else PUSH_TITLE)
        if user.fcm_token:
            await _send_expo_push([user.fcm_token], title, body, data)
            sent += 1
        if user.web_push_subscription:
            expired += await _send_web_push([user.web_push_subscription], title, body, data)
            sent += 1
    if expired:
        await _drop_web_push_subscriptions(db, expired)

    logger.info("Report reminders: %d reports marked, %d pushes sent", len(rows), sent)
    return len(rows)
