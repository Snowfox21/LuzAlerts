"""Modo temporal: «volvió la luz» de medios y reportes «hay luz» (docs/design/modo-temporal.md)."""
from datetime import datetime, timedelta

import pytest
from sqlalchemy import delete, select, update

import app.database as database
from app.models import HazardReport, HazardStatus, User, UserReport
from media_hazards import restored_places, save_media_hazards
from tests.conftest import TestingSessionLocal

NOW = datetime.utcnow().replace(microsecond=0)

CENTERS = {
    "Asunción, Paraguay": (-25.2820, -57.6350),
    "Luque, Paraguay": (-25.2700, -57.4870),
    "barrio Sajonia, Asunción, Paraguay": (-25.2900, -57.6600),
    "barrio Barrio Obrero, Asunción, Paraguay": (-25.3050, -57.6250),
}


async def fake_geocode(address, country=None):
    lat, lon = CENTERS.get(address, (None, None))
    return {"lat": lat, "lon": lon, "display_name": address, "barrio": None}


def _item(title, summary="", outlet="ABC Color", hours_ago=1, link=None):
    return {"title": f"[{outlet}] {title}", "raw": summary, "text": f"{title}. {summary}", "outlet": outlet,
            "link": link or f"https://example.py/t/{abs(hash(title + outlet))}", "published": NOW - timedelta(hours=hours_ago)}


STORM = _item("Temporal deja sin luz a miles de usuarios de la ANDE en Asunción y Luque", outlet="RDN", hours_ago=3)
BARRIOS_BACK = _item("ANDE repuso el servicio en Sajonia y Barrio Obrero, pero Tacumbú sigue sin luz")
LUQUE_BACK = _item("En Luque la ANDE ya restableció el 95 % del servicio", outlet="Hoy")


@pytest.fixture(autouse=True)
async def _clean(monkeypatch):
    monkeypatch.setattr(database, "AsyncSessionLocal", TestingSessionLocal)
    async with TestingSessionLocal() as s:
        await s.execute(delete(HazardReport).where(HazardReport.source == "media"))
        await s.commit()
    yield


def test_restored_places():
    assert restored_places("ANDE repuso el servicio en Sajonia y Barrio Obrero, pero Tacumbú sigue sin luz.") == (["Sajonia", "Barrio Obrero"], [])
    assert restored_places("Sajonia y Villa Morra ya tienen luz tras el temporal.") == (["Sajonia", "Villa Morra"], [])
    assert restored_places("En Luque la ANDE ya restableció el 95 % del servicio.") == ([], ["Luque"])
    # Sin decir qué servicio, no alcanza (podría ser el agua).
    assert restored_places("En Luque ya se restableció el 95 % del servicio.") == ([], [])
    assert restored_places("Aún no se restableció la energía en Recoleta.") == ([], [])
    assert restored_places("ANDE no restablece la totalidad del servicio en Luque.") == ([], [])
    assert restored_places("ANDE aún no repone el 100 % del servicio en Luque.") == ([], [])
    assert restored_places("Sajonia todavía no tiene luz.") == ([], [])
    assert restored_places("ANDE repone el 60 % en Asunción.") == ([], [])
    # Otro servicio y reposición parcial no son «volvió la luz».
    assert restored_places("ESSAP restableció la totalidad del servicio de agua potable en Luque.") == ([], [])
    assert restored_places("ANDE repone el 60 % del servicio en Sajonia.") == ([], [])
    assert restored_places("ANDE normalizó el 60 % del servicio en Luque.") == ([], [])
    # Cada ciudad con su propia afirmación.
    assert restored_places("ANDE normalizó el servicio en Luque y trabaja para restablecerlo en San Lorenzo.") == ([], ["Luque"])
    # Un barrio con «totalidad» no es la ciudad entera.
    assert restored_places("ANDE restableció la totalidad del servicio en el barrio San Pablo de San Lorenzo.") == ([], [])


