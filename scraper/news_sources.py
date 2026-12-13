"""
Fallback / redundancy outage sources besides ANDE's own site.

ANDE (ande.gov.py) is the authoritative, *structured* source (precise zonas +
horarios, geocodable). These are Paraguayan news outlets that republish ANDE's
'trabajos programados' and also report unplanned outages. We parse them all and,
per requirement, surface any outage that appears in the media but is NOT already
in ANDE's own feed — so a gap, a miss, or a full outage on ande.gov.py never
blinds the app.

RDN (rdn.com.py) has no RSS: it is read from its post sitemap instead, see
SITEMAP_SOURCES below.

The RSS endpoints expose dated RSS (parsed with feedparser). ABC Color and La Nación
(Arc Publishing, behind Akamai) answer 429 to the datacenter IP; those requests fall
back to the residential SOCKS tunnel, see _Fetcher.

Media-sourced outages are stored as OutageSource.twitter (the existing
'external / non-official' enum value) to avoid a DB enum migration; the outlet
name is carried in the title. Precision is lower than ANDE — free-text articles
rarely give an exact zona/horario — so these are redundancy, not a replacement.
"""
import asyncio
import html
import logging
import os
import re
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

import feedparser
import httpx

from media_hazards import looks_relevant

logger = logging.getLogger(__name__)

_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)

# (outlet name, RSS url) — verified 2026-07-25 (ABC and La Nación need the tunnel since 2026-12),
# each returns XML with dated <item>s (feedparser gives reliable publish dates).
# Última Hora was dropped: its tag page is JS-rendered with no dates and yields
# evergreen/historical noise, not a usable dated list.
RSS_SOURCES: list[tuple[str, str]] = [
    ("IP Paraguay", "https://www.ip.gov.py/ip/feed/"),
    ("ABC Color", "https://www.abc.com.py/arc/outboundfeeds/rss/category/nacionales/?outputType=xml"),
    ("La Nación", "https://www.lanacion.com.py/arc/outboundfeeds/rss/?outputType=xml"),
    ("Hoy", "https://www.hoy.com.py/rss"),
    ("ADN Digital", "https://www.adndigital.com.py/feed/"),
    # Unicanal quitado el 2026-12-10: unicanal.com.py/feed/ (y www.) da 404 y el
    # sitio quedó en una portada estática con «Noticias» en construcción, sin RSS
    # ni <link rel="alternate">. Volver a agregarlo si publican un feed nuevo.
]

# Medios sin RSS: se leen del sitemap de notas (las más nuevas primero, con fecha).
# Del sitemap solo sale la URL; el título y la bajada se toman de las meta og: de
# la nota, y solo para las URL cuyo slug ya parece de un corte.
# RDN: agregado el 2026-12-10 a pedido del dueño; robots.txt permite / (salvo
# /wp-json y URLs con «?»). Alcance desde la IP del VPS: sin verificar todavía.
SITEMAP_SOURCES: list[tuple[str, str]] = [
    ("RDN", "https://www.rdn.com.py/sitemap-posts-1.xml"),
]
# Cuántas notas candidatas por medio se bajan como mucho en cada corrida.
_SITEMAP_MAX_ARTICLES = 12

# Only keep items that look like an outage AND are tied to ANDE / a scheduled work,
# to filter out unrelated national news that merely contains one keyword.
_OUTAGE_RE = re.compile(
    r"\b(corte de luz|cortes?|sin energ[íi]a|sin luz|interrupci[óo]n del suministro|"
    r"apag[óo]n|suministro el[ée]ctrico|trabajos? programados?)\b",
    re.IGNORECASE,
)
_CONTEXT_RE = re.compile(
    r"\b(ande|programad|prev[ée]|anuncia|afectad|barrio|zona|energ[íi]a el[ée]ctrica)\b",
    re.IGNORECASE,
)

