"""Correo saliente por SMTP (Gmail con contraseña de aplicación).

Lo usan el acceso de moderación (código) y «Reportar un problema». smtplib es
bloqueante, así que corre en un hilo.
"""
import asyncio
import logging
import smtplib
from email.message import EmailMessage

from app.config import settings

logger = logging.getLogger(__name__)


def mail_configured() -> bool:
    return bool(settings.SMTP_PASSWORD and settings.SMTP_USER)


def _send(to: str, subject: str, body: str, reply_to: str | None) -> None:
    msg = EmailMessage()
    msg["From"] = f"LuzAlerts <{settings.SMTP_USER}>"
    msg["To"] = to
    msg["Subject"] = subject
    if reply_to:
        msg["Reply-To"] = reply_to
    msg.set_content(body)
    with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=20) as smtp:
        smtp.starttls()
        smtp.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
        smtp.send_message(msg)


async def send_mail(to: str, subject: str, body: str, reply_to: str | None = None) -> bool:
    """Mandar un correo. True si salió; False si no hay SMTP o falló."""
    if not mail_configured():
        logger.warning("SMTP no configurado: no se manda «%s»", subject)
        return False
    try:
        await asyncio.to_thread(_send, to, subject, body, reply_to)
        return True
    except Exception as e:  # red, credenciales, Gmail con límite
        logger.error("No se pudo mandar el correo «%s»: %s", subject, e)
        return False
