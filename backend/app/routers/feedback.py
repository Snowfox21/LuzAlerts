"""«Reportar un problema» (docs/design/soporte.md): anónimo, llega por correo.

Desde docs/design/respuestas.md el equipo también responde dentro de la app:
la persona ve la conversación en Ajustes → Mis mensajes y puede contestar.
Las rutas del dispositivo se protegen con el device_id, como /users/{device_id}.
"""
import hashlib
import re
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select, update
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.i18n import request_text
from app.limiter import limiter
from app.feedback_thread import mail_user_followup, thread_for_device
from app.models import FeedbackMessage, FeedbackReply, User
from app.moderation_auth import utcnow
from app.support_mail import send_feedback

router = APIRouter(prefix="/feedback", tags=["feedback"])



class Tech(BaseModel):
    app_version: str | None = Field(default=None, max_length=32)
    platform: str | None = Field(default=None, max_length=16)
    os_version: str | None = Field(default=None, max_length=32)
    device_model: str | None = Field(default=None, max_length=64)
    locale: str | None = Field(default=None, max_length=16)


class FeedbackIn(BaseModel):
    device_id: str = Field(..., min_length=8, max_length=128)
    kind: Literal["falla", "datos", "idea", "otro"]
    text: str = Field(..., min_length=10, max_length=2000)
    email: EmailStr | None = None
    tech: Tech | None = None


def _device_hash(device_id: str) -> str:
    # Solo para contar mensajes por día; no sirve para volver al dispositivo
    # sin conocer el device_id, y el correo no lo lleva.
    return hashlib.sha256(f"feedback:{device_id}".encode()).hexdigest()


@router.post("/", status_code=202)
@limiter.limit("10/day")
async def create_feedback(request: Request, body: FeedbackIn, db: AsyncSession = Depends(get_db)):
    """Guardar y mandar. Si el correo falla, queda guardado y se reintenta
    después; para el usuario ya está enviado."""
    text = re.sub(r"\s+\n", "\n", body.text).strip()
    if len(text) < 10:
        raise HTTPException(status_code=422, detail=request_text(request, "error.feedback_too_short"))
    device_hash = _device_hash(body.device_id)
    today = (await db.execute(select(func.count(FeedbackMessage.id)).where(
        FeedbackMessage.device_hash == device_hash,
        FeedbackMessage.created_at > utcnow() - timedelta(days=1)))).scalar_one()
    if today >= settings.FEEDBACK_MAX_PER_DAY:
        raise HTTPException(status_code=429, detail=request_text(request, "error.feedback_too_many"))
    user_id = (await db.execute(select(User.id).where(User.device_id == body.device_id))).scalar_one_or_none()
    now = utcnow()
    msg = FeedbackMessage(kind=body.kind, text=text, email=body.email,
                          tech=body.tech.model_dump(exclude_none=True) if body.tech else None,
                          device_hash=device_hash, user_id=user_id, created_at=now,
                          last_activity_at=now, last_author="user")
    db.add(msg)
    await db.commit()
    await db.refresh(msg)
    await send_feedback(db, msg)
    return {"id": msg.id}


# ---------- Mis mensajes (docs/design/respuestas.md) ----------

class ReplyIn(BaseModel):
    device_id: str = Field(..., min_length=8, max_length=128)
    text: str = Field(..., min_length=1, max_length=2000)


class ReadIn(BaseModel):
    device_id: str = Field(..., min_length=8, max_length=128)
    # La última respuesta que la app mostró: una que llegó después queda sin leer.
    up_to_id: int | None = Field(default=None, ge=1)


