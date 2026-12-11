"""Moderación de averías (docs/design/moderacion.md).

Rutas /moderation/*: acceso con código por correo y, con sesión, la cola de
pendientes, publicar/rechazar y las denuncias. La misma API la usan la app
(entrada oculta en Ajustes) y la PWA en la compu.
"""
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.hazards import REJECT_REASONS, moderation_context, notify_author
from app.i18n import tr
from app.limiter import limiter
from app.mailer import mail_configured, send_mail
from app.models import (
    HazardCategory, HazardFlag, HazardReport, HazardStatus, ModerationCode, ModerationLog,
    ModerationSession, User,
)
from app.moderation_auth import (
    code_matches, moderator_emails, new_code, new_token, require_moderator, session_expiry, sha256, utcnow,
)
from app.photos import delete_photos, media_path, rebuild_public_photo
from app.routers.hazards import HazardOut, to_out
from app.schemas import utc_iso

router = APIRouter(prefix="/moderation", tags=["moderation"])


# ---------- acceso ----------

class LoginBody(BaseModel):
    email: EmailStr


class VerifyBody(BaseModel):
    email: EmailStr
    code: str = Field(..., pattern=r"^\d{6}$")


class SessionOut(BaseModel):
    token: str
    email: str
    expires_at: str


@router.post("/login", status_code=204)
@limiter.limit("5/hour")
async def login(request: Request, body: LoginBody, db: AsyncSession = Depends(get_db)):
    """Mandar el código al correo. Responde igual si el correo no es de un
    moderador, para no revelar quién lo es."""
    if not mail_configured():
        raise HTTPException(status_code=503, detail="El correo no está configurado en el servidor.")
    email = body.email.lower()
    if email not in moderator_emails():
        return
    code = new_code()
    db.add(ModerationCode(email=email, code_hash=sha256(code),
                          expires_at=utcnow() + timedelta(minutes=settings.MODERATION_CODE_TTL_MIN)))
    await db.commit()
    await send_mail(email, f"Tu código de LuzAlerts: {code}",
                    f"Tu código para entrar a la moderación de LuzAlerts es {code}.\n\n"
                    f"Vence en {settings.MODERATION_CODE_TTL_MIN} minutos. Si no lo pediste, ignorá este correo.")


@router.post("/verify", response_model=SessionOut)
@limiter.limit("20/hour")
async def verify(request: Request, body: VerifyBody, db: AsyncSession = Depends(get_db)):
    email = body.email.lower()
    bad = HTTPException(status_code=401, detail="Código incorrecto o vencido.")
    if email not in moderator_emails():
        raise bad
    code = (await db.execute(
        select(ModerationCode).where(ModerationCode.email == email, ModerationCode.used_at.is_(None))
        .order_by(ModerationCode.created_at.desc()).limit(1)
        # Bloqueo hasta el commit: verificaciones simultáneas del mismo correo se
        # hacen de a una, así no se pasan del máximo de intentos ni un mismo
        # código abre dos sesiones.
        .with_for_update()
    )).scalar_one_or_none()
    if code is None or code.expires_at < utcnow() or code.attempts >= settings.MODERATION_CODE_MAX_ATTEMPTS:
        raise bad
    if not code_matches(body.code, code.code_hash):
        code.attempts += 1
        await db.commit()
        raise bad
    code.used_at = utcnow()
    token = new_token()
    session = ModerationSession(token_hash=sha256(token), email=email, expires_at=session_expiry())
    db.add(session)
    db.add(ModerationLog(email=email, action="login"))
    await db.commit()
    return SessionOut(token=token, email=email, expires_at=utc_iso(session.expires_at))


@router.post("/logout", status_code=204)
async def logout(session: ModerationSession = Depends(require_moderator), db: AsyncSession = Depends(get_db)):
    session.revoked_at = utcnow()
    await db.commit()


class Counts(BaseModel):
    email: str
    pending: int
    flagged: int


def _in_flagged_queue():
    """Denuncias abiertas, o una avería que quedó oculta por denuncias aunque esas
    filas ya no estén (p. ej. los que denunciaron usaron «Eliminar mis datos»):
    sigue esperando una decisión de la moderación."""
    open_flags = select(HazardFlag.hazard_id).where(HazardFlag.resolved_at.is_(None))
    return or_(
        HazardReport.id.in_(open_flags),
        and_(HazardReport.hidden_by_flags.is_(True), HazardReport.status == HazardStatus.published),
    )


@router.get("/me", response_model=Counts)
async def me(session: ModerationSession = Depends(require_moderator), db: AsyncSession = Depends(get_db)):
    """Para la fila «Moderación» de Ajustes: pendientes y denuncias abiertas."""
    pending = (await db.execute(select(func.count(HazardReport.id)).where(
        HazardReport.status == HazardStatus.pending))).scalar_one()
    flagged = (await db.execute(select(func.count(HazardReport.id)).where(_in_flagged_queue()))).scalar_one()
    return Counts(email=session.email, pending=pending, flagged=flagged)


