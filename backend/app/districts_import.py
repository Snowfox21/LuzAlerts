"""Carga los bordes de departamentos y distritos de Paraguay.

Uso (en el contenedor del backend, una vez y cuando haya bordes nuevos):

    python -m app.districts_import            # OSM + huecos con INE/DGEEC
    python -m app.districts_import osm        # solo OpenStreetMap
    python -m app.districts_import geoboundaries   # solo INE/DGEEC (geoBoundaries)
    python -m app.districts_import file DEPARTAMENTOS.geojson DISTRITOS.geojson

Fuentes (docs/design/distritos.md):
- OpenStreetMap, relaciones boundary=administrative: admin_level 4 son los
  departamentos (y Asunción), admin_level 8 los distritos. © OpenStreetMap
  contributors, ODbL.
- geoBoundaries gbOpen PRY ADM1/ADM2 (INE/DGEEC), CC BY 4.0: rellena los
  distritos que OSM no tenga.

Volver a correrlo no borra la historia: los distritos se emparejan por
nombre y departamento y conservan su id. Solo se borra el que ya no está.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import sys
from dataclasses import dataclass

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)

OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]
OVERPASS_QUERY = """
[out:json][timeout:300];
area["ISO3166-1"="PY"][admin_level=2]->.py;
relation["boundary"="administrative"]["admin_level"~"^(4|8)$"](area.py);
out geom;
"""
GEOBOUNDARIES_API = "https://www.geoboundaries.org/api/current/gbOpen/PRY/{level}/"

# Simplificación para dibujar en la app: 0,0005° ≈ 50 m.
SIMPLIFY_DEG = 0.0005
# Paraguay tiene 263 distritos (2026); menos de esto avisa en el log.
EXPECTED_MIN_DISTRICTS = 250

DEP_PREFIX = re.compile(r"^\s*departamento\s+(de(l)?\s+)?", re.IGNORECASE)
DIST_PREFIX = re.compile(r"^\s*distrito\s+(de(l)?\s+)?", re.IGNORECASE)


@dataclass
class Feature:
    name: str
    source_id: str
    geojson: dict  # Polygon/MultiPolygon, o MultiLineString con los anillos (OSM)
    lines: bool = False  # True: hay que armar el polígono con ST_BuildArea


def clean_department(name: str) -> str:
    return DEP_PREFIX.sub("", name).strip()


def clean_district(name: str) -> str:
    return DIST_PREFIX.sub("", name).strip()


# --- OpenStreetMap ------------------------------------------------------------

def parse_overpass(data: dict) -> tuple[list[Feature], list[Feature]]:
    """Relaciones de Overpass (out geom) → departamentos y distritos.

    Cada relación se manda como MultiLineString con todos sus caminos
    (exteriores e interiores); PostGIS arma el área con ST_BuildArea, que
    resuelve los huecos.
    """
    deps, dists = [], []
    for el in data.get("elements", []):
        if el.get("type") != "relation":
            continue
        tags = el.get("tags", {})
        name = tags.get("name:es") or tags.get("name")
        level = tags.get("admin_level")
        lines = []
        for m in el.get("members", []):
            if m.get("type") != "way" or m.get("role") not in ("outer", "inner", ""):
                continue
            pts = [[p["lon"], p["lat"]] for p in m.get("geometry") or [] if p]
            if len(pts) >= 2:
                lines.append(pts)
        if not name or not lines:
            continue
        f = Feature(name=name, source_id=f"osm:r{el['id']}",
                    geojson={"type": "MultiLineString", "coordinates": lines}, lines=True)
        if level == "4":
            f.name = clean_department(name)
            deps.append(f)
        elif level == "8":
            f.name = clean_district(name)
            dists.append(f)
    return deps, dists


async def fetch_osm() -> tuple[list[Feature], list[Feature]]:
    last_error = None
    async with httpx.AsyncClient(timeout=600, headers={"User-Agent": "LuzAlerts/1.0"}) as client:
        for url in OVERPASS_URLS:
            try:
                r = await client.post(url, data={"data": OVERPASS_QUERY})
                r.raise_for_status()
                return parse_overpass(r.json())
            except Exception as e:  # probamos el siguiente espejo
                logger.warning("Overpass %s falló: %s", url, e)
                last_error = e
    raise RuntimeError(f"No se pudo bajar OSM: {last_error}")


# --- geoBoundaries (INE/DGEEC) ----------------------------------------------

def parse_geojson(data: dict, clean, prefix: str) -> list[Feature]:
    out = []
    for i, ft in enumerate(data.get("features", [])):
        props = ft.get("properties") or {}
        name = props.get("shapeName") or props.get("name") or props.get("NOMBRE")
        geom = ft.get("geometry")
        if not name or not geom or geom.get("type") not in ("Polygon", "MultiPolygon"):
            continue
        sid = props.get("shapeID") or props.get("id") or str(i)
        out.append(Feature(name=clean(str(name)), source_id=f"{prefix}:{sid}", geojson=geom))
    return out


async def fetch_geoboundaries() -> tuple[list[Feature], list[Feature]]:
    async with httpx.AsyncClient(timeout=300, follow_redirects=True,
                                 headers={"User-Agent": "LuzAlerts/1.0"}) as client:
        result = []
        for level, clean in (("ADM1", clean_department), ("ADM2", clean_district)):
            meta = (await client.get(GEOBOUNDARIES_API.format(level=level))).json()
            data = (await client.get(meta["gjDownloadURL"])).json()
            result.append(parse_geojson(data, clean, "dgeec"))
    return result[0], result[1]


def read_files(dep_path: str, dist_path: str) -> tuple[list[Feature], list[Feature]]:
    with open(dep_path) as f:
        deps = parse_geojson(json.load(f), clean_department, "file")
    with open(dist_path) as f:
        dists = parse_geojson(json.load(f), clean_district, "file")
    return deps, dists


# --- Carga en la base ---------------------------------------------------------

_GEOM_SQL = {
    False: "ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(:g), 4326)), 3))",
    True: "ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_BuildArea(ST_SetSRID(ST_GeomFromGeoJSON(:g), 4326))), 3))",
}


async def _stage(db: AsyncSession, table: str, feats: list[Feature], source: str) -> None:
    for f in feats:
        await db.execute(
            text(f"INSERT INTO {table} (name, source_id, source, geom) "
                 f"VALUES (:n, :s, :src, {_GEOM_SQL[f.lines]})"),
            {"n": f.name, "s": f.source_id, "src": source, "g": json.dumps(f.geojson)},
        )
    # Lo que no se pudo armar (anillos abiertos) queda vacío: afuera.
    await db.execute(text(f"DELETE FROM {table} WHERE geom IS NULL OR ST_IsEmpty(geom)"))


class ImportAborted(RuntimeError):
    """La importación no se hizo y la base quedó como estaba."""


async def load(db: AsyncSession, deps: list[Feature], dists: list[Feature], source: str,
               fill_dists: list[Feature] | None = None, fill_source: str = "dgeec",
               fill_failed: bool = False) -> dict:
    """Carga departamentos y distritos y los fusiona con lo que ya hay.

    fill_failed: la fuente de relleno no se pudo bajar. Si ya hay distritos de
    esa fuente, no se toca nada: al borrarlos se iría su historia por hora.
    """
    if fill_failed:
        kept = (await db.execute(
            text("SELECT count(*) FROM districts WHERE source = :s"), {"s": fill_source})).scalar_one()
        if kept:
            raise ImportAborted(
                f"No se pudo bajar {fill_source} y hay {kept} distritos de esa fuente; "
                "no se toca nada para no perder su historia. Probá de nuevo más tarde.")
    await db.execute(text(
        "CREATE TEMP TABLE _imp_dep (name text, source_id text, source text, "
        "geom geometry(MultiPolygon, 4326)) ON COMMIT DROP"))
    await db.execute(text(
        "CREATE TEMP TABLE _imp_dist (name text, source_id text, source text, dep_name text, "
        "geom geometry(MultiPolygon, 4326)) ON COMMIT DROP"))
    await _stage(db, "_imp_dep", deps, source)
    await _stage(db, "_imp_dist", dists, source)

    # Distritos que faltan: se agregan los de la otra fuente cuyo centro no
    # cae en ningún distrito ya cargado.
    filled = 0
    if fill_dists:
        await db.execute(text(
            "CREATE TEMP TABLE _imp_fill (name text, source_id text, source text, "
            "geom geometry(MultiPolygon, 4326)) ON COMMIT DROP"))
        await _stage(db, "_imp_fill", fill_dists, fill_source)
        res = await db.execute(text("""
            INSERT INTO _imp_dist (name, source_id, source, geom)
            SELECT f.name, f.source_id, f.source, f.geom FROM _imp_fill f
            WHERE NOT EXISTS (
                SELECT 1 FROM _imp_dist d WHERE ST_Contains(d.geom, ST_PointOnSurface(f.geom)))
        """))
        filled = res.rowcount or 0

    # Departamento de cada distrito: el que contiene un punto de adentro.
    await db.execute(text("""
        UPDATE _imp_dist d SET dep_name = (
            SELECT p.name FROM _imp_dep p
            WHERE ST_Contains(p.geom, ST_PointOnSurface(d.geom)) LIMIT 1)
    """))
    # Un departamento sin distritos adentro (Asunción, que es distrito y
    # capital a la vez) se agrega también como distrito.
    await db.execute(text("""
        INSERT INTO _imp_dist (name, source_id, source, dep_name, geom)
        SELECT p.name, p.source_id, p.source, p.name, p.geom FROM _imp_dep p
        WHERE NOT EXISTS (SELECT 1 FROM _imp_dist d WHERE d.dep_name = p.name)
    """))
    orphans = (await db.execute(text("SELECT count(*) FROM _imp_dist WHERE dep_name IS NULL"))).scalar_one()
    await db.execute(text("DELETE FROM _imp_dist WHERE dep_name IS NULL"))
    # Dos con el mismo nombre en un departamento: se queda el más grande.
    await db.execute(text("""
        DELETE FROM _imp_dist a USING _imp_dist b
        WHERE a.dep_name = b.dep_name AND a.name = b.name
          AND (ST_Area(a.geom), a.source_id) < (ST_Area(b.geom), b.source_id)
    """))

    simple = f"ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SimplifyPreserveTopology(geom, {SIMPLIFY_DEG})), 3))"
    await db.execute(text(f"""
        INSERT INTO departments (name, source_id, geom, geom_simple)
        SELECT DISTINCT ON (name) name, source_id, geom, {simple} FROM _imp_dep
        ORDER BY name, ST_Area(geom) DESC
        ON CONFLICT (name) DO UPDATE SET source_id = EXCLUDED.source_id,
            geom = EXCLUDED.geom, geom_simple = EXCLUDED.geom_simple
    """))
    await db.execute(text(f"""
        INSERT INTO districts (department_id, name, source, source_id, geom, geom_simple)
        SELECT p.id, d.name, d.source, d.source_id, d.geom,
               ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SimplifyPreserveTopology(d.geom, {SIMPLIFY_DEG})), 3))
        FROM _imp_dist d JOIN departments p ON p.name = d.dep_name
        ON CONFLICT (department_id, name) DO UPDATE SET source = EXCLUDED.source,
            source_id = EXCLUDED.source_id, geom = EXCLUDED.geom, geom_simple = EXCLUDED.geom_simple
    """))
    removed = (await db.execute(text("""
        DELETE FROM districts x WHERE NOT EXISTS (
            SELECT 1 FROM _imp_dist d JOIN departments p ON p.name = d.dep_name
            WHERE p.id = x.department_id AND d.name = x.name)
    """))).rowcount or 0
    await db.execute(text("DELETE FROM departments x WHERE NOT EXISTS (SELECT 1 FROM _imp_dep d WHERE d.name = x.name)"))
    await db.commit()

    counts = {
        "departments": (await db.execute(text("SELECT count(*) FROM departments"))).scalar_one(),
        "districts": (await db.execute(text("SELECT count(*) FROM districts"))).scalar_one(),
        "filled_from_other_source": filled,
        "without_department": orphans,
        "removed": removed,
    }
    if counts["districts"] < EXPECTED_MIN_DISTRICTS:
        logger.warning("Solo %s distritos (Paraguay tiene 263)", counts["districts"])
    return counts


async def main(argv: list[str]) -> dict:
    from app.database import AsyncSessionLocal
    from app import districts
    from app.routers.districts import clear_geo_cache

    mode = argv[0] if argv else "auto"
    fill = None
    fill_failed = False
    if mode in ("auto", "osm"):
        deps, dists = await fetch_osm()
        source = "osm"
        if mode == "auto":
            try:
                _, fill = await fetch_geoboundaries()
            except Exception as e:
                logger.warning("geoBoundaries no disponible, sigo solo con OSM: %s", e)
                fill_failed = True
    elif mode == "geoboundaries":
        deps, dists = await fetch_geoboundaries()
        source = "dgeec"
    elif mode == "file" and len(argv) == 3:
        deps, dists = read_files(argv[1], argv[2])
        source = "dgeec"
    else:
        raise SystemExit(__doc__)
    logger.info("Bajados: %s departamentos, %s distritos", len(deps), len(dists))
    async with AsyncSessionLocal() as db:
        try:
            counts = await load(db, deps, dists, source, fill_dists=fill, fill_failed=fill_failed)
        except ImportAborted as e:
            raise SystemExit(str(e))
    districts.clear_cache()
    clear_geo_cache()
    return counts


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    print(json.dumps(asyncio.run(main(sys.argv[1:])), ensure_ascii=False))