async def _media(kind):
    async with TestingSessionLocal() as s:
        return (await s.execute(select(HazardReport).where(HazardReport.source == "media", HazardReport.kind == kind))).scalars().all()


async def test_no_green_without_storm():
    stats = await save_media_hazards([BARRIOS_BACK], geocode=fake_geocode, now=NOW)
    assert stats["created"] == 0
    assert await _media("power") == []


async def test_green_barrios_and_city_during_storm(client):
    await save_media_hazards([STORM], geocode=fake_geocode, now=NOW)
    assert {z.city for z in await _media("zone")} == {"Asunción", "Luque"}

    stats = await save_media_hazards([BARRIOS_BACK, LUQUE_BACK], geocode=fake_geocode, now=NOW)
    assert stats["created"] == 3
    greens = await _media("power")
    assert sorted((g.barrio or g.city, g.radius_m) for g in greens) == [("Barrio Obrero", 1200), ("Luque", 4500), ("Sajonia", 1200)]
    # Luque volvió casi entera: su zona roja se quita, la de Asunción sigue.
    reds = {z.city: z for z in await _media("zone")}
    assert reds["Luque"].status == HazardStatus.removed and reds["Luque"].reviewed_by == "auto:restored"
    assert reds["Asunción"].status == HazardStatus.published

    items = (await client.get("/hazards/")).json()
    kinds = sorted(h["kind"] for h in items if h["source"] == "media")
    assert kinds == ["power", "power", "power", "zone"]

    # Termina el temporal (la última zona roja quedó vieja): las verdes se van.
    async with TestingSessionLocal() as s:
        await s.execute(update(HazardReport).where(HazardReport.kind == "zone").values(
            published_at=NOW - timedelta(hours=30), refreshed_at=NOW - timedelta(hours=30)))
        await s.commit()
    items = (await client.get("/hazards/")).json()
    assert [h for h in items if h["source"] == "media"] == []


@pytest.fixture
def mock_geocoder(monkeypatch):
    async def fake_reverse_geocode(lat, lon):
        return {"barrio": "Sajonia", "street": "Tte. Fariña", "city": "Asunción"}
    monkeypatch.setattr("app.routers.reports.reverse_geocode", fake_reverse_geocode)


async def _new_report(client, suffix, kind="sin_luz", lat=-25.29, lon=-57.66):
    dev = f"device-temporal-{suffix}"
    await client.post("/users/", json={"device_id": dev})
    r = await client.post("/reports/", json={"device_id": dev, "latitude": lat, "longitude": lon, "kind": kind})
    assert r.status_code == 201, r.text
    return dev, r.json()


async def test_hay_luz_reports_are_separate(client, db, mock_geocoder):
    _, sin = await _new_report(client, "sin")
    _, hay = await _new_report(client, "hay", kind="hay_luz", lat=-25.2905, lon=-57.6605)
    assert hay["kind"] == "hay_luz" and hay["expires_at"]
    # Las versiones viejas piden /reports/ sin kind: no ven «hay luz».
    default_ids = [r["id"] for r in (await client.get("/reports/")).json()]
    assert sin["id"] in default_ids and hay["id"] not in default_ids
    hay_ids = [r["id"] for r in (await client.get("/reports/", params={"kind": "hay_luz"})).json()]
    assert hay_ids == [hay["id"]]
    assert {r["id"] for r in (await client.get("/reports/", params={"kind": "all"})).json()} >= {sin["id"], hay["id"]}