# ---------- averías ----------

class ModHazardOut(HazardOut):
    status: HazardStatus
    accuracy_m: float | None
    taken_at: str
    created_at: str
    reject_reason: str | None
    hidden_by_flags: bool
    blur_boxes: list[list[float]] | None
    flags: dict[str, int]
    context: dict


async def _mod_out(db: AsyncSession, h: HazardReport) -> ModHazardOut:
    flags = dict((await db.execute(
        select(HazardFlag.reason, func.count(HazardFlag.id))
        .where(HazardFlag.hazard_id == h.id, HazardFlag.resolved_at.is_(None))
        .group_by(HazardFlag.reason))).all())
    base = to_out(h).model_dump()
    if h.photo_public:
        base["photo_url"] = f"{settings.PUBLIC_BASE_URL}/moderation/hazards/{h.id}/photo"
    return ModHazardOut(
        **base, status=h.status, accuracy_m=h.accuracy_m, taken_at=utc_iso(h.taken_at),
        created_at=utc_iso(h.created_at), reject_reason=h.reject_reason,
        hidden_by_flags=h.hidden_by_flags, blur_boxes=h.blur_boxes, flags=flags,
        context=await moderation_context(db, h),
    )


@router.get("/hazards", response_model=list[ModHazardOut])
async def list_for_moderation(
    status: Literal["pending", "flagged", "published", "rejected"] = Query("pending"),
    session: ModerationSession = Depends(require_moderator),
    db: AsyncSession = Depends(get_db),
):
    """Pendientes (las más viejas primero), denunciadas, publicadas o rechazadas."""
    q = select(HazardReport)
    if status == "pending":
        q = q.where(HazardReport.status == HazardStatus.pending).order_by(HazardReport.created_at.asc())
    elif status == "flagged":
        q = q.where(_in_flagged_queue()).order_by(HazardReport.published_at.desc())
    else:
        # Lo de los medios no pasa por revisión: se ordena por su última mención.
        q = q.where(HazardReport.status == HazardStatus(status)).order_by(
            func.coalesce(HazardReport.refreshed_at, HazardReport.reviewed_at, HazardReport.published_at).desc()
        ).limit(100)
    rows = (await db.execute(q)).scalars().all()
    return [await _mod_out(db, h) for h in rows]


async def _get(db: AsyncSession, hazard_id: int, lock: bool = False) -> HazardReport:
    # lock: bloquea la fila hasta el commit, para decisiones que no pueden pisarse
    # (dos moderadores publicando y rechazando la misma a la vez).
    h = (await db.execute(
        select(HazardReport).where(HazardReport.id == hazard_id).execution_options(populate_existing=True)
        .with_for_update() if lock else select(HazardReport).where(HazardReport.id == hazard_id)
    )).scalar_one_or_none()
    if h is None:
        raise HTTPException(status_code=404, detail="Avería no encontrada")
    return h


@router.get("/hazards/{hazard_id}/photo")
async def moderation_photo(
    hazard_id: int,
    variant: Literal["public", "original"] = "public",
    session: ModerationSession = Depends(require_moderator),
    db: AsyncSession = Depends(get_db),
):
    h = await _get(db, hazard_id)
    path = h.photo_original if variant == "original" else h.photo_public
    if not path:
        raise HTTPException(status_code=404, detail="Esta avería no tiene foto")
    return FileResponse(media_path(path), media_type="image/jpeg", headers={"Cache-Control": "no-store"})


def _log(db, session: ModerationSession, action: str, hazard_id: int, detail: str | None = None):
    db.add(ModerationLog(email=session.email, action=action, hazard_id=hazard_id, detail=detail))


@router.post("/hazards/{hazard_id}/publish", response_model=ModHazardOut)
async def publish(hazard_id: int, session: ModerationSession = Depends(require_moderator), db: AsyncSession = Depends(get_db)):
    h = await _get(db, hazard_id, lock=True)
    if h.status != HazardStatus.pending:
        raise HTTPException(status_code=409, detail="Ya está revisada.")
    now = utcnow()
    h.status, h.reviewed_at, h.reviewed_by, h.published_at = HazardStatus.published, now, session.email, now
    _log(db, session, "publish", h.id)
    await db.commit()
    # El aviso al autor sale en su idioma (users.locale); la calle, tal cual.
    place = h.street or h.barrio
    category = h.category.value

    def published_body(locale: str) -> str:
        where = tr(locale, "push.reminder.where", place=place) if place else ""
        return tr(locale, "push.hazard_published.body", category=tr(locale, f"hazard.category.{category}"), where=where)

    await notify_author(db, h, lambda locale: tr(locale, "push.hazard_published.title"), published_body)
    return await _mod_out(db, h)