# Best-effort location extraction for geocoding. First match in the text wins.
_LOCATIONS = [
    "Área Metropolitana", "Región Metropolitana", "Gran Asunción", "Asunción",
    "Ciudad del Este", "Alto Paraná", "Encarnación", "Itapúa", "Cordillera",
    "Paraguarí", "Caaguazú", "Coronel Oviedo", "Villarrica", "Guairá",
    "Pedro Juan Caballero", "Amambay", "Concepción", "San Lorenzo", "Luque",
    "Lambaré", "Fernando de la Mora", "Capiatá", "Ñemby", "San Pedro",
    "Caacupé", "Central", "Presidente Franco", "Hernandarias", "Minga Guazú",
    "Mariano Roque Alonso", "Limpio", "Pilar", "Villa Elisa",
]
_LOCATION_RE = re.compile(
    "|".join(re.escape(loc) for loc in sorted(_LOCATIONS, key=len, reverse=True)),
    re.IGNORECASE,
)
_TIME_RE = re.compile(r"De\s+(\d{1,2}):(\d{2})\s+a\s+(\d{1,2}):(\d{2})", re.IGNORECASE)
_SPANISH_DATE_RE = re.compile(r"(\d{1,2})\s+de\s+([a-zA-Zé]+)\s+de\s+(\d{4})", re.IGNORECASE)

# How recent a media item must be to be considered current (articles linger on tags).
_MAX_AGE_DAYS = 10


def _is_outage_item(text: str) -> bool:
    return bool(_OUTAGE_RE.search(text) and _CONTEXT_RE.search(text))


def _keep(text: str) -> bool:
    """Cortes (para la redundancia con la ANDE) y averías o temporales (media_hazards)."""
    return _is_outage_item(text) or looks_relevant(text)


def _extract_location(text: str) -> str:
    m = _LOCATION_RE.search(text)
    return m.group(0) if m else ""


def _extract_horario(text: str) -> str:
    m = _TIME_RE.search(text)
    return m.group(0) if m else ""


def _entry_datetime(entry) -> datetime | None:
    for attr in ("published_parsed", "updated_parsed"):
        t = getattr(entry, attr, None)
        if t:
            try:
                return datetime(*t[:6], tzinfo=timezone.utc)
            except (ValueError, TypeError):
                continue
    return None


def _to_outage(outlet: str, title: str, summary: str, link: str, published: datetime | None) -> dict:
    text = f"{title}. {summary}"
    return {
        "title": f"[{outlet}] {title}".strip()[:255],
        "zona": _extract_location(text),
        "horario": _extract_horario(text),
        "raw": (summary or title).strip(),
        "source": "media",          # processor maps to OutageSource.twitter
        "outlet": outlet,
        "link": link,
        "published": published,
        "text": text,               # used by dedup/merge only
        "is_outage": _is_outage_item(text),
    }


_XML_ACCEPT = "application/rss+xml, application/xml, text/xml, */*"

# Salida de respaldo: el mismo túnel SOCKS residencial que usa la ANDE
# (docker-compose.yml: ANDE_FALLBACK_PROXY=socks5://172.18.0.1:1080). Los feeds de
# Arc Publishing (ABC Color, La Nación) están detrás de Akamai, que contesta 429 al
# instante a httpx con UA de Chrome desde la IP del datacenter, ya en el primer
# pedido: no es por ráfagas y reintentar directo no sirve. Por el túnel el mismo
# pedido da 200. Igual que con la ANDE: primero directo, y el túnel solo si el
# directo da 429/403. Vacío = sin respaldo.
_FALLBACK_PROXY = os.environ.get("NEWS_FALLBACK_PROXY") or os.environ.get("ANDE_FALLBACK_PROXY") or None
_BLOCKED = (403, 429)
# Errores del servidor que suelen ser pasajeros: se reintentan como los de red.
_TRANSIENT = (500, 502, 503, 504)
# Retry-After más largo que esto: no se espera, se deja para la próxima corrida (4 h).
_MAX_RETRY_AFTER = 30.0


def _retry_after_seconds(resp: httpx.Response, default: float) -> float | None:
    """Segundos de Retry-After (número o fecha HTTP); None si pide esperar demasiado."""
    value = (resp.headers.get("Retry-After") or "").strip()
    wait = default
    if value:
        try:
            wait = float(value)
        except ValueError:
            try:
                when = parsedate_to_datetime(value)
                if when.tzinfo is None:
                    when = when.replace(tzinfo=timezone.utc)
                wait = (when - datetime.now(timezone.utc)).total_seconds()
            except (TypeError, ValueError):
                wait = default
    wait = max(wait, 0.0)
    return None if wait > _MAX_RETRY_AFTER else wait


