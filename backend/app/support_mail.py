"""Correo de «Reportar un problema» (docs/design/soporte.md).

Separado del router: el scraper reintenta los que no salieron y no tiene
FastAPI instalado.
"""
from datetime import timedelta, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.mailer import send_mail
from app.models import FeedbackMessage
from app.report_lifecycle import utcnow_naive as utcnow

KIND_LABELS = {
    "falla": "Algo no funciona",
    "datos": "Datos que no coinciden",
    "idea": "Una idea",
    "otro": "Otro",
}
PY_TZ = timezone(timedelta(hours=-3))


def build_mail(msg: FeedbackMessage) -> tuple[str, str]:
    kind = KIND_LABELS.get(msg.kind, msg.kind)
    subject = f"[LuzAlerts] {kind} · #{msg.id}"
    sent = msg.created_at.replace(tzinfo=timezone.utc).astimezone(PY_TZ).strftime("%d/%m/%Y %H:%M")
    lines = [msg.text.strip(), "", "—", f"Tipo: {kind}", f"Enviado: {sent} (hora de Paraguay)"]
    t = msg.tech or {}
    if t:
        app = " ".join(x for x in [t.get("app_version"), f"({t['platform']})" if t.get("platform") else None] if x)
        device = " · ".join(x for x in [t.get("device_model"), t.get("os_version")] if x)
        if app:
            lines.append(f"App: {app}")
        if device:
            lines.append(f"Teléfono: {device}")
        if t.get("locale"):
            lines.append(f"Idioma: {t['locale']}")
    lines.append(f"Responder a: {msg.email or '(sin correo)'}")
    if msg.user_id is not None:
        # docs/design/respuestas.md: la respuesta llega a la app de quien escribió.
        lines.append(f"Responder en la app: {settings.PUBLIC_BASE_URL}/app/moderacion?mensaje={msg.id}")
    return subject, "\n".join(lines)


async def send_feedback(db: AsyncSession, msg: FeedbackMessage) -> bool:
    subject, body = build_mail(msg)
    msg.send_attempts += 1
    ok = await send_mail(settings.SUPPORT_EMAIL, subject, body, reply_to=msg.email)
    if ok:
        msg.sent_at = utcnow()
    await db.commit()
    return ok


async def retry_unsent_feedback(db: AsyncSession) -> int:
    """Reintentar los que no salieron (lo corre el job horario del scraper)."""
    rows = (await db.execute(select(FeedbackMessage).where(
        FeedbackMessage.sent_at.is_(None), FeedbackMessage.send_attempts < 24))).scalars().all()
    sent = 0
    for msg in rows:
        sent += await send_feedback(db, msg)
    return sent