class RejectBody(BaseModel):
    reason: Literal["no_averia", "no_se_entiende", "ubicacion", "duplicada", "inapropiado"]


@router.post("/hazards/{hazard_id}/reject", response_model=ModHazardOut)
async def reject(hazard_id: int, body: RejectBody, session: ModerationSession = Depends(require_moderator), db: AsyncSession = Depends(get_db)):
    h = await _get(db, hazard_id, lock=True)
    if h.status != HazardStatus.pending:
        raise HTTPException(status_code=409, detail="Ya está revisada.")
    h.status, h.reviewed_at, h.reviewed_by, h.reject_reason = HazardStatus.rejected, utcnow(), session.email, body.reason
    if body.reason == "inapropiado":
        user = await db.get(User, h.user_id)
        if user:
            user.hazard_blocked = True
    _log(db, session, "reject", h.id, body.reason)
    await db.commit()
    if REJECT_REASONS[body.reason]:
        reason_key = f"hazard.reject.{body.reason}"
        await notify_author(
            db, h,
            lambda locale: tr(locale, "push.hazard_rejected.title"),
            lambda locale: tr(locale, "push.hazard_rejected.body", reason=tr(locale, reason_key)),
        )
    return await _mod_out(db, h)


class PatchBody(BaseModel):
    category: HazardCategory | None = None
    # Zonas a tapar a mano, en fracciones de la foto: [[x, y, w, h], ...]
    blur_boxes: list[list[float]] | None = None


@router.patch("/hazards/{hazard_id}", response_model=ModHazardOut)
async def edit(hazard_id: int, body: PatchBody, session: ModerationSession = Depends(require_moderator), db: AsyncSession = Depends(get_db)):
    h = await _get(db, hazard_id)
    if body.category is not None:
        h.category = body.category
        _log(db, session, "category", h.id, body.category.value)
    if body.blur_boxes is not None:
        for b in body.blur_boxes:
            if len(b) != 4 or not all(0 <= v <= 1 for v in b):
                raise HTTPException(status_code=422, detail="Cada zona es [x, y, ancho, alto] entre 0 y 1.")
        if not h.photo_original:
            raise HTTPException(status_code=422, detail="Esta avería no tiene foto.")
        h.blur_boxes = body.blur_boxes
        rebuild_public_photo(h.photo_original, h.photo_public, h.blur_boxes)
        _log(db, session, "blur", h.id, str(len(body.blur_boxes)))
    await db.commit()
    return await _mod_out(db, h)


@router.post("/hazards/{hazard_id}/remove", response_model=ModHazardOut)
async def remove(hazard_id: int, session: ModerationSession = Depends(require_moderator), db: AsyncSession = Depends(get_db)):
    """«Quitar del mapa» una publicada (p. ej. algo de los medios que está mal)."""
    h = await _get(db, hazard_id)
    if h.status != HazardStatus.published:
        raise HTTPException(status_code=409, detail="No está publicada.")
    h.status, h.reviewed_at, h.reviewed_by = HazardStatus.removed, utcnow(), session.email
    await db.execute(update(HazardFlag).where(HazardFlag.hazard_id == h.id, HazardFlag.resolved_at.is_(None))
                     .values(resolved_at=utcnow()))
    _log(db, session, "remove", h.id)
    await db.commit()
    return await _mod_out(db, h)


class FlagsBody(BaseModel):
    action: Literal["keep", "remove_photo", "remove"]


@router.post("/hazards/{hazard_id}/flags/resolve", response_model=ModHazardOut)
async def resolve_flags(hazard_id: int, body: FlagsBody, session: ModerationSession = Depends(require_moderator), db: AsyncSession = Depends(get_db)):
    """Atender denuncias: mantener (también después de tapar una zona con PATCH),
    quitar solo la foto (queda la avería con una imagen gris) o quitar la avería."""
    h = await _get(db, hazard_id)
    now = utcnow()
    await db.execute(update(HazardFlag).where(HazardFlag.hazard_id == h.id, HazardFlag.resolved_at.is_(None))
                     .values(resolved_at=now))
    h.hidden_by_flags = False
    if body.action == "remove":
        h.status = HazardStatus.removed
    elif body.action == "remove_photo" and h.photo_public:
        from PIL import Image
        Image.new("RGB", (800, 600), (30, 41, 59)).save(media_path(h.photo_public), "JPEG")
    _log(db, session, f"flags_{body.action}", h.id)
    await db.commit()
    return await _mod_out(db, h)
