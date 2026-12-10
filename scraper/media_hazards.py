"""
Averías y zonas afectadas a partir de notas de medios (docs/design/averia-fuente-externa.md).

Las notas llegan de news_sources (RSS y sitemaps): título + bajada. De ahí salen:

- **Avería en un punto** (kind="point"): la nota nombra un tipo de avería (cable o
  poste caído, transformador que explotó, árbol sobre los cables o en la calle) y
  un lugar concreto, calle o barrio, en una ciudad conocida. Sin ciudad o con solo
  la ciudad no se marca nada.
- **Zona afectada** (kind="zone"): evento masivo (temporal, tormenta…) con impacto
  amplio (sin luz, miles de usuarios, % de clientes). Se marca un círculo por cada
  ciudad nombrada; los departamentos no cuentan.

Todo se publica solo (source="media", sin foto ni autor). Vive HAZARD_MEDIA_HOURS
desde la nota más nueva que lo menciona; una nota nueva sobre lo mismo lo extiende.
"""
import logging
import re
from datetime import datetime, timedelta, timezone

logger = logging.getLogger(__name__)

# Orden importa: lo más específico primero (un árbol sobre los cables también
# menciona «cables»).
_CATEGORY_PATTERNS: list[tuple[str, re.Pattern]] = [
    ("arbol_cables", re.compile(
        r"\b(árbol|arbol|árboles|arboles|rama|ramas|lapacho|eucalipto)\w*\b[^.]{0,80}?"
        r"\b(cables?|tendido|l[íi]neas? (de )?(media|alta|baja)|columna el[ée]ctrica|red el[ée]ctrica)\b",
        re.IGNORECASE)),
    ("chispas", re.compile(
        r"\b(transformador|subestaci[óo]n|puesto de distribuci[óo]n)\w*\b[^.]{0,60}?"
        r"\b(explot|estall|incendi|fuego|se quem|chispa)\w*"
        r"|\b(explosi[óo]n|incendio|explot\w*|estall\w*|se incendi\w*)\b[^.]{0,30}?\b(transformador|subestaci[óo]n)",
        re.IGNORECASE)),
    ("poste", re.compile(
        r"\b(poste|postes|columna|columnas)\b[^.]{0,40}?\b(ca[íi]d|derrib|inclinad|quebrad|tumbad|se cay)\w*",
        re.IGNORECASE)),
    ("cable", re.compile(
        r"\b(cables?|tendido el[ée]ctrico|cableado)\b[^.]{0,40}?\b(ca[íi]d|cortad|suelt|colgand|en el suelo|en la calle|cortad)\w*",
        re.IGNORECASE)),
    ("arbol_calle", re.compile(
        r"\b(árbol|arbol|árboles|arboles)\b[^.]{0,40}?\b(ca[íi]d|derrib|tumbad|se cay|bloque|obstru)\w*",
        re.IGNORECASE)),
]

_MASS_EVENT_RE = re.compile(r"\b(temporal|tormentas?|vendaval|ciclón|ciclon|granizada|raf(aga|ága)s?)\b", re.IGNORECASE)
_MASS_IMPACT_RE = re.compile(
    r"\b(sin luz|sin energ[íi]a|cortes? de (luz|energ[íi]a)|\d+\s?% de (sus |los )?(clientes|usuarios)|"
    r"miles de (usuarios|clientes|hogares|familias)|cientos de miles|apag[óo]n)\b",
    re.IGNORECASE,
)
# La nota tiene que hablar de la luz: «miles de familias evacuadas» o «80 % de los
# clientes de la ESSAP» no son un corte.
_ELECTRIC_RE = re.compile(
    r"\b(sin luz|sin energ[íi]a|cortes? de (luz|energ[íi]a)|apag[óo]n|ande|energ[íi]a el[ée]ctrica|"
    r"suministro el[ée]ctrico|servicio el[ée]ctrico|tendido el[ée]ctrico)\b",
    re.IGNORECASE,
)

# Ciudades (no departamentos) con el radio de su zona afectada.
CITY_RADIUS_M: dict[str, int] = {
    "Asunción": 6000, "Ciudad del Este": 5000, "Encarnación": 4500, "San Lorenzo": 4000,
    "Luque": 4500, "Lambaré": 3500, "Fernando de la Mora": 3000, "Capiatá": 4000,
    "Ñemby": 3000, "Mariano Roque Alonso": 3000, "Limpio": 4000, "Villa Elisa": 2500,
    "Coronel Oviedo": 3500, "Villarrica": 3000, "Pedro Juan Caballero": 3500,
    "Concepción": 3000, "Caacupé": 2500, "Presidente Franco": 3500, "Hernandarias": 3500,
    "Minga Guazú": 4000, "Pilar": 2500,
}
# Otras formas de nombrar una ciudad en los titulares.
_CITY_ALIASES = {"la capital": "Asunción", "gran asunción": "Asunción", "área metropolitana": "Asunción",
                 "area metropolitana": "Asunción", "cde": "Ciudad del Este"}
