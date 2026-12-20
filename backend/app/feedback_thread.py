"""Conversación de «Reportar un problema» (docs/design/respuestas.md).

Lo que comparten la app (Mis mensajes) y la moderación (pestaña Mensajes):
cómo se arma la conversación, el push a quien escribió y los correos.
La respuesta del equipo llega solo al dispositivo que mandó el mensaje
(feedback_messages.user_id); el equipo nunca ve el device_id.
"""
import logging

from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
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


async def push_team_reply(db: AsyncSession, msg: FeedbackMessage, reply: FeedbackReply) -> bool:
    """Avisar solo al dispositivo que mandó el mensaje. True si tenía a dónde.

    El texto va en el push: así lo lee también quien tiene una versión de la app
    sin «Mis mensajes». Nunca frena la respuesta.
    """
    if msg.user_id is None:
        return False
    user = await db.get(User, msg.user_id)
    if user is None or not (user.fcm_token or user.web_push_subscription):
        return False
    title = tr(user.locale, "push.feedback_reply.title")
    body = _snippet(reply.text)
    data = {"type": "feedback_reply", "feedback_id": msg.id}
    try:
        if user.fcm_token:
            await _send_expo_push([user.fcm_token], title, body, data)
        if user.web_push_subscription:
            expired = await _send_web_push([user.web_push_subscription], title, body, data)
            if expired:
                await _drop_web_push_subscriptions(db, expired)
    except Exception as e:
        logger.warning("No se pudo avisar la respuesta al mensaje #%s: %s", msg.id, e)
    return True


async def can_push(db: AsyncSession, msg: FeedbackMessage) -> bool:
    if msg.user_id is None:
        return False
    user = await db.get(User, msg.user_id)
    return bool(user and (user.fcm_token or user.web_push_subscription))


async def mail_team_reply(db: AsyncSession, msg: FeedbackMessage, reply: FeedbackReply) -> bool:
    """Si la persona dejó su correo, la respuesta también le llega ahí."""
    if not msg.email:
        return False
    locale = None
    if msg.user_id is not None:
        user = await db.get(User, msg.user_id)
        locale = user.locale if user else None
    if locale is None and msg.tech:
        locale = msg.tech.get("locale")
    subject = tr(locale, "mail.feedback_reply.subject", id=msg.id)
    body = "\n".join([
        reply.text.strip(), "", "—",
        tr(locale, "mail.feedback_reply.quote"), msg.text.strip(), "",
        tr(locale, "mail.feedback_reply.footer"),
    ])
    return await send_mail(msg.email, subject, body, reply_to=settings.SUPPORT_EMAIL)


async def mail_user_followup(msg: FeedbackMessage, reply: FeedbackReply) -> bool:
    """La persona contestó en la app: otro correo al equipo, «Re: … · #N»."""
    kind = KIND_LABELS.get(msg.kind, msg.kind)
    subject = f"Re: [LuzAlerts] {kind} · #{msg.id}"
    body = "\n".join([
        reply.text.strip(), "", "—",
        f"Mensaje original: {msg.text.strip()}",
        f"Responder en la app: {moderation_link(msg.id)}",
        f"Responder a: {msg.email or '(sin correo)'}",
    ])
    return await send_mail(settings.SUPPORT_EMAIL, subject, body, reply_to=msg.email)
