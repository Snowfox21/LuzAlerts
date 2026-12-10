"""Acceso de moderación: código de 6 dígitos por correo y sesión de 30 días.

La entrada oculta de la app (7 toques en la versión) no protege nada: todo
lo protege este módulo. Se guardan solo hashes del código y del token.
"""
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models import ModerationSession


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def moderator_emails() -> set[str]:
    return {e.strip().lower() for e in settings.MODERATOR_EMAILS.split(",") if e.strip()}


def sha256(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def new_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def code_matches(code: str, code_hash: str) -> bool:
    return hmac.compare_digest(sha256(code), code_hash)


def new_token() -> str:
    return secrets.token_urlsafe(32)


def session_expiry() -> datetime:
    return utcnow() + timedelta(days=settings.MODERATION_SESSION_DAYS)


async def require_moderator(
    authorization: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> ModerationSession:
    """Dependencia de las rutas /admin/*: «Authorization: Bearer <token>»."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Sesión requerida")
    token = authorization.split(" ", 1)[1].strip()
    session = (await db.execute(
        select(ModerationSession).where(ModerationSession.token_hash == sha256(token))
    )).scalar_one_or_none()
    if (session is None or session.revoked_at is not None or session.expires_at < utcnow()
            or session.email not in moderator_emails()):
        raise HTTPException(status_code=401, detail="Sesión vencida o inválida")
    return session
