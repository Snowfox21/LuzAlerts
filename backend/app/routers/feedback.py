"""«Reportar un problema» (docs/design/soporte.md): anónimo, llega por correo."""
import hashlib
import re
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.i18n import request_text
from app.limiter import limiter
from app.models import FeedbackMessage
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
    msg = FeedbackMessage(kind=body.kind, text=text, email=body.email,
                          tech=body.tech.model_dump(exclude_none=True) if body.tech else None,
                          device_hash=device_hash, created_at=utcnow())
    db.add(msg)
    await db.commit()
    await db.refresh(msg)
    await send_feedback(db, msg)
    return {"id": msg.id}


