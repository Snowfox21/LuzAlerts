"""Luz por distrito: cuánto tiempo hubo luz, cortes, reportes y lo que pasa ahora.

Reglas en docs/design/distritos.md. Resumen:

- Un corte es un punto, así que el distrito "está sin luz" mientras dura
  algún corte que cae dentro de su borde. % con luz = 100 × (1 − unión de
  esos intervalos / ventana).
- Intervalo de un corte: empieza en scheduled_start (hora local de Paraguay,
  se pasa a UTC) o, si no tiene, en created_at. Termina en el primero de
  resolved_at, scheduled_end (pasado a UTC) y ahora.
- La app ve solo 1, 3, 6, 12 y 24 horas. Eso se calcula al momento de los
  datos crudos (que se guardan 30 días). La historia por hora se guarda para
  siempre en district_hourly_stats (write_hourly_stats, la corre el scraper).
"""
from __future__ import annotations

import time
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, delete, func, literal, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.hazards import visible_hazard_clause
from app.models import (
    Department, District, DistrictHourlyStat, DistrictStatsRun,
    HazardReport, Outage, OutageSource, OutageStatus, UserReport,
)
from app.report_lifecycle import active_report_clause

# Paraguay está en UTC-3 todo el año desde octubre de 2024; scheduled_* se
# guardan en hora local sin zona (ver scraper/processor.py).
PARAGUAY_OFFSET = timedelta(hours=3)

# Ventanas que muestra la app → (cantidad de barras, minutos por barra).
PERIODS: dict[int, tuple[int, int]] = {
    1: (12, 5),
    3: (12, 15),
    6: (12, 30),
    12: (12, 60),
    24: (24, 60),
}

# Cuántos días hacia atrás rellena la historia por hora si nunca corrió
# (más atrás no hay datos crudos: cleanup_old_data borra a los 30 días).
BACKFILL_DAYS = 30
# Horas que se vuelven a escribir en cada corrida, por datos que llegan tarde
# (el scrapeo de ANDE corre cada POLL_INTERVAL_MINUTES, 240 en prod).
REWRITE_HOURS = 6


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


# --- Intervalos -------------------------------------------------------------

def _start_expr():
    return func.coalesce(Outage.scheduled_start + PARAGUAY_OFFSET, Outage.created_at)


def _end_expr(now: datetime):
    """Fin del corte en SQL (naive UTC)."""
    return func.least(
        func.coalesce(Outage.resolved_at, literal(now)),
        func.coalesce(Outage.scheduled_end + PARAGUAY_OFFSET, literal(now)),
        literal(now),
    )


@dataclass
class Interval:
    outage_id: int
    start: datetime
    end: datetime
    barrio: str | None
    finished: bool  # ya terminó (sirve para la duración promedio)


def union_minutes(spans: list[tuple[datetime, datetime]], lo: datetime, hi: datetime) -> float:
    """Minutos cubiertos por la unión de los intervalos, recortados a [lo, hi)."""
    clipped = sorted((max(s, lo), min(e, hi)) for s, e in spans if e > lo and s < hi)
    total = 0.0
    cur_s = cur_e = None
    for s, e in clipped:
        if e <= s:
            continue
        if cur_e is None or s > cur_e:
            if cur_e is not None:
                total += (cur_e - cur_s).total_seconds()
            cur_s, cur_e = s, e
        else:
            cur_e = max(cur_e, e)
    if cur_e is not None:
        total += (cur_e - cur_s).total_seconds()
    return total / 60


def pct_powered(outage_minutes: float, window_minutes: float) -> float:
    """% del tiempo con luz: entero, o con un decimal entre 99 y 100 (99,6 %)."""
    if window_minutes <= 0:
        return 100.0
    pct = max(0.0, min(100.0, 100 * (1 - outage_minutes / window_minutes)))
    if 99 <= pct < 100:
        # Nunca redondear a 100 si hubo un corte: 99,96 → 99,9.
        return min(99.9, round(pct, 1))
    return float(round(pct))


