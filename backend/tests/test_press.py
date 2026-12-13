"""Informe para prensa (docs/design/informe-prensa.md)."""
import csv
import io
import json
from datetime import timedelta

import pytest
from geoalchemy2 import WKTElement

from app import press
from app.models import UserReport
from tests.test_districts import districts, outage, utcnow  # noqa: F401  (fixture)


def test_coarse_grid():
    assert press.coarse(-25.28731) == -25.285
    assert press.coarse(-57.6123) == -57.61
    assert press.coarse(None) is None


@pytest.mark.asyncio
async def test_summary_and_downloads(db, client, districts, normal_user):  # noqa: F811
    now = utcnow()
    made = [
        # Corte activo en Oeste desde hace 2 h.
        outage(10.5, 11, created_at=now - timedelta(hours=2), barrio="Centro"),
        # Corte que terminó hace 30 h: no toca las últimas 24 h.
        outage(11.5, 11, created_at=now - timedelta(hours=40), resolved_at=now - timedelta(hours=30)),
    ]
    for lat, lon, kind in ((11.0012, 10.5031, "sin_luz"), (11.2, 11.4, "sin_luz"), (11.2, 11.4, "hay_luz")):
        made.append(UserReport(
            user_id=normal_user.id, latitude=lat, longitude=lon, kind=kind,
            barrio="Barrio", street="Calle Falsa", house="123", comment="mi casa",
            location=WKTElement(f"POINT({lon} {lat})", srid=4326),
            created_at=now - timedelta(hours=1),
        ))
    db.add_all(made)
    await db.commit()
    press.clear_cache()
    try:
        r = await client.get("/informe/resumen.json")
        assert r.status_code == 200
        assert r.headers["access-control-allow-origin"] == "*"
        s = r.json()
        assert s["active_outages"] >= 1
        assert s["reports_24h"] >= 2
        assert len(s["chart"]) == press.CHART_HOURS
        assert s["chart"][-2]["reports"] >= 2  # la hora anterior
        assert s["districts"] == 3  # Oeste, Este y la capital
        test = next(d for d in s["departments"] if d["name"] == "Testland")
        assert test["pct_powered"] < 100 and test["reports"] == 3
        assert s["departments"][0]["pct_powered"] <= s["departments"][-1]["pct_powered"]

        r = await client.get("/informe/eventos.csv")
        assert r.status_code == 200
        assert "attachment" in r.headers["content-disposition"]
        text = r.content.decode("utf-8-sig")
        rows = [row for row in csv.DictReader(io.StringIO(text)) if row["departamento"] == "Testland"]
        kinds = sorted(row["tipo"] for row in rows)
        assert kinds == ["corte_ande", "hay_luz", "sin_luz", "sin_luz"]
        cut = next(row for row in rows if row["tipo"] == "corte_ande")
        assert cut["estado"] == "activo" and cut["fin_utc"] == "" and cut["distrito"] == "Oeste"
        rep = next(row for row in rows if row["tipo"] == "sin_luz" and row["distrito"] == "Oeste")
        # Sin datos personales: ni calle, ni casa, ni comentario; coordenadas en la grilla.
        assert (rep["latitud"], rep["longitud"]) == ("11.0", "10.505")
        assert "Calle Falsa" not in text and "123" not in text and "mi casa" not in text
        assert set(rows[0]) == set(press.EVENT_COLUMNS)

        r = await client.get("/informe/distritos.csv")
        rows = list(csv.DictReader(io.StringIO(r.content.decode("utf-8-sig"))))
        oeste = next(row for row in rows if row["distrito"] == "Oeste")
        assert float(oeste["con_luz_24h"]) < 100 and oeste["cortes_24h"] == "1" and oeste["pocos_datos"] == "no"

        r = await client.get("/informe/distritos.geojson")
        g = json.loads(r.content)
        assert g["type"] == "FeatureCollection" and "OpenStreetMap" in g["attribution"]
        names = {f["properties"]["distrito"] for f in g["features"]}
        assert {"Oeste", "Este"} <= names
    finally:
        for m in made:
            await db.delete(m)
        await db.commit()
        press.clear_cache()


def test_csv_neutraliza_formulas():
    out = press.to_csv(["a", "b", "c"], [{"a": "=1+1", "b": -3.5, "c": "@x"}]).decode()
    assert "'=1+1" in out and "'@x" in out and "-3.5" in out
