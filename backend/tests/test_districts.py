"""Luz por distrito (docs/design/distritos.md).

Los distritos de prueba son cuadrados lejos de Paraguay (lat/lon 10–12),
así los cortes de otros tests no caen adentro.
"""
from datetime import datetime, timedelta, timezone

import pytest
import pytest_asyncio
from geoalchemy2 import WKTElement
from sqlalchemy import select, text

from app import districts as ds
from app.districts_import import Feature, ImportAborted, clean_department, clean_district, load, parse_overpass
from app.models import District, DistrictHourlyStat, Outage, OutageSource, OutageStatus, UserReport
from app.routers.districts import clear_geo_cache


def square(x0, y0, x1, y1):
    return {"type": "Polygon", "coordinates": [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]}


def utcnow():
    return datetime.now(timezone.utc).replace(tzinfo=None)


@pytest_asyncio.fixture
async def districts(db):
    """Testland (dos distritos: Oeste y Este) y Capitalia (sin distritos adentro)."""
    for t in ("district_hourly_stats", "district_stats_runs", "districts", "departments"):
        await db.execute(text(f"DELETE FROM {t}"))
    await db.execute(text(
        "DELETE FROM outages WHERE ST_X(location) BETWEEN 9 AND 22 AND ST_Y(location) BETWEEN 9 AND 22"))
    await db.execute(text(
        "DELETE FROM user_reports WHERE longitude BETWEEN 9 AND 22 AND latitude BETWEEN 9 AND 22"))
    await db.commit()
    deps = [
        Feature("Departamento de Testland", "t:1", square(10, 10, 12, 12)),
        Feature("Capitalia", "t:2", square(20, 20, 21, 21)),
    ]
    deps = [Feature(clean_department(f.name), f.source_id, f.geojson) for f in deps]
    dists = [
        Feature("Oeste", "t:3", square(10, 10, 11, 12)),
        Feature("Distrito de Este", "t:4", square(11, 10, 12, 12)),
    ]
    dists = [Feature(clean_district(f.name), f.source_id, f.geojson) for f in dists]
    counts = await load(db, deps, dists, "dgeec")
    ds.clear_cache()
    clear_geo_cache()
    rows = (await db.execute(select(District))).scalars().all()
    yield counts, {d.name: d for d in rows}
    ds.clear_cache()
    clear_geo_cache()


def outage(lon, lat, **kw):
    kw.setdefault("source", OutageSource.ande_official)
    kw.setdefault("status", OutageStatus.active)
    kw.setdefault("title", "Corte de prueba")
    return Outage(location=WKTElement(f"POINT({lon} {lat})", srid=4326), latitude=lat, longitude=lon, **kw)


def test_union_and_pct():
    t = datetime(2026, 12, 1, 12)
    spans = [(t, t + timedelta(hours=2)), (t + timedelta(hours=1), t + timedelta(hours=3))]
    assert ds.union_minutes(spans, t - timedelta(hours=1), t + timedelta(hours=10)) == 180
    assert ds.union_minutes(spans, t + timedelta(minutes=30), t + timedelta(minutes=90)) == 60
    assert ds.union_minutes([], t, t + timedelta(hours=1)) == 0
    assert ds.pct_powered(0, 1440) == 100
    assert ds.pct_powered(180, 1440) == 88  # 87,5 → 88
    assert ds.pct_powered(5, 1440) == 99.7
    assert ds.pct_powered(0.5, 1440) == 99.9  # nunca 100 si hubo corte
    assert ds.pct_powered(60, 60) == 0


def test_name_cleaning():
    assert clean_department("Departamento Central") == "Central"
    assert clean_department("Departamento de Alto Paraná") == "Alto Paraná"
    assert clean_department("Departamento del Guairá") == "Guairá"
    assert clean_district("Distrito de Luque") == "Luque"
    assert clean_district("Capiatá") == "Capiatá"