async def _intervals_by_area(
    db: AsyncSession, area_model, lo: datetime, hi: datetime, now: datetime,
    area_id: int | None = None,
) -> dict[int, list[Interval]]:
    """Cortes que tocan [lo, hi), agrupados por distrito o departamento."""
    start = _start_expr()
    end = _end_expr(now)
    q = (
        select(area_model.id, Outage.id, start, end, Outage.barrio, Outage.resolved_at,
               Outage.scheduled_end + PARAGUAY_OFFSET)
        .join(area_model, func.ST_Contains(area_model.geom, Outage.location))
        # Solo cortes de la ANDE: las noticias (source=twitter) no tienen fin y
        # dejarían el distrito en 0 % hasta que se borren.
        .where(Outage.source == OutageSource.ande_official, Outage.location.isnot(None), start < hi, end > lo)
    )
    if area_id is not None:
        q = q.where(area_model.id == area_id)
    out: dict[int, list[Interval]] = defaultdict(list)
    for aid, oid, s, e, barrio, resolved_at, sched_end in (await db.execute(q)).all():
        if e <= s:
            continue
        finished = resolved_at is not None or (sched_end is not None and sched_end <= now)
        out[aid].append(Interval(oid, s, e, barrio, finished))
    return out


# --- Lo que se ve en la app -------------------------------------------------

def _window(hours: int, now: datetime) -> tuple[datetime, datetime]:
    return now - timedelta(hours=hours), now


def _point_geom(lat_col, lon_col):
    return func.ST_SetSRID(func.ST_MakePoint(lon_col, lat_col), 4326)


async def district_at(db: AsyncSession, lat: float, lon: float):
    """Distrito que contiene el punto, con su departamento. None si cae afuera."""
    pt = _point_geom(literal(lat), literal(lon))
    row = (await db.execute(
        select(District, Department)
        .join(Department, Department.id == District.department_id)
        .where(func.ST_Contains(District.geom, pt))
        # Si dos bordes se pisan (datos de fuentes distintas), gana OSM.
        .order_by((District.source == "osm").desc(), District.id)
        .limit(1)
    )).first()
    return row


async def district_stats(db: AsyncSession, district: District, hours: int,
                         now: datetime | None = None) -> dict:
    now = now or utcnow()
    lo, hi = _window(hours, now)
    window_min = hours * 60
    intervals = (await _intervals_by_area(db, District, lo, hi, now, district.id)).get(district.id, [])
    spans = [(i.start, i.end) for i in intervals]
    outage_min = union_minutes(spans, lo, hi)

    finished = [i for i in intervals if i.finished]
    avg = (sum((i.end - i.start).total_seconds() for i in finished) / 60 / len(finished)) if finished else None

    n_buckets, bucket_min = PERIODS[hours]
    first = hi - timedelta(minutes=n_buckets * bucket_min)
    buckets = []
    for k in range(n_buckets):
        b_lo = first + timedelta(minutes=k * bucket_min)
        b_hi = b_lo + timedelta(minutes=bucket_min)
        buckets.append({"start": b_lo, "outage_minutes": round(union_minutes(spans, b_lo, b_hi), 1)})

    # Barrios con más cortes (los que trae ANDE): cantidad y minutos.
    by_barrio: dict[str, list] = defaultdict(list)
    for i in intervals:
        if i.barrio and i.barrio.strip():
            by_barrio[i.barrio.strip()].append((i.start, i.end))
    ranked = sorted(
        ((name, len(sp), union_minutes(sp, lo, hi)) for name, sp in by_barrio.items()),
        key=lambda r: (-r[1], -r[2], r[0]),
    )
    top_barrios = [{"name": n, "outages": c, "outage_minutes": round(m)} for n, c, m in ranked[:3]]

    # Lo bueno del período (docs/design/buenas-noticias.md): barrios donde se
    # cerró un corte y cuánto mejoró frente al período anterior del mismo largo.
    restored: list[str] = []
    for i in sorted((i for i in intervals if i.finished and i.barrio and i.barrio.strip()),
                    key=lambda i: i.end, reverse=True):
        name = i.barrio.strip()
        if name not in restored:
            restored.append(name)
    prev_lo = lo - timedelta(hours=hours)
    prev = (await _intervals_by_area(db, District, prev_lo, lo, now, district.id)).get(district.id, [])
    prev_pct = pct_powered(union_minutes([(i.start, i.end) for i in prev], prev_lo, lo), window_min)

    rep_rows = (await db.execute(
        select(UserReport.kind, func.count())
        .select_from(UserReport)
        .join(District, func.ST_Contains(District.geom, UserReport.location))
        .where(District.id == district.id,
               UserReport.created_at >= lo, UserReport.created_at < hi)
        .group_by(UserReport.kind)
    )).all()
    reps = dict(rep_rows)

    return {
        "hours": hours,
        "pct_powered": pct_powered(outage_min, window_min),
        "outages": len(intervals),
        "outage_minutes": round(outage_min),
        "avg_outage_minutes": round(avg) if avg is not None else None,
        "reports_hay_luz": int(reps.get("hay_luz", 0)),
        "reports_sin_luz": int(reps.get("sin_luz", 0)),
        "now": await now_counts(db, district.id, now),
        "buckets": buckets,
        "top_barrios": top_barrios,
        "good": {
            "restored_barrios": restored[:3],
            "pct_change": round(pct_powered(outage_min, window_min) - prev_pct, 1),
        },
    }