_CITY_NAMES = list(CITY_RADIUS_M) + list(_CITY_ALIASES)
_CITY_RE = re.compile(
    r"\b(?:" + "|".join(re.escape(c) for c in sorted(_CITY_NAMES, key=len, reverse=True)) + r")\b", re.IGNORECASE
)
_CITY_CANON = {**{c.lower(): c for c in CITY_RADIUS_M}, **_CITY_ALIASES}

_NAME = r"[A-ZÁÉÍÓÚÑ0-9][\wÁÉÍÓÚÑáéíóúñ\.]*(?:\s+(?:de|del|la|las|los|y\s+(?=[A-ZÁÉÍÓÚÑ]))?\s*[A-ZÁÉÍÓÚÑ0-9][\wÁÉÍÓÚÑáéíóúñ\.]*){0,4}"
_STREET_RE = re.compile(
    rf"\b(?:avenida|avda\.?|av\.|calle|ruta|acceso)\s+(?P<street>{_NAME})"
    rf"(?:\s+(?:y|c/|casi|esquina|esq\.)\s+(?:la\s+)?(?:avenida\s+|avda\.?\s+|av\.\s+|calle\s+)?(?P<cross>{_NAME}))?"
)
_BARRIO_RE = re.compile(rf"\bbarrios?\s+(?P<barrio>{_NAME})")


def classify(text: str) -> str | None:
    for category, pattern in _CATEGORY_PATTERNS:
        if pattern.search(text):
            return category
    return None


def is_mass_event(text: str) -> bool:
    return bool(_MASS_EVENT_RE.search(text) and _MASS_IMPACT_RE.search(text) and _ELECTRIC_RE.search(text))


def looks_relevant(text: str) -> bool:
    """Para news_sources: quedarse también con notas de averías que no hablan de cortes."""
    return classify(text) is not None or is_mass_event(text)


def extract_cities(text: str) -> list[str]:
    seen: list[str] = []
    for m in _CITY_RE.finditer(text):
        city = _CITY_CANON[m.group(0).lower()]
        if city not in seen:
            seen.append(city)
    return seen


def _trim(name: str | None) -> str | None:
    """«San Vicente de Asunción» → «San Vicente»: la ciudad va aparte."""
    if not name:
        return None
    name = re.sub(rf"\s+(?:de|del|en)\s+(?:{_CITY_RE.pattern}).*$", "", name, flags=re.IGNORECASE)
    return name.rstrip(".").strip() or None


def extract_place(text: str) -> dict | None:
    """Calle (con su cruce, si está) o barrio nombrados en la nota."""
    m = _STREET_RE.search(text)
    if m:
        street = _trim(m.group("street"))
        cross = _trim(m.group("cross"))
        return {"street": f"{street} y {cross}" if cross else street, "barrio": None}
    m = _BARRIO_RE.search(text)
    if m:
        return {"street": None, "barrio": _trim(m.group("barrio"))}
    return None


def _naive_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _km(lat1, lon1, lat2, lon2) -> float:
    from math import asin, cos, radians, sin, sqrt
    dlat, dlon = radians(lat2 - lat1), radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    return 6371 * 2 * asin(sqrt(a))


def candidates_from_items(items: list[dict], now: datetime | None = None, max_age_hours: int = 24) -> list[dict]:
    """Qué marcar a partir de las notas, todavía sin coordenadas.

    Devuelve dicts con kind, category, city, street/barrio, title y source.
    """
    now = now or datetime.utcnow()
    out: list[dict] = []
    for it in items:
        published = _naive_utc(it.get("published"))
        if published is None or published < now - timedelta(hours=max_age_hours) or published > now + timedelta(hours=1):
            continue
        text = it.get("text") or f"{it.get('title', '')}. {it.get('raw', '')}"
        title = re.sub(r"^\[[^\]]+\]\s*", "", it.get("title", "")).strip()
        source = {"outlet": it.get("outlet", ""), "url": it.get("link", ""), "title": title,
                  "published": published.isoformat()}
        if not source["url"]:
            continue
        cities = extract_cities(text)
        if is_mass_event(text):
            for city in cities:
                out.append({"kind": "zone", "category": classify(text) or "otra", "city": city,
                            "title": title, "published": published, "source": source})
            continue
        category = classify(text)
        place = extract_place(text) if category else None
        if category and place and cities:
            out.append({"kind": "point", "category": category, "city": cities[0], **place,
                        "title": title, "published": published, "source": source})
    return out