@pytest.mark.asyncio
async def test_import_assigns_departments_and_adds_capital(districts):
    counts, by_name = districts
    assert counts["departments"] == 2
    # Capitalia no tiene distritos adentro: se agrega como distrito.
    assert set(by_name) == {"Oeste", "Este", "Capitalia"}
    assert counts["districts"] == 3


@pytest.mark.asyncio
async def test_reimport_keeps_ids_and_history(db, districts):
    _, by_name = districts
    oeste_id = by_name["Oeste"].id
    db.add(DistrictHourlyStat(district_id=oeste_id, hour=datetime(2026, 1, 1, 10), outage_minutes=30))
    await db.commit()
    await load(db, [Feature("Testland", "t:1", square(10, 10, 12, 12))],
               [Feature("Oeste", "t:3", square(10, 10, 11, 12))], "dgeec")
    rows = (await db.execute(select(District).execution_options(populate_existing=True))).scalars().all()
    # Este y Capitalia ya no vienen: se borran. Oeste conserva id e historia.
    assert {d.name: d.id for d in rows} == {"Oeste": oeste_id}
    assert (await db.execute(select(DistrictHourlyStat).where(DistrictHourlyStat.district_id == oeste_id))).scalar_one()


@pytest.mark.asyncio
async def test_import_fills_missing_districts_from_other_source(db, districts):
    counts = await load(
        db,
        [Feature("Testland", "t:1", square(10, 10, 12, 12))],
        [Feature("Oeste", "osm:r1", square(10, 10, 11, 12))],
        "osm",
        fill_dists=[Feature("Oeste DGEEC", "dgeec:1", square(10, 10, 11, 12)),
                    Feature("Este", "dgeec:2", square(11, 10, 12, 12))],
    )
    rows = dict((await db.execute(select(District.name, District.source))).all())
    assert rows == {"Oeste": "osm", "Este": "dgeec"}
    assert counts["filled_from_other_source"] == 1


@pytest.mark.asyncio
async def test_import_keeps_filled_districts_when_fill_source_fails(db, districts):
    # La primera carga trae Este de la fuente de relleno, con historia.
    await load(db, [Feature("Testland", "t:1", square(10, 10, 12, 12))],
               [Feature("Oeste", "osm:r1", square(10, 10, 11, 12))], "osm",
               fill_dists=[Feature("Este", "dgeec:2", square(11, 10, 12, 12))])
    este_id = (await db.execute(select(District.id).where(District.name == "Este"))).scalar_one()
    db.add(DistrictHourlyStat(district_id=este_id, hour=datetime(2026, 1, 1, 10), outage_minutes=30))
    await db.commit()
    # Se vuelve a importar y la fuente de relleno no responde: no se toca nada.
    with pytest.raises(ImportAborted):
        await load(db, [Feature("Testland", "t:1", square(10, 10, 12, 12))],
                   [Feature("Oeste", "osm:r1", square(10, 10, 11, 12))], "osm", fill_failed=True)
    await db.rollback()
    rows = dict((await db.execute(select(District.name, District.source))).all())
    assert rows == {"Oeste": "osm", "Este": "dgeec"}
    assert (await db.execute(select(DistrictHourlyStat).where(DistrictHourlyStat.district_id == este_id))).scalar_one()


@pytest.mark.asyncio
async def test_overpass_relation_with_hole(db, districts):
    def way(*pts):
        return {"type": "way", "role": "outer", "geometry": [{"lon": x, "lat": y} for x, y in pts]}
    data = {"elements": [
        {"type": "relation", "id": 1, "tags": {"name": "Departamento Testland", "admin_level": "4"},
         "members": [way((10, 10), (12, 10), (12, 12)), way((12, 12), (10, 12), (10, 10))]},
        {"type": "relation", "id": 2, "tags": {"name": "Distrito de Rosca", "admin_level": "8"},
         "members": [way((10, 10), (12, 10), (12, 12), (10, 12), (10, 10)),
                     {**way((10.5, 10.5), (11.5, 10.5), (11.5, 11.5), (10.5, 11.5), (10.5, 10.5)),
                      "role": "inner"}]},
        {"type": "relation", "id": 3, "tags": {"name": "Distrito de Centro", "admin_level": "8"},
         "members": [way((10.5, 10.5), (11.5, 10.5), (11.5, 11.5), (10.5, 11.5), (10.5, 10.5))]},
    ]}
    deps, dists = parse_overpass(data)
    assert [d.name for d in deps] == ["Testland"]
    assert sorted(d.name for d in dists) == ["Centro", "Rosca"]
    await load(db, deps, dists, "osm")
    # El punto del medio cae en Centro (el hueco de Rosca), no en los dos.
    row = await ds.district_at(db, 11, 11)
    assert row[0].name == "Centro"
    row = await ds.district_at(db, 10.2, 10.2)
    assert row[0].name == "Rosca"