async def now_counts(db: AsyncSession, district_id: int, now: datetime) -> dict:
    """Lo que pasa ahora dentro del borde: cortes, programados, vecinos sin luz, averías."""
    in_d = District.id == district_id
    start = _start_expr()
    end = _end_expr(now)
    q_out = (
        select(
            func.count().filter(and_(Outage.status != OutageStatus.resolved, start <= now, end >= now)),
            func.count().filter(and_(Outage.status == OutageStatus.planned, start > now)),
        )
        .select_from(Outage)
        .join(District, func.ST_Contains(District.geom, Outage.location))
        .where(in_d, Outage.source == OutageSource.ande_official, Outage.location.isnot(None))
    )
    active, planned = (await db.execute(q_out)).one()
    reports = (await db.execute(
        select(func.count()).select_from(UserReport)
        .join(District, func.ST_Contains(District.geom, UserReport.location))
        .where(in_d, UserReport.kind == "sin_luz", active_report_clause(now))
    )).scalar_one()
    hazards = (await db.execute(
        select(func.count()).select_from(HazardReport)
        .join(District, func.ST_Contains(
            District.geom, _point_geom(HazardReport.latitude, HazardReport.longitude)))
        .where(in_d, HazardReport.kind == "point", visible_hazard_clause(now))
    )).scalar_one()
    return {"active": int(active), "planned": int(planned),
            "reports": int(reports), "hazards": int(hazards)}


# Ranking y capa: % de todos los distritos (o departamentos). Se cachea 5 min.
_ALL_CACHE: dict[tuple[str, int], tuple[float, list[dict]]] = {}
ALL_CACHE_SECONDS = 300


# Menos avisos de vecinos que esto, y ningún corte de ANDE → «pocos datos».
LOW_DATA_REPORTS = 3


async def all_stats(db: AsyncSession, level: str, hours: int,
                    now: datetime | None = None, use_cache: bool = True) -> list[dict]:
    key = (level, hours)
    if use_cache and key in _ALL_CACHE and time.monotonic() - _ALL_CACHE[key][0] < ALL_CACHE_SECONDS:
        return _ALL_CACHE[key][1]
    now = now or utcnow()
    lo, hi = _window(hours, now)
    model = District if level == "district" else Department
    intervals = await _intervals_by_area(db, model, lo, hi, now)
    if level == "district":
        rows = (await db.execute(
            select(District.id, District.name, Department.id, Department.name)
            .join(Department, Department.id == District.department_id)
        )).all()
    else:
        rows = (await db.execute(select(Department.id, Department.name, Department.id, Department.name))).all()
    # Avisos de vecinos (sin luz y hay luz) por zona en la ventana.
    report_counts = dict((await db.execute(
        select(model.id, func.count())
        .select_from(UserReport)
        .join(model, func.ST_Contains(model.geom, UserReport.location))
        .where(UserReport.created_at >= lo, UserReport.created_at < hi)
        .group_by(model.id)
    )).all())
    out = []
    for aid, name, dep_id, dep_name in rows:
        iv = intervals.get(aid, [])
        minutes = union_minutes([(i.start, i.end) for i in iv], lo, hi)
        reports = int(report_counts.get(aid, 0))
        out.append({
            "id": aid, "name": name, "department_id": dep_id, "department": dep_name,
            "pct_powered": pct_powered(minutes, hours * 60),
            "outages": len(iv), "outage_minutes": round(minutes),
            "reports": reports,
            # Sin cortes de ANDE y con menos de LOW_DATA_REPORTS avisos, el 100 %
            # no dice nada: la app lo pinta gris («pocos datos», frescura.md).
            "low_data": len(iv) == 0 and reports < LOW_DATA_REPORTS,
        })
    out.sort(key=lambda r: (-r["pct_powered"], r["outages"], r["name"]))
    _ALL_CACHE[key] = (time.monotonic(), out)
    return out


