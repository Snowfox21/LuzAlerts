"""Averías y zonas afectadas de medios (docs/design/averia-fuente-externa.md)."""
from datetime import datetime, timedelta

import pytest
from sqlalchemy import delete, select

import app.database as database
from app.models import HazardReport
from media_hazards import candidates_from_items, classify, extract_cities, extract_place, is_mass_event, save_media_hazards
from tests.conftest import TestingSessionLocal

NOW = datetime(2026, 12, 9, 15, 0)

CENTERS = {
    "Asunción, Paraguay": (-25.2820, -57.6350),
    "Luque, Paraguay": (-25.2700, -57.4870),
    "Mcal. López y Brasilia, Asunción, Paraguay": (-25.2880, -57.5880),
    "Rca. Argentina, Asunción, Paraguay": (-25.3000, -57.5800),
    "Calle Inexistente, Luque, Paraguay": (-23.0, -56.0),  # en otra parte del país
}


async def fake_geocode(address, country=None):
    lat, lon = CENTERS.get(address, (None, None))
    return {"lat": lat, "lon": lon, "display_name": address, "barrio": None}


def _item(title, summary="", outlet="ABC Color", link=None, hours_ago=1):
    return {"title": f"[{outlet}] {title}", "raw": summary, "text": f"{title}. {summary}", "outlet": outlet,
            "link": link or f"https://example.py/{abs(hash(title + outlet))}", "published": NOW - timedelta(hours=hours_ago)}


STORM = _item("Temporal deja sin luz al 80 % de los clientes de la ANDE",
              "Hay cortes en Asunción y Central tras la tormenta.", outlet="RDN")
TREE = _item("Árbol cayó sobre los cables en Villa Morra",
             "Un lapacho cayó sobre el tendido eléctrico en la avenida Mcal. López y Brasilia, en Asunción.")


@pytest.fixture(autouse=True)
async def _clean(monkeypatch):
    # El scraper usa AsyncSessionLocal; en los tests, la base de prueba.
    monkeypatch.setattr(database, "AsyncSessionLocal", TestingSessionLocal)
    async with TestingSessionLocal() as s:
        await s.execute(delete(HazardReport).where(HazardReport.source == "media"))
        await s.commit()
    yield


def test_classify_and_place():
    assert classify("Un árbol cayó sobre los cables de media tensión") == "arbol_cables"
    assert classify("Explotó un transformador en Luque") == "chispas"
    assert classify("Poste caído bloquea la calle") == "poste"
    assert classify("Cables caídos en la vereda") == "cable"
    assert classify("Árbol caído bloquea la avenida") == "arbol_calle"
    assert classify("La ANDE anuncia cortes programados") is None

    assert is_mass_event("Temporal deja sin luz a miles de usuarios")
    assert not is_mass_event("Temporal en el Chaco: lluvias de 80 mm")  # sin impacto en la luz
    assert not is_mass_event("Temporal obliga a evacuar a miles de familias en Asunción")  # no habla de la luz
    assert is_mass_event("Tormenta: miles de usuarios de la ANDE sin servicio")

    assert extract_place("cayó en la avenida Mcal. López y Brasilia, en Asunción") == {"street": "Mcal. López y Brasilia", "barrio": None}
    assert extract_place("en el barrio San Vicente de Asunción") == {"street": None, "barrio": "San Vicente"}
    assert extract_place("cayó un árbol en Asunción") is None
    assert extract_cities("Cortes en Asunción y Central, también en Luque") == ["Asunción", "Luque"]
    assert extract_cities("Ocho muertes en la capital y Central") == ["Asunción"]
    assert extract_cities("Gran Asunción y la capital") == ["Asunción"]


def test_candidates():
    old = _item("Temporal deja sin luz a miles de usuarios en Luque", hours_ago=30)
    only_city = _item("Árbol cayó sobre los cables en Luque", "Un árbol cayó sobre el cableado en Luque.")
    cands = candidates_from_items([STORM, TREE, old, only_city], now=NOW)
    kinds = [(c["kind"], c["city"]) for c in cands]
    assert ("zone", "Asunción") in kinds          # Central es departamento: no cuenta
    assert ("point", "Asunción") in kinds
    assert len(cands) == 2                         # la vieja y la que solo tiene ciudad, no


