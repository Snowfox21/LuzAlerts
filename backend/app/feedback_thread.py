"""Conversación de «Reportar un problema» (docs/design/respuestas.md).

Lo que comparten la app (Mis mensajes) y la moderación (pestaña Mensajes):
cómo se arma la conversación, el push a quien escribió y los correos.
La respuesta del equipo llega solo al dispositivo que mandó el mensaje
(feedback_messages.user_id); el equipo nunca ve el device_id.
"""
import logging
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import AsyncSessionLocal
from app.i18n import tr
from app.mailer import send_mail
from app.models import FeedbackMessage, FeedbackReply, User
from app.notifications import _drop_web_push_subscriptions, _send_expo_push, _send_web_push
from app.schemas import utc_iso
from app.support_mail import KIND_LABELS

logger = logging.getLogger(__name__)

PUSH_BODY_MAX = 140


def moderation_link(feedback_id: int) -> str:
    return f"{settings.PUBLIC_BASE_URL}/app/moderacion?mensaje={feedback_id}"


def reply_out(r: FeedbackReply) -> dict:
    return {"id": r.id, "author": r.author, "text": r.text, "created_at": utc_iso(r.created_at)}


def thread_for_device(msg: FeedbackMessage) -> dict:
    """Lo que ve la persona en Mis mensajes: su mensaje y la conversación."""
    unread = sum(1 for r in msg.replies if r.author == "team" and r.read_at is None)
    return {
        "id": msg.id,
        "kind": msg.kind,
        "text": msg.text,
        "created_at": utc_iso(msg.created_at),
        "last_activity_at": utc_iso(msg.last_activity_at),
        "status": "answered" if msg.last_author == "team" else "waiting",
        "unread": unread,
        "replies": [reply_out(r) for r in msg.replies],
    }


def _snippet(text: str) -> str:
    text = " ".join(text.split())
    return text if len(text) <= PUSH_BODY_MAX else text[: PUSH_BODY_MAX - 1].rstrip() + "…"


@dataclass
class TeamReplyDelivery:
    """Lo necesario para avisar una respuesta del equipo, leído antes de responder
    al moderador: el envío (push y correo) corre después, sin hacerlo esperar."""
    feedback_id: int
    original_text: str
    reply_text: str
    locale: str | None
    fcm_token: str | None = None
    web_push_subscription: str | None = None
    email: str | None = None


async def team_reply_delivery(db: AsyncSession, msg: FeedbackMessage, reply: FeedbackReply) -> TeamReplyDelivery:
    user = await db.get(User, msg.user_id) if msg.user_id is not None else None
    locale = user.locale if user else None
    if locale is None and msg.tech:
        locale = msg.tech.get("locale")
    return TeamReplyDelivery(
        feedback_id=msg.id, original_text=msg.text, reply_text=reply.text, locale=locale,
        fcm_token=user.fcm_token if user else None,
        web_push_subscription=user.web_push_subscription if user else None,
        email=msg.email,
    )


async def deliver_team_reply(d: TeamReplyDelivery) -> None:
    """Avisar solo al dispositivo que mandó el mensaje y, si dejó correo, escribirle.

    El texto va en el push: así lo lee también quien tiene una versión de la app
    sin «Mis mensajes». Corre en segundo plano: un push o un SMTP lento no hace
    fallar la respuesta, que ya quedó guardada.
    """
    title = tr(d.locale, "push.feedback_reply.title")
    body = _snippet(d.reply_text)
    data = {"type": "feedback_reply", "feedback_id": d.feedback_id}
    try:
        if d.fcm_token:
            await _send_expo_push([d.fcm_token], title, body, data)
        if d.web_push_subscription:
            expired = await _send_web_push([d.web_push_subscription], title, body, data)
            if expired:
                async with AsyncSessionLocal() as db:
                    await _drop_web_push_subscriptions(db, expired)
    except Exception as e:
        logger.warning("No se pudo avisar la respuesta al mensaje #%s: %s", d.feedback_id, e)
    if d.email:
        subject = tr(d.locale, "mail.feedback_reply.subject", id=d.feedback_id)
        text = "\n".join([
            d.reply_text.strip(), "", "—",
            tr(d.locale, "mail.feedback_reply.quote"), d.original_text.strip(), "",
            tr(d.locale, "mail.feedback_reply.footer"),
        ])
        await send_mail(d.email, subject, text, reply_to=settings.SUPPORT_EMAIL)


async def can_push(db: AsyncSession, msg: FeedbackMessage) -> bool:
    if msg.user_id is None:
        return False
    user = await db.get(User, msg.user_id)
    return bool(user and (user.fcm_token or user.web_push_subscription))


async def mail_user_followup(feedback_id: int, kind: str, original: str, email: str | None, reply_text: str) -> bool:
    """La persona contestó en la app: otro correo al equipo, «Re: … · #N»."""
    label = KIND_LABELS.get(kind, kind)
    subject = f"Re: [LuzAlerts] {label} · #{feedback_id}"
    body = "\n".join([
        reply_text.strip(), "", "—",
        f"Mensaje original: {original.strip()}",
        f"Responder en la app: {moderation_link(feedback_id)}",
        f"Responder a: {email or '(sin correo)'}",
    ])
    return await send_mail(settings.SUPPORT_EMAIL, subject, body, reply_to=email)