def clear_cache() -> None:
    _ALL_CACHE.clear()


# --- Historia por hora (se guarda para siempre) ------------------------------

def _floor_hour(dt: datetime) -> datetime:
    return dt.replace(minute=0, second=0, microsecond=0)


async def write_hourly_stats(db: AsyncSession, now: datetime | None = None) -> int:
    """Escribe district_hourly_stats para las horas completas que faltan.

    Rellena desde la última hora escrita (o hasta BACKFILL_DAYS atrás) y
    reescribe las últimas REWRITE_HOURS por si llegaron datos tarde. Solo
    guarda filas donde pasó algo. Devuelve cuántas filas escribió.
    """
    now = now or utcnow()
    current = _floor_hour(now)  # la hora en curso no está completa
    run = await db.get(DistrictStatsRun, 1)
    oldest = current - timedelta(days=BACKFILL_DAYS)
    if run is None:
        lo = oldest
    else:
        lo = max(oldest, run.last_hour + timedelta(hours=1) - timedelta(hours=REWRITE_HOURS))
    hi = current
    if lo >= hi:
        return 0

    rows: dict[tuple[int, datetime], dict] = defaultdict(
        lambda: {"outage_minutes": 0.0, "outages_started": 0, "reports_hay_luz": 0, "reports_sin_luz": 0})

    # Ojo: el fin de un corte se toma a "hi", no a "now", para no contar
    # minutos de la hora en curso.
    intervals = await _intervals_by_area(db, District, lo, hi, now)
    for did, iv in intervals.items():
        spans = [(i.start, i.end) for i in iv]
        h = _floor_hour(max(lo, min(i.start for i in iv)))
        last = min(hi, max(i.end for i in iv))
        while h < last:
            m = union_minutes(spans, h, h + timedelta(hours=1))
            if m > 0:
                rows[(did, h)]["outage_minutes"] = round(m, 2)
            h += timedelta(hours=1)
        for i in iv:
            if lo <= i.start < hi:
                rows[(did, _floor_hour(i.start))]["outages_started"] += 1

    hour_col = func.date_trunc("hour", UserReport.created_at)
    rep = (await db.execute(
        select(District.id, hour_col, UserReport.kind, func.count())
        .join(District, func.ST_Contains(District.geom, UserReport.location))
        .where(UserReport.created_at >= lo, UserReport.created_at < hi)
        .group_by(District.id, hour_col, UserReport.kind)
    )).all()
    for did, h, kind, n in rep:
        if kind in ("hay_luz", "sin_luz"):
            rows[(did, h)][f"reports_{kind}"] += int(n)

    await db.execute(delete(DistrictHourlyStat).where(
        DistrictHourlyStat.hour >= lo, DistrictHourlyStat.hour < hi))
    values = [{"district_id": did, "hour": h, **v} for (did, h), v in rows.items()
              if v["outage_minutes"] or v["outages_started"] or v["reports_hay_luz"] or v["reports_sin_luz"]]
    for k in range(0, len(values), 1000):
        await db.execute(pg_insert(DistrictHourlyStat).values(values[k:k + 1000]))

    last_hour = hi - timedelta(hours=1)
    stmt = pg_insert(DistrictStatsRun).values(id=1, last_hour=last_hour)
    await db.execute(stmt.on_conflict_do_update(index_elements=["id"], set_={"last_hour": last_hour}))
    await db.commit()
    return len(values)


async def has_districts(db: AsyncSession) -> bool:
    return (await db.execute(select(func.count()).select_from(District))).scalar_one() > 0

