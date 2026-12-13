"""Buenas noticias (docs/design/buenas-noticias.md)."""
from datetime import datetime, timedelta, timezone

import pytest
from geoalchemy2 import WKTElement

from app.models import (
    HazardCategory, HazardReport, HazardStatus, Outage, OutageSource, OutageStatus, UserReport,
)


def utcnow():
    return datetime.now(timezone.utc).replace(tzinfo=None)


@pytest.mark.asyncio
async def test_good_news_feed(db, client, normal_user):
    now = utcnow()
    py = now - timedelta(hours=3)  # hora local de Paraguay
    made = [
        # Corte de ANDE que se cerró hace 20 min: duró 2 h 15 min según el horario.
        Outage(source=OutageSource.ande_official, status=OutageStatus.resolved, title="Corte",
               barrio="Sajonia", latitude=-25.3, longitude=-57.6,
               scheduled_start=py - timedelta(hours=2, minutes=35), scheduled_end=py - timedelta(minutes=20),
               resolved_at=now - timedelta(minutes=20)),
        # Cerrado hace 5 h: no entra en la última hora, sí en el día.
        Outage(source=OutageSource.ande_official, status=OutageStatus.resolved, title="Viejo",
               barrio="Centro", resolved_at=now - timedelta(hours=5), created_at=now - timedelta(hours=7)),
        # Sigue activo: no es buena noticia.
        Outage(source=OutageSource.ande_official, status=OutageStatus.active, title="Sigue", barrio="Obrero"),
        HazardReport(source="media", kind="power", category=HazardCategory.otra, status=HazardStatus.published,
                     latitude=-25.3, longitude=-57.6, city="Luque", barrio=None,
                     taken_at=now, published_at=now - timedelta(minutes=10)),
    ]
    for kind in ("hay_luz", "hay_luz", "sin_luz"):
        made.append(UserReport(user_id=normal_user.id, latitude=-25.3, longitude=-57.6, kind=kind,
                               barrio="Villa Morra", city="Asunción",
                               location=WKTElement("POINT(-57.6 -25.3)", srid=4326)))
    # Mismo nombre de barrio en otra ciudad: es otro lugar.
    made.append(UserReport(user_id=normal_user.id, latitude=-25.26, longitude=-57.49, kind="hay_luz",
                           barrio="Villa Morra", city="Luque",
                           location=WKTElement("POINT(-57.49 -25.26)", srid=4326)))
    db.add_all(made)
    await db.commit()
    try:
        r = await client.get("/good-news?hours=1")
        assert r.status_code == 200
        items = r.json()["items"]
        got = [(i["kind"], i["place"], i["count"], i["minutes"]) for i in items]
        assert ("restored", "Sajonia", 1, 135) in got
        assert ("hay_luz", "Villa Morra", 2, None) in got
        luque = [i for i in items if i["kind"] == "hay_luz" and i["city"] == "Luque"]
        assert [(i["place"], i["count"], i["longitude"]) for i in luque] == [("Villa Morra", 1, -57.49)]
        assert ("power_zone", "Luque", 1, None) in got
        assert all(i["place"] not in ("Centro", "Obrero") for i in items)
        assert items[0]["at"] >= items[-1]["at"]

        day = (await client.get("/good-news?hours=24")).json()["items"]
        assert any(i["place"] == "Centro" and i["minutes"] == 120 for i in day)
        assert (await client.get("/good-news?hours=3")).status_code == 422
    finally:
        for m in made:
            await db.delete(m)
        await db.commit()