@pytest.mark.asyncio
async def test_stats_endpoint(db, client, districts):
    _, by_name = districts
    now = utcnow()
    db.add_all([
        # 3 h atrás → 1 h 30 atrás: resuelto.
        outage(10.5, 11, created_at=now - timedelta(hours=3), resolved_at=now - timedelta(minutes=90),
               status=OutageStatus.resolved, barrio="Centro"),
        # Programado (hora local) desde hace 2 h hasta dentro de 1 h: sigue.
        outage(10.5, 11.2, created_at=now - timedelta(days=1),
               scheduled_start=now - timedelta(hours=2) - ds.PARAGUAY_OFFSET,
               scheduled_end=now + timedelta(hours=1) - ds.PARAGUAY_OFFSET, barrio="Centro"),
        # Programado para dentro de 2 h.
        outage(10.5, 11.4, status=OutageStatus.planned, created_at=now - timedelta(hours=1),
               scheduled_start=now + timedelta(hours=2) - ds.PARAGUAY_OFFSET,
               scheduled_end=now + timedelta(hours=4) - ds.PARAGUAY_OFFSET),
        # En el otro distrito, de hace 2 días: no cuenta en 24 h.
        outage(11.5, 11, created_at=now - timedelta(days=2), resolved_at=now - timedelta(days=2, hours=-1),
               status=OutageStatus.resolved),
        # Noticia de medios, activa y sin fin: no es de la ANDE, no cuenta.
        outage(10.6, 11, source=OutageSource.twitter, created_at=now - timedelta(hours=20), barrio="Centro"),
        outage(11.6, 11, source=OutageSource.twitter, created_at=now - timedelta(hours=20)),
    ])
    await db.commit()
    oeste = by_name["Oeste"].id

    r = await client.get(f"/districts/{oeste}/stats?hours=24")
    assert r.status_code == 200
    s = r.json()
    assert s["name"] == "Oeste" and s["department"]["name"] == "Testland"
    assert s["outage_minutes"] == 180  # unión de 3 h atrás a ahora
    assert s["pct_powered"] in (87, 88)  # 87,5 % (el corte abierto sigue sumando segundos)
    assert s["outages"] == 2
    assert s["avg_outage_minutes"] == 90
    assert s["now"] == {"active": 1, "planned": 1, "reports": 0, "hazards": 0}
    assert len(s["buckets"]) == 24 and s["buckets"][-1]["outage_minutes"] == 60
    assert s["top_barrios"] == [{"name": "Centro", "outages": 2, "outage_minutes": 180}]
    # Lo bueno (buenas-noticias.md): se cerró un corte en Centro; frente a las 24 h anteriores, empeoró.
    assert s["good"]["restored_barrios"] == ["Centro"]
    assert -13 <= s["good"]["pct_change"] <= -12

    s1 = (await client.get(f"/districts/{oeste}/stats?hours=1")).json()
    assert s1["pct_powered"] == 0 and len(s1["buckets"]) == 12

    assert (await client.get(f"/districts/{oeste}/stats?hours=2")).status_code == 422
    assert (await client.get("/districts/999999/stats?hours=24")).status_code == 404

    items = (await client.get("/districts/stats?hours=24")).json()["items"]
    assert [i["name"] for i in items][-1] == "Oeste"
    assert {i["name"]: i["pct_powered"] for i in items}["Este"] == 100
    deps = (await client.get("/districts/stats?hours=24&level=department")).json()["items"]
    assert {i["name"]: i["outages"] for i in deps}["Testland"] == 2
    assert (await client.get("/districts/stats?hours=24&level=barrio")).status_code == 422