async def test_expiry_12h_and_confirmations(client, db, mock_geocoder):
    dev, rep = await _new_report(client, "exp", lat=-25.31, lon=-57.70)
    rid = rep["id"]
    old = NOW - timedelta(hours=11)
    await db.execute(update(UserReport).where(UserReport.id == rid).values(created_at=old))
    await db.commit()

    # «Sigo sin luz» del autor renueva.
    r = await client.post(f"/reports/{rid}/still", json={"device_id": dev})
    assert r.status_code == 200 and r.json()["last_confirmed_at"]
    # Un vecino que reporta cerca también renueva.
    await db.execute(update(UserReport).where(UserReport.id == rid).values(last_confirmed_at=old))
    await db.commit()
    await _new_report(client, "exp2", lat=-25.3105, lon=-57.7005)
    db.expire_all()
    row = (await db.execute(select(UserReport).where(UserReport.id == rid))).scalar_one()
    assert row.last_confirmed_at > old

    # 12 h sin confirmar: ya no se lista.
    await db.execute(update(UserReport).where(UserReport.id == rid).values(last_confirmed_at=NOW - timedelta(hours=13)))
    await db.commit()
    assert rid not in [x["id"] for x in (await client.get("/reports/")).json()]
    assert (await client.post(f"/reports/{rid}/still", json={"device_id": dev})).status_code == 409


async def test_corroboration_from_far_does_not_renew(client, db, mock_geocoder):
    _, rep = await _new_report(client, "far", lat=-25.40, lon=-57.80)
    rid = rep["id"]
    old = NOW - timedelta(hours=11)
    await db.execute(update(UserReport).where(UserReport.id == rid).values(created_at=old, last_confirmed_at=None))
    await db.commit()
    dev2 = "device-temporal-far2"
    await client.post("/users/", json={"device_id": dev2})
    # Desde unos 30 km: confirma (su propio reporte), pero no renueva el otro.
    r = await client.post(f"/reports/{rid}/corroborate", json={"device_id": dev2, "latitude": -25.20, "longitude": -57.60})
    assert r.status_code in (200, 201), r.text
    db.expire_all()
    row = (await db.execute(select(UserReport).where(UserReport.id == rid))).scalar_one()
    assert row.last_confirmed_at is None


async def test_mixed_article_keeps_outage_and_reoutage_after_restore(client):
    from media_hazards import candidates_from_items
    mixed = _item("ANDE normalizó el servicio en Luque, pero San Lorenzo sigue sin luz por el temporal")
    kinds = sorted((c["kind"], c["city"]) for c in candidates_from_items([mixed], now=NOW))
    assert kinds == [("power", "Luque"), ("zone", "San Lorenzo")]

    # Luque: temporal, vuelve la luz (zona roja quitada), y se vuelve a cortar.
    await save_media_hazards([STORM], geocode=fake_geocode, now=NOW)
    await save_media_hazards([LUQUE_BACK], geocode=fake_geocode, now=NOW)
    again = _item("Nuevo temporal deja sin luz a miles de usuarios de la ANDE en Luque", outlet="ABC Color", hours_ago=0)
    stats = await save_media_hazards([again], geocode=fake_geocode, now=NOW)
    assert stats["created"] == 1
    live = [z for z in await _media("zone") if z.status == HazardStatus.published and z.city == "Luque"]
    assert len(live) == 1
    # Y la verde vieja de Luque se fue: no quedan rojo y verde a la vez.
    assert [g for g in await _media("power") if g.city == "Luque" and g.status == HazardStatus.published] == []


async def test_restoration_respects_order(client):
    # Corte en Luque a las -3 h; reposición vieja (-5 h) llega después: no lo pisa.
    await save_media_hazards([STORM], geocode=fake_geocode, now=NOW)
    old_back = _item("En Luque la ANDE ya restableció el 95 % del servicio", outlet="ADN", hours_ago=5)
    stats = await save_media_hazards([old_back], geocode=fake_geocode, now=NOW)
    assert stats["created"] == 0
    assert [z.status for z in await _media("zone") if z.city == "Luque"] == [HazardStatus.published]

    # Repuesto (-1 h), cortado otra vez (-0,5 h) y repuesto de nuevo (ahora): la roja nueva se quita.
    await save_media_hazards([LUQUE_BACK], geocode=fake_geocode, now=NOW)
    cut = _item("Otro temporal deja sin luz a miles de usuarios de la ANDE en Luque", outlet="Unicanal", hours_ago=0.5)
    await save_media_hazards([cut], geocode=fake_geocode, now=NOW)
    back2 = _item("En Luque la ANDE normalizó el servicio otra vez", outlet="IP", hours_ago=0)
    await save_media_hazards([back2], geocode=fake_geocode, now=NOW)
    assert [z for z in await _media("zone") if z.city == "Luque" and z.status == HazardStatus.published] == []


