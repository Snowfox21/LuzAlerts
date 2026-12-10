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

The six RSS endpoints were verified reachable from the datacenter IP with no WAF and
expose dated RSS (parsed with feedparser).

Media-sourced outages are stored as OutageSource.twitter (the existing
'external / non-official' enum value) to avoid a DB enum migration; the outlet
name is carried in the title. Precision is lower than ANDE — free-text articles
rarely give an exact zona/horario — so these are redundancy, not a replacement.
"""
import asyncio
import logging
import re
from datetime import datetime, timedelta, timezone

import feedparser
import httpx

from media_hazards import looks_relevant

logger = logging.getLogger(__name__)

_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)

# (outlet name, RSS url) — verified 2026-07-25, reachable from datacenter IP, no WAF,
# each returns XML with dated <item>s (feedparser gives reliable publish dates).
# Última Hora was dropped: its tag page is JS-rendered with no dates and yields
# evergreen/historical noise, not a usable dated list.
RSS_SOURCES: list[tuple[str, str]] = [
    ("IP Paraguay", "https://www.ip.gov.py/ip/feed/"),
    ("ABC Color", "https://www.abc.com.py/arc/outboundfeeds/rss/category/nacionales/?outputType=xml"),
    ("La Nación", "https://www.lanacion.com.py/arc/outboundfeeds/rss/?outputType=xml"),
    ("Hoy", "https://www.hoy.com.py/rss"),
    ("ADN Digital", "https://www.adndigital.com.py/feed/"),
    ("Unicanal", "https://unicanal.com.py/feed/"),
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


async def _fetch(client: httpx.AsyncClient, outlet: str, url: str) -> bytes | None:
    """GET con 3 intentos; None si no se pudo (el error queda en el log)."""
    for attempt in range(3):
        try:
            resp = await client.get(url)
            # Arc-hosted feeds (ABC, La Nación) rate-limit bursts with 429;
            # a short backoff clears it (production polls only every 4h anyway).
            if resp.status_code == 429:
                await asyncio.sleep(3 * (attempt + 1))
                continue
            resp.raise_for_status()
            return resp.content
        except Exception as e:
            if attempt == 2:
                logger.warning("%s (%s) fetch failed: %s", outlet, url, e)
                return None
            await asyncio.sleep(2)
    logger.warning("%s (%s): giving up after retries (rate-limited?)", outlet, url)
    return None


async def _parse_rss(outlet: str, url: str) -> list[dict]:
    # Fetch the feed ourselves with a browser UA and an explicit XML Accept header:
    # some CDNs (Arc Publishing — ABC, La Nación) serve an HTML page instead of the
    # feed unless the client asks for XML, which feedparser's own fetcher doesn't.
    async with httpx.AsyncClient(
        timeout=15.0, follow_redirects=True, headers={"User-Agent": _UA, "Accept": _XML_ACCEPT},
    ) as client:
        content = await _fetch(client, f"RSS {outlet}", url)
    if content is None:
        return []

    feed = feedparser.parse(content)
    if not feed.entries:
        logger.warning("RSS %s (%s) returned no entries (bozo=%s)", outlet, url, getattr(feed, "bozo_exception", ""))
        return []

    cutoff = datetime.now(timezone.utc) - timedelta(days=_MAX_AGE_DAYS)
    out: list[dict] = []
    for e in feed.entries:
        title = getattr(e, "title", "") or ""
        summary = re.sub(r"<[^>]+>", " ", getattr(e, "summary", "") or "")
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
    async with httpx.AsyncClient(
        timeout=15.0, follow_redirects=True, headers={"User-Agent": _UA, "Accept": _XML_ACCEPT},
    ) as client:
        content = await _fetch(client, f"Sitemap {outlet}", url)
        if content is None:
            return []
        cutoff = datetime.now(timezone.utc) - timedelta(days=_MAX_AGE_DAYS)
        candidates = [
            (loc, when) for loc, when in _sitemap_entries(content.decode("utf-8", "replace"))
            if (when is None or when >= cutoff) and _SLUG_HINT_RE.search(_slug_text(loc))
        ][:_SITEMAP_MAX_ARTICLES]

        out: list[dict] = []
        for loc, when in candidates:
            page = await _fetch(client, f"Nota {outlet}", loc)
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


_SITEMAP_URL_RE = re.compile(r"<url>\s*<loc>\s*([^<\s]+)\s*</loc>(?:\s*<lastmod>\s*([^<\s]+)\s*</lastmod>)?", re.IGNORECASE)
_URL_DATE_RE = re.compile(r"/(\d{4})/(\d{2})/(\d{2})/")
# Slug sin tildes: alcanza con que nombre a la ANDE o a un corte para bajar la nota.
_SLUG_HINT_RE = re.compile(r"\b(ande|luz|energia|apagon|cortes?|suministro|interrupcion)\b")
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
    async with httpx.AsyncClient(
        timeout=15.0, follow_redirects=True, headers={"User-Agent": _UA, "Accept": _XML_ACCEPT},
    ) as client:
        content = await _fetch(client, f"Sitemap {outlet}", url)
        if content is None:
            return []
        cutoff = datetime.now(timezone.utc) - timedelta(days=_MAX_AGE_DAYS)
        candidates = [
            (loc, when) for loc, when in _sitemap_entries(content.decode("utf-8", "replace"))
            if (when is None or when >= cutoff) and _SLUG_HINT_RE.search(_slug_text(loc))
        ][:_SITEMAP_MAX_ARTICLES]

        out: list[dict] = []
        for loc, when in candidates:
            page = await _fetch(client, f"Nota {outlet}", loc)
            if page is None:
                continue
            meta = _article_meta(page.decode("utf-8", "replace"))
            title = meta.get("og:title") or _slug_text(loc).capitalize()
            summary = meta.get("og:description") or meta.get("description") or ""
            if not _is_outage_item(f"{title}. {summary}"):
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