@pytest.mark.asyncio
async def test_reports_counted_by_kind(db, client, districts, normal_user):
    _, by_name = districts
    for kind in ("sin_luz", "sin_luz", "hay_luz"):
        db.add(UserReport(user_id=normal_user.id, latitude=11, longitude=10.5, kind=kind,
                          location=WKTElement("POINT(10.5 11)", srid=4326)))
    await db.commit()
    s = (await client.get(f"/districts/{by_name['Oeste'].id}/stats?hours=3")).json()
    assert (s["reports_hay_luz"], s["reports_sin_luz"]) == (1, 2)
    assert s["now"]["reports"] == 2

    # Frescura (docs/design/frescura.md): Oeste tiene 3 avisos → hay datos; Este, ninguno.
    ds.clear_cache()
    items = {i["name"]: i for i in (await client.get("/districts/stats?hours=3")).json()["items"]}
    assert (items["Oeste"]["reports"], items["Oeste"]["low_data"]) == (3, False)
    assert (items["Este"]["reports"], items["Este"]["low_data"]) == (0, True)
    assert items["Este"]["pct_powered"] == 100


@pytest.mark.asyncio
async def test_at_and_geo(client, districts):
    r = await client.get("/districts/at?lat=11&lon=11.5")
    assert r.status_code == 200
    assert r.json()["name"] == "Este" and r.json()["department"]["name"] == "Testland"
    assert (await client.get("/districts/at?lat=-25&lon=-57")).status_code == 404

    r = await client.get("/districts/geo?level=district")
    assert r.status_code == 200
    body = r.json()
    assert body["type"] == "FeatureCollection" and len(body["features"]) == 3
    etag = r.headers["etag"]
    r2 = await client.get("/districts/geo?level=district", headers={"If-None-Match": etag})
    assert r2.status_code == 304
    r3 = await client.get("/districts/geo?level=department")
    assert {f["properties"]["name"] for f in r3.json()["features"]} == {"Testland", "Capitalia"}


@pytest.mark.asyncio
async def test_hourly_history(db, districts):
    _, by_name = districts
    t = utcnow().replace(minute=0, second=0, microsecond=0)
    db.add(outage(10.5, 11, created_at=t - timedelta(hours=3), resolved_at=t - timedelta(minutes=90),
                  status=OutageStatus.resolved))
    # Sigue abierto: la hora en curso no se escribe.
    db.add(outage(11.5, 11, created_at=t - timedelta(minutes=20)))
    await db.commit()

    async def rows():
        res = (await db.execute(
            select(DistrictHourlyStat.district_id, DistrictHourlyStat.hour,
                   DistrictHourlyStat.outage_minutes, DistrictHourlyStat.outages_started)
            .order_by(DistrictHourlyStat.district_id, DistrictHourlyStat.hour))).all()
        return [tuple(r) for r in res]

    await ds.write_hourly_stats(db, now=t + timedelta(minutes=10))
    oeste, este = by_name["Oeste"].id, by_name["Este"].id
    expected = [
        (oeste, t - timedelta(hours=3), 60.0, 1),
        (oeste, t - timedelta(hours=2), 30.0, 0),
        (este, t - timedelta(hours=1), 20.0, 1),
    ]
    assert await rows() == expected
    # Correrlo de nuevo no duplica.
    await ds.write_hourly_stats(db, now=t + timedelta(minutes=20))
    assert await rows() == expected
    # Una hora después se agrega la hora que faltaba, completa.
    await ds.write_hourly_stats(db, now=t + timedelta(hours=1, minutes=5))
    assert (este, t, 60.0, 0) in await rows()
