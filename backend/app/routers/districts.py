"""Luz por distrito (docs/design/distritos.md)."""
import hashlib
import json
import time

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import districts as ds
from app.database import get_db
from app.models import Department, District

router = APIRouter(prefix="/districts", tags=["districts"])

LEVELS = ("district", "department")


def _check_hours(hours: int) -> int:
    if hours not in ds.PERIODS:
        raise HTTPException(status_code=422, detail=f"hours debe ser uno de {sorted(ds.PERIODS)}")
    return hours


def _check_level(level: str) -> str:
    if level not in LEVELS:
        raise HTTPException(status_code=422, detail="level debe ser district o department")
    return level


def _district_out(d: District, dep: Department) -> dict:
    return {"id": d.id, "name": d.name, "department": {"id": dep.id, "name": dep.name}}


@router.get("/at")
async def district_at(
    lat: float = Query(..., ge=-90, le=90),
    lon: float = Query(..., ge=-180, le=180),
    db: AsyncSession = Depends(get_db),
):
    """Distrito que contiene el punto. 404 si cae fuera de todos los bordes."""
    row = await ds.district_at(db, lat, lon)
    if row is None:
        raise HTTPException(status_code=404, detail="Fuera de los distritos cargados")
    return _district_out(*row)


@router.get("/stats")
async def all_stats(
    hours: int = Query(24),
    level: str = Query("district"),
    db: AsyncSession = Depends(get_db),
):
    """% con luz y cortes de cada distrito (o departamento). Para la capa y el ranking."""
    _check_hours(hours)
    _check_level(level)
    return {"hours": hours, "level": level, "items": await ds.all_stats(db, level, hours)}


# El borde simplificado casi no cambia (solo con una nueva importación):
# se arma una vez y se sirve con ETag.
_GEO_CACHE: dict[str, tuple[float, str, bytes]] = {}
GEO_CACHE_SECONDS = 3600


async def _geo_body(db: AsyncSession, level: str) -> tuple[str, bytes]:
    hit = _GEO_CACHE.get(level)
    if hit and time.monotonic() - hit[0] < GEO_CACHE_SECONDS:
        return hit[1], hit[2]
    if level == "district":
        q = select(District.id, District.name, District.department_id,
                   func.ST_AsGeoJSON(District.geom_simple, 4))
    else:
        q = select(Department.id, Department.name, Department.id,
                   func.ST_AsGeoJSON(Department.geom_simple, 4))
    features = []
    for aid, name, dep_id, geo in (await db.execute(q.order_by(q.selected_columns[0]))).all():
        features.append({
            "type": "Feature", "id": aid,
            "properties": {"id": aid, "name": name, "department_id": dep_id},
            "geometry": json.loads(geo),
        })
    body = json.dumps({"type": "FeatureCollection", "features": features},
                      separators=(",", ":"), ensure_ascii=False).encode()
    etag = '"' + hashlib.sha1(body).hexdigest()[:16] + '"'
    _GEO_CACHE[level] = (time.monotonic(), etag, body)
    return etag, body


def clear_geo_cache() -> None:
    _GEO_CACHE.clear()


@router.get("/geo")
async def geo(request: Request, level: str = Query("district"), db: AsyncSession = Depends(get_db)):
    """Bordes simplificados (GeoJSON). Datos © OpenStreetMap (ODbL) e INE/DGEEC."""
    _check_level(level)
    etag, body = await _geo_body(db, level)
    headers = {"ETag": etag, "Cache-Control": "public, max-age=86400"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    return Response(content=body, media_type="application/geo+json", headers=headers)


@router.get("/{district_id}/stats")
async def district_stats(district_id: int, hours: int = Query(24), db: AsyncSession = Depends(get_db)):
    """Estadística de un distrito para la tarjeta de arriba y su pantalla."""
    _check_hours(hours)
    row = (await db.execute(
        select(District, Department)
        .join(Department, Department.id == District.department_id)
        .where(District.id == district_id)
    )).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Distrito no encontrado")
    d, dep = row
    return {**_district_out(d, dep), **await ds.district_stats(db, d, hours)}