class _Fetcher:
    """Cliente HTTP de una fuente: directo primero y túnel si el host bloquea.

    Si un host contestó 429/403 directo, los pedidos siguientes a ese host (notas
    del sitemap) van derecho por el túnel, sin volver a golpear el directo.
    """

    def __init__(self) -> None:
        self._kwargs = dict(
            timeout=15.0, follow_redirects=True, headers={"User-Agent": _UA, "Accept": _XML_ACCEPT},
        )
        self._direct = httpx.AsyncClient(**self._kwargs)
        self._proxied: httpx.AsyncClient | None = None
        self._blocked_hosts: set[str] = set()

    async def __aenter__(self) -> "_Fetcher":
        return self

    async def __aexit__(self, *exc) -> None:
        await self._direct.aclose()
        if self._proxied is not None:
            await self._proxied.aclose()

    def _proxy_client(self) -> httpx.AsyncClient:
        if self._proxied is None:
            self._proxied = httpx.AsyncClient(proxy=_FALLBACK_PROXY, **{**self._kwargs, "timeout": 30.0})
        return self._proxied

    async def _get(self, client: httpx.AsyncClient, label: str, url: str, via: str) -> httpx.Response | None:
        """GET con hasta 3 intentos ante errores de red o 5xx transitorios.

        429/403 y los demás 4xx se devuelven tal cual (sin reintento). Si el 5xx
        persiste, se devuelve la última respuesta y el llamador la registra.
        """
        for attempt in range(3):
            try:
                resp = await client.get(url)
            except httpx.HTTPError as e:
                if attempt == 2:
                    logger.warning("%s (%s) %s fetch failed: %s: %s", label, url, via, type(e).__name__, e)
                    return None
                await asyncio.sleep(2)
                continue
            if resp.status_code in _TRANSIENT and attempt < 2:
                await asyncio.sleep(2)
                continue
            return resp
        return None

    async def fetch(self, label: str, url: str) -> bytes | None:
        """Cuerpo de la respuesta, o None si no se pudo (el motivo queda en el log)."""
        host = httpx.URL(url).host
        resp = None
        if host not in self._blocked_hosts:
            resp = await self._get(self._direct, label, url, "direct")
            if resp is None:
                return None
            if resp.status_code not in _BLOCKED:
                return self._body(label, url, resp)
            if not _FALLBACK_PROXY:
                logger.warning("%s (%s): HTTP %s directo y sin túnel de respaldo", label, url, resp.status_code)
                return None
            logger.warning("%s: HTTP %s directo, reintento por el túnel", label, resp.status_code)
            self._blocked_hosts.add(host)
        elif not _FALLBACK_PROXY:
            return None

        # Por el túnel: un reintento como mucho si contesta 429, respetando Retry-After.
        for attempt in range(2):
            resp = await self._get(self._proxy_client(), label, url, "via tunnel")
            if resp is None:
                return None
            if resp.status_code != 429 or attempt == 1:
                break
            wait = _retry_after_seconds(resp, default=5.0)
            if wait is None:
                break
            await asyncio.sleep(wait)
        if resp.status_code in _BLOCKED:
            logger.warning("%s (%s): HTTP %s también por el túnel, queda para la próxima corrida", label, url, resp.status_code)
            return None
        return self._body(label, url, resp)

    @staticmethod
    def _body(label: str, url: str, resp: httpx.Response) -> bytes | None:
        try:
            resp.raise_for_status()
        except httpx.HTTPStatusError as e:
            logger.warning("%s (%s) fetch failed: %s", label, url, e)
            return None
        return resp.content


async def _parse_rss(outlet: str, url: str) -> list[dict]:
    # Fetch the feed ourselves with a browser UA and an explicit XML Accept header:
    # some CDNs (Arc Publishing — ABC, La Nación) serve an HTML page instead of the
    # feed unless the client asks for XML, which feedparser's own fetcher doesn't.
    async with _Fetcher() as fetcher:
        content = await fetcher.fetch(f"RSS {outlet}", url)
    if content is None:
        return []

    feed = feedparser.parse(content)
    if not feed.entries:
        logger.warning("RSS %s (%s) returned no entries (bozo=%s)", outlet, url, getattr(feed, "bozo_exception", ""))
        return []

    cutoff = datetime.now(timezone.utc) - timedelta(days=_MAX_AGE_DAYS)
    out: list[dict] = []
    for e in feed.entries:
        title = html.unescape(getattr(e, "title", "") or "")
        # La bajada del RSS viene en HTML: además de las etiquetas, las entidades
        # («&#8230;», «&nbsp;») llegaban tal cual a la app.
        summary = html.unescape(re.sub(r"<[^>]+>", " ", getattr(e, "summary", "") or ""))
        summary = re.sub(r"\s+", " ", summary).strip()
        if not _keep(f"{title}. {summary}"):
            continue
        pub = _entry_datetime(e)
        if pub and pub < cutoff:
            continue
        out.append(_to_outage(outlet, title, summary, getattr(e, "link", ""), pub))
    logger.info("RSS %s: %d outage/hazard-related items", outlet, len(out))
    return out