async def _own_threads(db: AsyncSession, device_id: str) -> list[FeedbackMessage]:
    """Los mensajes de este dispositivo, los viejos incluidos (por device_hash).

    Si un mensaje quedó sin user_id (mandado antes de registrarse el dispositivo,
    o antes de 0018 sin usuario), se enlaza acá para que le lleguen los avisos.
    """
    msgs = (await db.execute(
        select(FeedbackMessage).options(selectinload(FeedbackMessage.replies))
        .where(FeedbackMessage.device_hash == _device_hash(device_id))
        .order_by(FeedbackMessage.last_activity_at.desc(), FeedbackMessage.id.desc())
    )).scalars().all()
    orphans = [m for m in msgs if m.user_id is None]
    if orphans:
        user_id = (await db.execute(select(User.id).where(User.device_id == device_id))).scalar_one_or_none()
        if user_id is not None:
            for m in orphans:
                m.user_id = user_id
            await db.commit()
    return list(msgs)


async def _own_thread(db: AsyncSession, feedback_id: int, device_id: str, lock: bool = False) -> FeedbackMessage:
    q = (select(FeedbackMessage).options(selectinload(FeedbackMessage.replies))
         .where(FeedbackMessage.id == feedback_id, FeedbackMessage.device_hash == _device_hash(device_id)))
    if lock:
        q = q.with_for_update(of=FeedbackMessage)
    msg = (await db.execute(q)).scalar_one_or_none()
    if msg is None:  # ajeno o borrado: lo mismo para no confirmar que existe
        raise HTTPException(status_code=404, detail="Not found")
    return msg


@router.get("/mine/{device_id}")
@limiter.limit("120/hour")
async def my_threads(request: Request, device_id: str, db: AsyncSession = Depends(get_db)):
    """Ajustes → Mis mensajes: la lista, con cuántas respuestas sin leer."""
    msgs = await _own_threads(db, device_id)
    threads = [thread_for_device(m) for m in msgs]
    return {"unread": sum(t["unread"] for t in threads), "threads": threads}


@router.post("/{feedback_id}/read", status_code=204)
@limiter.limit("240/hour")
async def mark_read(request: Request, feedback_id: int, body: ReadIn, db: AsyncSession = Depends(get_db)):
    """La persona abrió la conversación: sus respuestas del equipo quedan leídas."""
    msg = await _own_thread(db, feedback_id, body.device_id)
    q = update(FeedbackReply).where(
        FeedbackReply.feedback_id == msg.id, FeedbackReply.author == "team",
        FeedbackReply.read_at.is_(None))
    if body.up_to_id is not None:
        q = q.where(FeedbackReply.id <= body.up_to_id)
    await db.execute(q.values(read_at=utcnow()))
    await db.commit()


@router.post("/{feedback_id}/replies", status_code=201)
@limiter.limit("30/day")
async def reply_from_device(request: Request, feedback_id: int, body: ReplyIn, background: BackgroundTasks,
                            db: AsyncSession = Depends(get_db)):
    """La persona contesta en la conversación: reabre el mensaje y avisa por correo."""
    text = re.sub(r"\s+\n", "\n", body.text).strip()
    if not text:
        raise HTTPException(status_code=422, detail=request_text(request, "error.feedback_empty_reply"))
    msg = await _own_thread(db, feedback_id, body.device_id, lock=True)
    today = (await db.execute(select(func.count(FeedbackReply.id)).where(
        FeedbackReply.feedback_id == msg.id, FeedbackReply.author == "user",
        FeedbackReply.created_at > utcnow() - timedelta(days=1)))).scalar_one()
    if today >= settings.FEEDBACK_REPLIES_PER_DAY:
        raise HTTPException(status_code=429, detail=request_text(request, "error.feedback_too_many"))
    now = utcnow()
    reply = FeedbackReply(author="user", text=text, created_at=now)
    msg.replies.append(reply)
    msg.last_activity_at = now
    msg.last_author = "user"
    msg.closed_at = None
    await db.commit()
    out = thread_for_device(msg)
    # El correo al equipo sale después de responder: un SMTP lento no la hace fallar.
    background.add_task(mail_user_followup, msg.id, msg.kind, msg.text, msg.email, reply.text)
    return out
