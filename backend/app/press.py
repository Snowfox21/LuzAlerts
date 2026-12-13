"""Informe para prensa e investigadores (docs/design/informe-prensa.md).

Una página web pública (web/informe.html) con los números de ahora y datos
para descargar. Nada de esto lleva datos personales: los avisos de vecinos
salen sin autor, sin calle ni número de casa, y con las coordenadas en una
grilla de unos 500 m (GRID).
"""
from __future__ import annotations

import csv
import io
import json
import time
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import districts as ds
from app.config import settings
from app.hazards import visible_hazard_clause
from app.models import (
    Department, District, HazardReport, Outage, OutageSource, OutageStatus, UserReport,
)

# Grilla de las coordenadas públicas: 0,005° son unos 550 m de norte a sur y
# unos 500 m de este a oeste a la latitud de Paraguay.
GRID = 0.005
# Horas del gráfico de avisos por hora.
CHART_HOURS = 48
# Lo que se arma se reusa este tiempo: la página se renueva cada 10 min.
CACHE_SECONDS = 120

_CACHE: dict[str, tuple[float, object]] = {}


def coarse(value: float | None) -> float | None:
    if value is None:
        return None
    return round(round(value / GRID) * GRID, 3)


def _cached(key: str):
    hit = _CACHE.get(key)
    if hit and time.monotonic() - hit[0] < CACHE_SECONDS:
        return hit[1]
    return None


def _store(key: str, value):
    _CACHE[key] = (time.monotonic(), value)
    return value


def clear_cache() -> None:
    _CACHE.clear()


def _iso(dt: datetime | None) -> str:
    return dt.replace(microsecond=0).isoformat() + "Z" if dt else ""