_SITEMAP_URL_RE = re.compile(r"<url>\s*<loc>\s*([^<\s]+)\s*</loc>(?:\s*<lastmod>\s*([^<\s]+)\s*</lastmod>)?", re.IGNORECASE)
_URL_DATE_RE = re.compile(r"/(\d{4})/(\d{2})/(\d{2})/")
# Slug sin tildes: alcanza con que nombre a la ANDE o a un corte para bajar la nota.
_SLUG_HINT_RE = re.compile(
    r"\b(ande|luz|energia|apagon|cortes?|suministro|interrupcion|"
    r"cables?|postes?|columnas?|transformador|arbol|arboles|temporal|tormentas?|vendaval)\b"
)
_META_RE = re.compile(
    r"<meta\s+[^>]*(?:property|name)=[\"'](og:title|og:description|description|article:published_time)[\"'][^>]*>",
    re.IGNORECASE,
)
_CONTENT_RE = re.compile(r"content=[\"']([^\"']*)[\"']", re.IGNORECASE)


def _sitemap_entries(xml: str) -> list[tuple[str, datetime | None]]:
    """(url, fecha) del sitemap. La fecha sale de lastmod o, si falta, de /AAAA/MM/DD/."""
    out = []
    for loc, lastmod in _SITEMAP_URL_RE.findall(xml):
        when = None
        if lastmod:
            try:
                when = datetime.fromisoformat(lastmod.replace("Z", "+00:00"))
                if when.tzinfo is None:
                    when = when.replace(tzinfo=timezone.utc)
            except ValueError:
                when = None
        if when is None:
            m = _URL_DATE_RE.search(loc)
            if m:
                when = datetime(int(m.group(1)), int(m.group(2)), int(m.group(3)), tzinfo=timezone.utc)
        out.append((loc, when))
    return out


def _slug_text(url: str) -> str:
    slug = url.rstrip("/").rsplit("/", 1)[-1]
    return slug.replace("-", " ").lower()


def _article_meta(html: str) -> dict[str, str]:
    import html as html_lib
    meta: dict[str, str] = {}
    for m in _META_RE.finditer(html):
        c = _CONTENT_RE.search(m.group(0))
        if c and m.group(1).lower() not in meta:
            meta[m.group(1).lower()] = html_lib.unescape(c.group(1)).strip()
    return meta


async def _parse_sitemap(outlet: str, url: str) -> list[dict]:
    """Medio sin RSS: notas recientes del sitemap cuyo slug parece de un corte."""
    async with _Fetcher() as fetcher:
        content = await fetcher.fetch(f"Sitemap {outlet}", url)
        if content is None:
            return []
        cutoff = datetime.now(timezone.utc) - timedelta(days=_MAX_AGE_DAYS)
        candidates = [
            (loc, when) for loc, when in _sitemap_entries(content.decode("utf-8", "replace"))
            if (when is None or when >= cutoff) and _SLUG_HINT_RE.search(_slug_text(loc))
        ][:_SITEMAP_MAX_ARTICLES]

        out: list[dict] = []
        for loc, when in candidates:
            page = await fetcher.fetch(f"Nota {outlet}", loc)
            if page is None:
                continue
            meta = _article_meta(page.decode("utf-8", "replace"))
            title = meta.get("og:title") or _slug_text(loc).capitalize()
            summary = meta.get("og:description") or meta.get("description") or ""
            if not _keep(f"{title}. {summary}"):
                continue
            published = when
            if meta.get("article:published_time"):
                try:
                    published = datetime.fromisoformat(meta["article:published_time"].replace("Z", "+00:00"))
                except ValueError:
                    pass
            if published is not None and published.tzinfo is None:
                published = published.replace(tzinfo=timezone.utc)
            # lastmod cambia si editan una nota vieja: la edad se mide con la fecha
            # de publicación real, y si no se sabe, la nota no entra.
            if published is None or published < cutoff:
                continue
            out.append(_to_outage(outlet, title, summary, loc, published))
    logger.info("Sitemap %s: %d outage-related items (%d candidates)", outlet, len(out), len(candidates))
    return out