async def test_save_creates_and_dedups(client):
    stats = await save_media_hazards([STORM, TREE], geocode=fake_geocode, now=NOW)
    assert stats["created"] == 2

    async with TestingSessionLocal() as s:
        rows = (await s.execute(select(HazardReport).where(HazardReport.source == "media"))).scalars().all()
    zone = next(r for r in rows if r.kind == "zone")
    point = next(r for r in rows if r.kind == "point")
    assert zone.radius_m == 6000 and zone.city == "Asunción"
    assert point.category.value == "arbol_cables" and point.street == "Mcal. López y Brasilia"
    assert point.user_id is None and point.photo_public is None

    # La misma nota otra vez: nada cambia. Otra nota del mismo temporal: suma la fuente.
    again = await save_media_hazards([STORM, TREE], geocode=fake_geocode, now=NOW)
    assert again["created"] == 0 and again["refreshed"] == 0
    other = _item("Tormenta: miles de usuarios sin luz en Asunción", outlet="Hoy", hours_ago=0)
    more = await save_media_hazards([other], geocode=fake_geocode, now=NOW)
    assert more["refreshed"] == 1
    async with TestingSessionLocal() as s:
        z = await s.get(HazardReport, zone.id)
        assert [x["outlet"] for x in z.sources] == ["RDN", "Hoy"]


async def test_wrong_geocode_is_skipped():
    far = _item("Poste caído en Luque", "Un poste caído en la calle Inexistente, en Luque.")
    stats = await save_media_hazards([far], geocode=fake_geocode, now=NOW)
    assert stats["created"] == 0 and stats["skipped"] == 1


async def test_public_api_without_photo(client, monkeypatch):
    real_now = datetime.utcnow()
    tree = {**TREE, "published": real_now - timedelta(minutes=30)}
    await save_media_hazards([tree], geocode=fake_geocode, now=real_now)
    items = (await client.get("/hazards/")).json()
    got = next(h for h in items if h["source"] == "media")
    assert got["kind"] == "point" and got["photo_url"] is None
    assert got["sources"][0]["outlet"] == "ABC Color" and got["sources"][0]["url"].startswith("https://")
    assert (await client.get(f"/media/hazards/{got['id']}.jpg")).status_code == 404

    # Vive 24 h desde la nota más nueva
    async with TestingSessionLocal() as s:
        h = await s.get(HazardReport, got["id"])
        h.published_at = h.refreshed_at = real_now - timedelta(hours=25)
        await s.commit()
    assert got["id"] not in [h["id"] for h in (await client.get("/hazards/")).json()]


async def test_removed_media_hazard_is_not_recreated(client):
    from app.models import HazardStatus
    await save_media_hazards([TREE], geocode=fake_geocode, now=NOW)
    async with TestingSessionLocal() as s:
        h = (await s.execute(select(HazardReport).where(HazardReport.source == "media"))).scalar_one()
        h.status = HazardStatus.removed
        await s.commit()
    # La misma nota y otra nota sobre el mismo árbol: ninguna lo vuelve a publicar.
    other = _item("Lapacho sobre los cables en Villa Morra", "Un árbol cayó sobre los cables en la avenida Mcal. López y Brasilia, en Asunción.", outlet="Hoy")
    stats = await save_media_hazards([TREE, other], geocode=fake_geocode, now=NOW)
    assert stats["created"] == 0
    async with TestingSessionLocal() as s:
        n = len((await s.execute(select(HazardReport).where(HazardReport.source == "media"))).scalars().all())
    assert n == 1


async def test_sources_sorted_by_publication(client):
    from app.routers.hazards import to_out
    h = HazardReport(id=1, source="media", kind="zone", category="otra", latitude=0, longitude=0,
                     published_at=NOW, seen_count=0,
                     sources=[{"outlet": "Nueva", "url": "https://a", "published": "2026-12-09T14:00:00"},
                              {"outlet": "Vieja", "url": "https://b", "published": "2026-12-09T09:00:00"}])
    from app.models import HazardCategory
    h.category = HazardCategory("otra")
    assert [s.outlet for s in to_out(h).sources] == ["Nueva", "Vieja"]


async def test_one_article_many_cities(client):
    both = _item("Temporal deja sin luz a Asunción y Luque", "La ANDE reporta miles de usuarios sin energía.", outlet="RDN")
    stats = await save_media_hazards([both], geocode=fake_geocode, now=NOW)
    assert stats["created"] == 2
    again = await save_media_hazards([both], geocode=fake_geocode, now=NOW)
    assert again["created"] == 0