async def summary(db: AsyncSession, now: datetime | None = None, use_cache: bool = True) -> dict:
    """Los números de arriba de la página, el gráfico y la tabla de departamentos."""
    if use_cache and (hit := _cached("summary")) is not None:
        return hit
    now = now or ds.utcnow()
    start, end = ds._start_expr(), ds._end_expr(now)
    active = (await db.execute(
        select(func.count()).select_from(Outage).where(
            Outage.source == OutageSource.ande_official,
            Outage.status != OutageStatus.resolved,
            start <= now, end >= now,
        )
    )).scalar_one()

    # Avisos de «sin luz» por hora, las últimas CHART_HOURS horas (la última va incompleta).
    first_hour = now.replace(minute=0, second=0, microsecond=0) - timedelta(hours=CHART_HOURS - 1)
    hour = func.date_trunc("hour", UserReport.created_at)
    per_hour = dict((await db.execute(
        select(hour, func.count()).where(
            UserReport.kind == "sin_luz", UserReport.created_at >= first_hour,
        ).group_by(hour)
    )).all())
    chart = [
        {"hour": _iso(first_hour + timedelta(hours=i)),
         "reports": int(per_hour.get(first_hour + timedelta(hours=i), 0))}
        for i in range(CHART_HOURS)
    ]
    reports_24h = (await db.execute(
        select(func.count()).select_from(UserReport).where(
            UserReport.kind == "sin_luz", UserReport.created_at >= now - timedelta(hours=24),
        )
    )).scalar_one()

    # Temporal: desde la nota más vieja de las zonas que siguen en el mapa (contador-temporal.md).
    storm_since = (await db.execute(
        select(func.min(HazardReport.published_at)).where(
            HazardReport.source == "media", HazardReport.kind == "zone", visible_hazard_clause(now),
        )
    )).scalar_one()

    districts = await ds.all_stats(db, "district", 24, now)
    departments = await ds.all_stats(db, "department", 24, now)
    pct_country = (round(sum(d["pct_powered"] for d in districts) / len(districts), 1)
                   if districts else None)
    deps = sorted(departments, key=lambda d: (d["pct_powered"], -d["reports"], d["name"]))
    return _store("summary", {
        "updated_at": _iso(now),
        "active_outages": int(active),
        "reports_24h": int(reports_24h),
        "pct_powered_country": pct_country,
        "districts": len(districts),
        "storm_since": _iso(storm_since) or None,
        "storm_hours": int((now - storm_since).total_seconds() // 3600) if storm_since else None,
        "chart": chart,
        "departments": [
            {"name": d["name"], "pct_powered": d["pct_powered"], "outages": d["outages"],
             "reports": d["reports"], "low_data": d["low_data"]}
            for d in deps
        ],
    })


def _district_of(lat_col, lon_col):
    """Subconsultas: distrito y departamento que contienen el punto exacto."""
    point = func.ST_SetSRID(func.ST_MakePoint(lon_col, lat_col), 4326)
    dist = (select(District.name).where(func.ST_Contains(District.geom, point))
            .limit(1).scalar_subquery())
    dep = (select(Department.name).where(func.ST_Contains(Department.geom, point))
           .limit(1).scalar_subquery())
    return dist, dep


EVENT_COLUMNS = ["tipo", "estado", "inicio_utc", "fin_utc", "latitud", "longitud",
                 "distrito", "departamento", "barrio"]


async def events(db: AsyncSession, now: datetime | None = None) -> list[dict]:
    """Cortes de ANDE y avisos de vecinos que tocaron las últimas 24 h."""
    now = now or ds.utcnow()
    lo = now - timedelta(hours=24)
    start, end = ds._start_expr(), ds._end_expr(now)
    rows: list[dict] = []

    for o, s, e, dist, dep in (await db.execute(
        select(Outage, start, end, *_district_of(Outage.latitude, Outage.longitude)).where(
            Outage.source == OutageSource.ande_official,
            start < now,
            end > lo,
        ).order_by(start)
    )).all():
        ongoing = o.status != OutageStatus.resolved and e >= now
        rows.append({
            "tipo": "corte_ande",
            "estado": o.status.value if not ongoing else "activo",
            "inicio_utc": _iso(s),
            "fin_utc": "" if ongoing else _iso(e),
            "latitud": coarse(o.latitude), "longitud": coarse(o.longitude),
            "distrito": dist or "", "departamento": dep or "", "barrio": o.barrio or "",
        })

    life = timedelta(hours=settings.REPORT_AUTO_RESOLVE_HOURS)
    for r, dist, dep in (await db.execute(
        select(UserReport, *_district_of(UserReport.latitude, UserReport.longitude)).where(UserReport.created_at >= lo, UserReport.created_at < now)
        .order_by(UserReport.created_at)
    )).all():
        expiry = (r.last_confirmed_at or r.created_at) + life
        ended = r.resolved_at or (expiry if expiry <= now else None)
        rows.append({
            "tipo": r.kind,
            "estado": "cerrado" if ended else "activo",
            "inicio_utc": _iso(r.created_at),
            "fin_utc": _iso(ended),
            "latitud": coarse(r.latitude), "longitud": coarse(r.longitude),
            "distrito": dist or "", "departamento": dep or "", "barrio": r.barrio or "",
        })
    rows.sort(key=lambda x: x["inicio_utc"])
    return rows


DISTRICT_COLUMNS = ["id", "distrito", "departamento", "con_luz_1h", "con_luz_6h", "con_luz_24h",
                    "cortes_24h", "minutos_sin_luz_24h", "avisos_24h", "pocos_datos"]


async def district_rows(db: AsyncSession, now: datetime | None = None) -> list[dict]:
    """% del tiempo con luz de cada distrito en 1, 6 y 24 h."""
    now = now or ds.utcnow()
    by = {h: {d["id"]: d for d in await ds.all_stats(db, "district", h, now)} for h in (1, 6, 24)}
    out = []
    for d in by[24].values():
        out.append({
            "id": d["id"], "distrito": d["name"], "departamento": d["department"],
            "con_luz_1h": by[1].get(d["id"], {}).get("pct_powered"),
            "con_luz_6h": by[6].get(d["id"], {}).get("pct_powered"),
            "con_luz_24h": d["pct_powered"],
            "cortes_24h": d["outages"], "minutos_sin_luz_24h": d["outage_minutes"],
            "avisos_24h": d["reports"], "pocos_datos": d["low_data"],
        })
    out.sort(key=lambda r: (r["departamento"], r["distrito"]))
    return out


_FORMULA_START = ("=", "+", "-", "@", "\t", "\r")


def _cell(v):
    """Texto para una celda. Lo que escribe la gente (barrio, distrito) puede
    empezar con = o +, y Excel lo tomaría como fórmula: le ponemos un apóstrofo."""
    if v is True:
        return "si"
    if v is False:
        return "no"
    if v is None:
        return ""
    if isinstance(v, str) and v.startswith(_FORMULA_START):
        return "'" + v
    return v


def to_csv(columns: list[str], rows: list[dict]) -> bytes:
    buf = io.StringIO()
    # BOM: Excel abre bien los acentos.
    buf.write("﻿")
    w = csv.DictWriter(buf, fieldnames=columns, lineterminator="\n")
    w.writeheader()
    for r in rows:
        w.writerow({k: _cell(v) for k, v in r.items()})
    return buf.getvalue().encode()


async def districts_geojson(db: AsyncSession, now: datetime | None = None) -> bytes:
    """Bordes simplificados con los números de district_rows en las propiedades."""
    rows = {r["id"]: r for r in await district_rows(db, now)}
    features = []
    for aid, geo in (await db.execute(
        select(District.id, func.ST_AsGeoJSON(District.geom_simple, 4)).order_by(District.id)
    )).all():
        props = rows.get(aid)
        if props is None or geo is None:
            continue
        features.append({"type": "Feature", "id": aid, "properties": props, "geometry": json.loads(geo)})
    return json.dumps({
        "type": "FeatureCollection",
        "attribution": "LuzAlerts; bordes © OpenStreetMap (ODbL) e INE",
        "features": features,
    }, separators=(",", ":"), ensure_ascii=False).encode()