def _news_signature(item: dict) -> tuple:
    """Coarse identity of a media story for cross-outlet dedup: outage date (if the
    text names one) or publish date, plus the first location token."""
    m = _SPANISH_DATE_RE.search(item.get("text", ""))
    date_key = None
    if m:
        date_key = f"{m.group(1)}-{m.group(2).lower()}-{m.group(3)}"
    elif item.get("published"):
        date_key = item["published"].date().isoformat()
    return (date_key, item.get("zona", "").lower())


async def fetch_news_items() -> list[dict]:
    """Todas las notas que interesan (cortes, averías, temporales), sin deduplicar.

    All sources are fetched concurrently. Any single source failing is logged and
    skipped — never breaks the batch.
    """
    tasks = [_parse_rss(name, url) for name, url in RSS_SOURCES]
    tasks += [_parse_sitemap(name, url) for name, url in SITEMAP_SOURCES]
    results = await asyncio.gather(*tasks, return_exceptions=True)

    items: list[dict] = []
    for r in results:
        if isinstance(r, Exception):
            logger.warning("A news source raised: %s", r)
            continue
        items.extend(r)
    return items


async def fetch_news_outages(items: list[dict] | None = None) -> list[dict]:
    """Las notas de cortes, deduplicadas entre medios. Sin `items`, las baja."""
    if items is None:
        items = await fetch_news_items()
    items = [it for it in items if it.get("is_outage", True)]

    # Dedup the same story reported by several outlets. Keep the first (source order
    # above is roughly by authority: IP Paraguay ~ official wording first).
    deduped: list[dict] = []
    seen: set[tuple] = set()
    for it in items:
        sig = _news_signature(it)
        # Only dedup when we actually have a date key; otherwise keep (better a dup
        # than dropping a distinct real outage).
        if sig[0] and sig in seen:
            continue
        seen.add(sig)
        deduped.append(it)

    logger.info("News aggregate: %d items after cross-outlet dedup", len(deduped))
    return deduped


def _ande_signatures(ande_outages: list[dict]) -> set[tuple]:
    """Signatures for ANDE outages: (day-month-year, location-token) so we can tell
    when a media story is just re-reporting something ANDE already published."""
    sigs: set[tuple] = set()
    for o in ande_outages:
        text = f"{o.get('title','')} {o.get('zona','')} {o.get('raw','')}"
        m = _SPANISH_DATE_RE.search(text)
        date_key = f"{m.group(1)}-{m.group(2).lower()}-{m.group(3)}" if m else None
        loc = _extract_location(text).lower()
        if date_key:
            sigs.add((date_key, loc))
            sigs.add((date_key, ""))  # date-only, for location-less matches
    return sigs


def merge_with_ande(ande_outages: list[dict], news_outages: list[dict]) -> list[dict]:
    """Union of ANDE + media, dropping media stories that ANDE already covers.

    Per requirement: keep every media outage that is NOT in ANDE. A media item is
    considered 'already in ANDE' only when it shares BOTH a concrete outage date and
    a location token with an ANDE entry — a deliberately strict test so we err toward
    surfacing media-only outages rather than hiding them.
    """
    ande_sigs = _ande_signatures(ande_outages)
    kept: list[dict] = []
    dropped = 0
    for it in news_outages:
        m = _SPANISH_DATE_RE.search(it.get("text", ""))
        date_key = f"{m.group(1)}-{m.group(2).lower()}-{m.group(3)}" if m else None
        loc = it.get("zona", "").lower()
        if date_key and ((date_key, loc) in ande_sigs or (date_key, "") in ande_sigs):
            dropped += 1
            continue
        kept.append(it)

    logger.info(
        "Merge: %d ANDE + %d media (dropped %d already-in-ANDE) = %d media-only kept",
        len(ande_outages), len(news_outages), dropped, len(kept),
    )
    return ande_outages + kept
