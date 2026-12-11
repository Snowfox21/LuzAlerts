"""Averías: API pública (docs/design/averia.md, docs/design/averia-fuente-externa.md)."""
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_serializer
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.geocoding import reverse_geocode
from app.hazards import CATEGORY_LABELS, FLAG_REASONS, visible_hazard_clause
from app.i18n import request_text
from app.limiter import limiter
from app.models import HazardCategory, HazardFlag, HazardReport, HazardSeen, HazardStatus, User
from app.moderation_auth import utcnow
from app.photos import media_path, store_hazard_photo
from app.schemas import utc_iso

router = APIRouter(tags=["hazards"])

# Paraguay con un margen (igual criterio que la app)
PY_BOUNDS = (-27.7, -19.2, -62.7, -54.2)


class SourceOut(BaseModel):
    outlet: str
    url: str
    title: str | None = None


class HazardOut(BaseModel):
    id: int
    # "user" (con foto, revisada) o "media" (de notas de medios, sin foto)
    source: str = "user"
    # "point" o "zone" (zona afectada, círculo de radius_m alrededor del punto)
    kind: str = "point"
    radius_m: int | None = None
    sources: list[SourceOut] = []
    category: HazardCategory
    category_label: str
    latitude: float
    longitude: float
    city: str | None
    barrio: str | None
    street: str | None
    comment: str | None
    published_at: datetime | None
    seen_count: int
    photo_url: str | None

    @field_serializer("published_at")
    def _ser(self, v):
        return utc_iso(v)


class HazardCreated(BaseModel):
    id: int
    status: HazardStatus


class DeviceBody(BaseModel):
    device_id: str = Field(..., min_length=8, max_length=128)


class FlagBody(DeviceBody):
    reason: Literal["se_ve_mi_casa", "persona", "no_es_averia", "ya_no_esta", "otro"]


def to_out(h: HazardReport) -> HazardOut:
    # La más nueva primero (por fecha de publicación, no por orden de carga): es la
    # que se muestra en «Por datos de una fuente externa».
    ordered = sorted((s for s in (h.sources or []) if s.get("url")), key=lambda s: s.get("published") or "", reverse=True)
    sources = [SourceOut(outlet=s.get("outlet", ""), url=s.get("url", ""), title=s.get("title")) for s in ordered]
    return HazardOut(
        id=h.id, source=h.source, kind=h.kind, radius_m=h.radius_m, sources=sources,
        category=h.category, category_label=CATEGORY_LABELS[h.category],
        latitude=h.latitude, longitude=h.longitude, city=h.city, barrio=h.barrio, street=h.street,
        comment=h.comment, published_at=h.published_at, seen_count=h.seen_count,
        photo_url=f"{settings.PUBLIC_BASE_URL}/media/hazards/{h.id}.jpg" if h.photo_public else None,
    )


@router.post("/hazards/", response_model=HazardCreated, status_code=201)
@limiter.limit("10/hour")
async def create_hazard(
    request: Request,
    device_id: str = Form(..., min_length=8, max_length=128),
    category: HazardCategory = Form(...),
    latitude: float = Form(...),
    longitude: float = Form(...),
    accuracy_m: float | None = Form(default=None),
    taken_at: datetime = Form(...),
    comment: str | None = Form(default=None, max_length=280),
    photo: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
):
    """Recibir una avería con foto. Queda pendiente hasta la moderación."""
    user = (await db.execute(select(User).where(User.device_id == device_id))).scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=404, detail="Usuario no encontrado. Regístrese primero.")
    if user.hazard_blocked:
        raise HTTPException(status_code=403, detail=request_text(request, "error.hazard_blocked"))
    lat_min, lat_max, lon_min, lon_max = PY_BOUNDS
    if not (lat_min <= latitude <= lat_max and lon_min <= longitude <= lon_max):
        raise HTTPException(status_code=422, detail=request_text(request, "error.hazard_outside_paraguay"))

    now = utcnow()
    taken = taken_at.astimezone(timezone.utc).replace(tzinfo=None) if taken_at.tzinfo else taken_at
    # La foto es «de acá y de ahora»: sacada hace menos de 30 minutos.
    if taken > now + timedelta(minutes=2) or taken < now - timedelta(minutes=30):
        raise HTTPException(status_code=422, detail=request_text(request, "error.hazard_photo_old"))

    recent = (await db.execute(
        select(func.count(HazardReport.id)).where(
            HazardReport.user_id == user.id, HazardReport.created_at > now - timedelta(hours=1))
    )).scalar_one()
    if recent >= settings.HAZARD_MAX_PER_HOUR:
        raise HTTPException(status_code=429, detail=request_text(request, "error.hazard_too_many"))

    data = await photo.read(settings.HAZARD_MAX_PHOTO_MB * 1024 * 1024 + 1)
    if len(data) > settings.HAZARD_MAX_PHOTO_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail=request_text(request, "error.photo_too_big"))
    try:
        original, public = store_hazard_photo(data)
    except ValueError:
        raise HTTPException(status_code=422, detail=request_text(request, "error.not_a_photo"))

    geo = {}
    try:
        geo = await reverse_geocode(latitude, longitude)
    except Exception:
        pass
    hazard = HazardReport(
        user_id=user.id, category=category, status=HazardStatus.pending,
        latitude=latitude, longitude=longitude, accuracy_m=accuracy_m,
        city=geo.get("city"), barrio=geo.get("barrio"), street=geo.get("street"),
        comment=(comment or "").strip() or None, taken_at=taken,
        photo_original=original, photo_public=public,
    )
    db.add(hazard)
    await db.commit()
    await db.refresh(hazard)
    return HazardCreated(id=hazard.id, status=hazard.status)