async def test_storm_and_restoration_in_same_run(client):
    # Primera corrida del temporal: trae el corte (-3 h) y la reposición de Luque (-1 h).
    stats = await save_media_hazards([LUQUE_BACK, STORM], geocode=fake_geocode, now=NOW)
    assert [g.city for g in await _media("power")] == ["Luque"]
    assert [z.status for z in await _media("zone") if z.city == "Luque"] == [HazardStatus.removed]


async def test_hay_luz_has_no_share_page(client, db, mock_geocoder):
    _, hay = await _new_report(client, "share", kind="hay_luz", lat=-25.33, lon=-57.72)
    assert (await client.get(f"/r/{hay['share_code']}")).status_code == 404


async def test_city_green_not_merged_into_barrio_green(client):
    CENTERS["barrio Catedral, Asunción, Paraguay"] = (-25.2830, -57.6340)  # a metros del centro
    await save_media_hazards([STORM], geocode=fake_geocode, now=NOW)
    await save_media_hazards([_item("ANDE repuso el servicio en Catedral", hours_ago=2)], geocode=fake_geocode, now=NOW)
    await save_media_hazards([_item("En Asunción la ANDE ya normalizó el servicio", outlet="Hoy", hours_ago=1)], geocode=fake_geocode, now=NOW)
    scopes = sorted((g.barrio or "-", g.radius_m) for g in await _media("power"))
    assert scopes == [("-", 6000), ("Catedral", 1200)]


async def test_corroborating_expired_report_does_not_revive(client, db, mock_geocoder):
    _, rep = await _new_report(client, "rev", lat=-25.45, lon=-57.85)
    rid = rep["id"]
    await db.execute(update(UserReport).where(UserReport.id == rid).values(created_at=NOW - timedelta(hours=13), last_confirmed_at=None))
    await db.commit()
    dev2 = "device-temporal-rev2"
    await client.post("/users/", json={"device_id": dev2})
    await client.post(f"/reports/{rid}/corroborate", json={"device_id": dev2, "latitude": -25.4501, "longitude": -57.8501})
    db.expire_all()
    row = (await db.execute(select(UserReport).where(UserReport.id == rid))).scalar_one()
    assert row.last_confirmed_at is None


async def test_events_feed_and_share_skip_hay_luz(client, db, mock_geocoder):
    _, hay = await _new_report(client, "feed", kind="hay_luz", lat=-25.36, lon=-57.74)
    ids = [e["id"] for e in (await client.get("/events.json")).json()["events"]]
    assert f"report-{hay['id']}" not in ids
    assert (await client.get(f"/reports/by-code/{hay['share_code']}")).status_code == 404


def test_restoration_article_keeps_point_hazard():
    from media_hazards import candidates_from_items
    CENTERS_TXT = _item("ANDE normalizó el servicio en Luque. Un poste caído en la calle España de Luque sigue siendo un peligro.")
    got = sorted((c["kind"], c.get("category"), c.get("street")) for c in candidates_from_items([CENTERS_TXT], now=NOW))
    assert ("point", "poste", "España") in got
    assert ("power", "otra", None) in got


async def test_neighbouring_barrios_get_their_own_circles(client):
    CENTERS["barrio Tacumbú, Asunción, Paraguay"] = (-25.3080, -57.6260)  # a ~350 m de Barrio Obrero
    await save_media_hazards([STORM], geocode=fake_geocode, now=NOW)
    await save_media_hazards([_item("ANDE repuso el servicio en Barrio Obrero y Tacumbú")], geocode=fake_geocode, now=NOW)
    assert sorted(g.barrio for g in await _media("power")) == ["Barrio Obrero", "Tacumbú"]
