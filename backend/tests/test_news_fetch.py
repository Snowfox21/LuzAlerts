"""news_sources._Fetcher: directo primero y túnel SOCKS si el host contesta 429/403."""
import httpx
import pytest

import news_sources

FEED = "https://www.abc.com.py/arc/outboundfeeds/rss/?outputType=xml"
NOTE = "https://www.abc.com.py/nacionales/2026/12/10/corte-de-luz/"
PROXY = "socks5://172.18.0.1:1080"


@pytest.fixture
def transports(monkeypatch):
    """Cambia la red real por dos MockTransport: el directo y el del túnel."""
    calls = {"direct": [], "tunnel": []}
    answers = {"direct": [], "tunnel": []}
    sleeps = []

    def make(kind):
        def handler(request: httpx.Request) -> httpx.Response:
            calls[kind].append(str(request.url))
            return answers[kind].pop(0) if answers[kind] else httpx.Response(200, content=b"<rss/>")
        return httpx.MockTransport(handler)

    real_client = httpx.AsyncClient

    def fake_client(*args, proxy=None, **kwargs):
        return real_client(*args, transport=make("tunnel" if proxy else "direct"), **kwargs)

    async def fake_sleep(seconds):
        sleeps.append(seconds)

    monkeypatch.setattr(news_sources.httpx, "AsyncClient", fake_client)
    monkeypatch.setattr(news_sources.asyncio, "sleep", fake_sleep)
    monkeypatch.setattr(news_sources, "_FALLBACK_PROXY", PROXY)
    return calls, answers, sleeps


async def test_direct_ok_never_touches_tunnel(transports):
    calls, _, _ = transports
    async with news_sources._Fetcher() as f:
        assert await f.fetch("RSS ABC", FEED) == b"<rss/>"
    assert calls == {"direct": [FEED], "tunnel": []}


@pytest.mark.parametrize("status", [429, 403])
async def test_blocked_direct_goes_through_tunnel_once(transports, status):
    calls, answers, sleeps = transports
    answers["direct"].append(httpx.Response(status))
    async with news_sources._Fetcher() as f:
        assert await f.fetch("RSS ABC", FEED) == b"<rss/>"
        # El host ya quedó marcado: la nota siguiente va derecho por el túnel.
        assert await f.fetch("Nota ABC", NOTE) == b"<rss/>"
    assert calls == {"direct": [FEED], "tunnel": [FEED, NOTE]}
    assert sleeps == []  # ningún reintento directo inútil


async def test_tunnel_429_waits_retry_after_once(transports):
    calls, answers, sleeps = transports
    answers["direct"].append(httpx.Response(429))
    answers["tunnel"] += [httpx.Response(429, headers={"Retry-After": "7"}), httpx.Response(429)]
    async with news_sources._Fetcher() as f:
        assert await f.fetch("RSS ABC", FEED) is None
    assert len(calls["tunnel"]) == 2
    assert sleeps == [7.0]


async def test_long_retry_after_is_not_awaited(transports):
    calls, answers, sleeps = transports
    answers["direct"].append(httpx.Response(429))
    answers["tunnel"].append(httpx.Response(429, headers={"Retry-After": "3600"}))
    async with news_sources._Fetcher() as f:
        assert await f.fetch("RSS ABC", FEED) is None
    assert len(calls["tunnel"]) == 1
    assert sleeps == []


async def test_no_fallback_configured(transports, monkeypatch):
    calls, answers, _ = transports
    monkeypatch.setattr(news_sources, "_FALLBACK_PROXY", None)
    answers["direct"].append(httpx.Response(429))
    async with news_sources._Fetcher() as f:
        assert await f.fetch("RSS ABC", FEED) is None
    assert calls == {"direct": [FEED], "tunnel": []}


async def test_not_found_is_not_retried_via_tunnel(transports):
    calls, answers, _ = transports
    answers["direct"].append(httpx.Response(404))
    async with news_sources._Fetcher() as f:
        assert await f.fetch("RSS X", FEED) is None
    assert calls == {"direct": [FEED], "tunnel": []}


async def test_transient_5xx_is_retried_directly(transports):
    calls, answers, sleeps = transports
    answers["direct"] += [httpx.Response(503), httpx.Response(502)]
    async with news_sources._Fetcher() as f:
        assert await f.fetch("RSS ABC", FEED) == b"<rss/>"
    assert calls == {"direct": [FEED] * 3, "tunnel": []}
    assert sleeps == [2, 2]


async def test_persistent_5xx_gives_up_after_three_tries(transports):
    calls, answers, _ = transports
    answers["direct"] += [httpx.Response(503)] * 3
    async with news_sources._Fetcher() as f:
        assert await f.fetch("RSS ABC", FEED) is None
    assert calls == {"direct": [FEED] * 3, "tunnel": []}


def test_retry_after_http_date_in_past_is_zero():
    resp = httpx.Response(429, headers={"Retry-After": "Wed, 21 Oct 2015 07:28:00 GMT"})
    assert news_sources._retry_after_seconds(resp, default=5.0) == 0.0


async def test_rss_summary_decodes_html_entities(monkeypatch):
    """La bajada del RSS llega sin entidades HTML («&#8230;», «&nbsp;»)."""
    from datetime import datetime, timezone
    pub = datetime.now(timezone.utc).strftime("%a, %d %b %Y %H:%M:%S +0000")
    rss = f"""<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>
<item><title>Corte de luz en Capiat&#225;</title><pubDate>{pub}</pubDate>
<link>https://example.com/nota</link>
<description><![CDATA[<p>La ANDE anuncia corte de luz en el barrio Cerrito&nbsp;de Capiat&aacute;, hay miles de familias &#8230;</p>]]></description>
</item></channel></rss>""".encode()

    async def fake_fetch(self, label, url):
        return rss

    monkeypatch.setattr(news_sources._Fetcher, "fetch", fake_fetch)
    items = await news_sources._parse_rss("Prueba", "https://example.com/feed")
    assert len(items) == 1
    raw = items[0]["raw"]
    assert "&" not in raw
    assert raw.endswith("familias …")
    assert "Cerrito de Capiatá" in raw