@router.get("/hazards/", response_model=list[HazardOut])
async def list_hazards(db: AsyncSession = Depends(get_db)):
    """Averías visibles en el mapa: publicadas, abiertas y sin ocultar."""
    rows = (await db.execute(
        select(HazardReport).where(visible_hazard_clause()).order_by(HazardReport.published_at.desc())
    )).scalars().all()
    return [to_out(h) for h in rows]


async def _visible(db: AsyncSession, hazard_id: int) -> HazardReport:
    h = (await db.execute(
        select(HazardReport).where(HazardReport.id == hazard_id, visible_hazard_clause())
    )).scalar_one_or_none()
    if h is None:
        raise HTTPException(status_code=404, detail="Avería no encontrada")
    return h


@router.get("/hazards/{hazard_id}", response_model=HazardOut)
async def get_hazard(hazard_id: int, db: AsyncSession = Depends(get_db)):
    return to_out(await _visible(db, hazard_id))


@router.post("/hazards/{hazard_id}/seen", response_model=HazardOut)
@limiter.limit("30/hour")
async def mark_seen(request: Request, hazard_id: int, body: DeviceBody, db: AsyncSession = Depends(get_db)):
    """«Yo también lo veo»: suma uno por dispositivo; repetir no cambia nada."""
    h = await _visible(db, hazard_id)
    db.add(HazardSeen(hazard_id=h.id, device_id=body.device_id))
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        return to_out(await _visible(db, hazard_id))
    # Suma atómica en la misma transacción que la fila única: dos «lo veo» a la
    # vez no se pisan el contador.
    await db.execute(update(HazardReport).where(HazardReport.id == h.id)
                     .values(seen_count=HazardReport.seen_count + 1))
    await db.commit()
    await db.refresh(h)
    return to_out(h)


@router.post("/hazards/{hazard_id}/flag", status_code=204)
@limiter.limit("20/hour")
async def flag_hazard(request: Request, hazard_id: int, body: FlagBody, db: AsyncSession = Depends(get_db)):
    """Denunciar la foto. Con HAZARD_FLAG_HIDE_THRESHOLD denuncias abiertas se oculta."""
    h = await _visible(db, hazard_id)
    # Bloqueo de la fila: con denuncias simultáneas cada transacción cuenta
    # después de que la anterior confirmó, y el umbral no se saltea.
    await db.execute(select(HazardReport.id).where(HazardReport.id == h.id).with_for_update())
    already = (await db.execute(select(HazardFlag.id).where(
        HazardFlag.hazard_id == h.id, HazardFlag.device_id == body.device_id, HazardFlag.resolved_at.is_(None)
    ))).first()
    if already is None:
        db.add(HazardFlag(hazard_id=h.id, device_id=body.device_id, reason=body.reason))
        await db.flush()
        open_flags = (await db.execute(select(func.count(HazardFlag.id)).where(
            HazardFlag.hazard_id == h.id, HazardFlag.resolved_at.is_(None)))).scalar_one()
        if open_flags >= settings.HAZARD_FLAG_HIDE_THRESHOLD:
            h.hidden_by_flags = True
        await db.commit()


@router.get("/media/hazards/{hazard_id}.jpg")
async def hazard_photo(hazard_id: int, db: AsyncSession = Depends(get_db)):
    """Foto pública (tapada) de una avería visible."""
    h = await _visible(db, hazard_id)
    if not h.photo_public:
        raise HTTPException(status_code=404, detail="Esta avería no tiene foto")
    return FileResponse(media_path(h.photo_public), media_type="image/jpeg",
                        # La moderación puede tapar más zonas u ocultar la foto con
                        # la misma URL: el navegador revalida siempre (ETag → 304).
                        headers={"Cache-Control": "no-cache"})
