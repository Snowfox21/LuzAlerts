"""Informe para prensa: números de ahora y datos abiertos (docs/design/informe-prensa.md).

Sin cuenta y sin datos personales. La página es web/informe.html; esto le da
los números y los archivos para descargar.
"""
import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app import press
from app.database import get_db
from app.limiter import limiter

router = APIRouter(prefix="/informe", tags=["informe"])

# Cualquiera puede usar los datos, también desde otro sitio.
OPEN = {"Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=120"}


def _stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%d-%H%M")


@router.get("/resumen.json")
@limiter.limit("120/minute")
async def resumen(request: Request, db: AsyncSession = Depends(get_db)):
    """Lo de arriba de la página: cortes activos, avisos, % con luz, temporal, gráfico, departamentos."""
    return Response(
        content=json.dumps(await press.summary(db), ensure_ascii=False).encode(),
        media_type="application/json", headers=OPEN,
    )


async def _cached_bytes(key: str, build) -> bytes:
    hit = press._cached(key)
    if hit is not None:
        return hit
    return press._store(key, await build())


@router.get("/eventos.csv")
@limiter.limit("30/minute")
async def eventos(request: Request, db: AsyncSession = Depends(get_db)):
    """Cortes de ANDE y avisos de vecinos de las últimas 24 h, uno por fila."""
    async def build():
        return press.to_csv(press.EVENT_COLUMNS, await press.events(db))
    body = await _cached_bytes("eventos.csv", build)
    return _file(body, "text/csv; charset=utf-8", "eventos-24h", "csv")


@router.get("/distritos.csv")
@limiter.limit("30/minute")
async def distritos_csv(request: Request, db: AsyncSession = Depends(get_db)):
    """% del tiempo con luz de cada distrito en 1, 6 y 24 h."""
    async def build():
        return press.to_csv(press.DISTRICT_COLUMNS, await press.district_rows(db))
    body = await _cached_bytes("distritos.csv", build)
    return _file(body, "text/csv; charset=utf-8", "distritos", "csv")


@router.get("/distritos.geojson")
@limiter.limit("30/minute")
async def distritos_geojson(request: Request, db: AsyncSession = Depends(get_db)):
    """Bordes de distritos con los mismos números. Bordes © OpenStreetMap (ODbL) e INE."""
    body = await _cached_bytes("distritos.geojson", lambda: press.districts_geojson(db))
    return _file(body, "application/geo+json", "distritos", "geojson")


def _file(body: bytes, media_type: str, name: str, ext: str) -> Response:
    headers = {**OPEN, "Content-Disposition": f'attachment; filename="luzalerts-{name}-{_stamp()}.{ext}"'}
    return Response(content=body, media_type=media_type, headers=headers)