async def save_media_hazards(items: list[dict], geocode=None, now: datetime | None = None) -> dict:
    """Publica lo que salga de las notas. Nunca rompe la corrida: los errores van al log."""
    from geoalchemy2.functions import ST_DWithin, ST_MakePoint, ST_SetSRID
    from geoalchemy2.types import Geography
    from sqlalchemy import cast, select

    from app.config import settings
    from app.database import AsyncSessionLocal
    from app.hazards import visible_hazard_clause
    from app.models import HazardCategory, HazardReport, HazardStatus

    if geocode is None:
        from app.geocoding import forward_geocode as geocode

    now = now or datetime.utcnow()
    stats = {"candidates": 0, "created": 0, "refreshed": 0, "skipped": 0}
    cands = candidates_from_items(items, now=now, max_age_hours=settings.HAZARD_MEDIA_HOURS)
    stats["candidates"] = len(cands)
    if not cands:
        return stats

    def geog(lon, lat):
        return cast(ST_SetSRID(ST_MakePoint(lon, lat), 4326), Geography(srid=4326))

    city_centers: dict[str, tuple[float, float] | None] = {}

    async def city_center(city: str):
        if city not in city_centers:
            g = await geocode(f"{city}, Paraguay", country="py")
            city_centers[city] = (g["lat"], g["lon"]) if g.get("lat") is not None else None
        return city_centers[city]

    async with AsyncSessionLocal() as session:
        # Lo que ya se cargó de los medios en la ventana, esté como esté. Una nota
        # ya leída no vuelve a crear nada: si la moderación la quitó o las
        # denuncias la ocultaron, esa decisión se respeta.
        recent = (await session.execute(select(HazardReport).where(
            HazardReport.source == "media",
            HazardReport.created_at > now - timedelta(hours=2 * settings.HAZARD_MEDIA_HOURS),
        ))).scalars().all()
        # Clave por nota y lugar: una misma nota puede nombrar varias ciudades.
        seen = {(s.get("url"), h.kind, h.city) for h in recent for s in (h.sources or [])}
        blocked = [h for h in recent if h.status != HazardStatus.published or h.hidden_by_flags]

        for c in cands:
            key = (c["source"]["url"], c["kind"], c["city"])
            if key in seen:
                continue
            try:
                center = await city_center(c["city"])
                if center is None:
                    stats["skipped"] += 1
                    continue
                if c["kind"] == "zone":
                    lat, lon = center
                    radius = CITY_RADIUS_M.get(c["city"], 4000)
                    near_m = 2000
                else:
                    where = c["street"] or c["barrio"]
                    g = await geocode(f"{where}, {c['city']}, Paraguay", country="py")
                    if g.get("lat") is None or _km(g["lat"], g["lon"], *center) > 15:
                        # El geocodificador no lo encontró o lo puso en otra ciudad.
                        stats["skipped"] += 1
                        continue
                    lat, lon, radius, near_m = g["lat"], g["lon"], None, 300

                q = select(HazardReport).where(
                    visible_hazard_clause(now), HazardReport.kind == c["kind"],
                    ST_DWithin(geog(HazardReport.longitude, HazardReport.latitude), geog(lon, lat), near_m),
                )
                if c["kind"] == "point":
                    q = q.where(HazardReport.category == HazardCategory(c["category"]))
                existing = (await session.execute(q.limit(1))).scalar_one_or_none()
                # Otra nota sobre algo que la moderación ya quitó en el mismo lugar:
                # tampoco se vuelve a publicar.
                if any(
                    b.kind == c["kind"] and (c["kind"] == "zone" or b.category == HazardCategory(c["category"]))
                    and _km(b.latitude, b.longitude, lat, lon) * 1000 <= near_m
                    for b in blocked
                ):
                    stats["skipped"] += 1
                    continue
                if existing is not None:
                    if existing.source != "media":
                        stats["skipped"] += 1  # ya la marcó un vecino con foto
                        continue
                    urls = {s.get("url") for s in existing.sources or []}
                    if c["source"]["url"] in urls:
                        continue  # la misma nota leída otra vez no extiende la vida
                    existing.sources = [*(existing.sources or []), c["source"]]
                    seen.add(key)
                    existing.refreshed_at = max(existing.refreshed_at or existing.published_at, c["published"])
                    stats["refreshed"] += 1
                    continue

                session.add(HazardReport(
                    source="media", kind=c["kind"], radius_m=radius, sources=[c["source"]],
                    category=HazardCategory(c["category"]), status=HazardStatus.published,
                    latitude=lat, longitude=lon, city=c["city"], barrio=c.get("barrio"),
                    street=c.get("street"), comment=c["title"][:280],
                    taken_at=c["published"], created_at=now, published_at=c["published"],
                    refreshed_at=c["published"],
                ))
                await session.flush()
                seen.add(key)
                stats["created"] += 1
            except Exception as e:
                logger.warning("Avería de medios %s (%s) no guardada: %s", c.get("title"), c["kind"], e)
                stats["skipped"] += 1
        await session.commit()
    logger.info("Averías de medios: %s", stats)
    return stats
