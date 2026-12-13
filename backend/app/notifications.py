import asyncio
import json
import logging
from collections.abc import Sequence

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.i18n import Localized, format_duration, normalize_locale, text_for, tr

logger = logging.getLogger(__name__)

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"
NOTIFY_RADIUS_M = 5000  # 5 km, радиус по умолчанию (users.notify_radius_m)


# Cada uno arma el texto en el idioma de quien recibe el push (users.locale).
def DEFAULT_PUSH_TITLE(locale: str) -> str:
    return tr(locale, "push.outage_near.title")


def RESOLVED_PUSH_TITLE(locale: str) -> str:
    return tr(locale, "push.restored.title")


def RESOLVED_PUSH_BODY(locale: str) -> str:
    return tr(locale, "push.restored.body")


def resolved_push_body(minutes: float | None) -> Localized:
    """Cuerpo del push «volvió la luz»: con cuánto duró el corte, si se sabe."""
    if minutes is None or minutes <= 0:
        return RESOLVED_PUSH_BODY
    return lambda locale: tr(locale, "push.restored.body_duration", time=format_duration(minutes))


def _points_wkt(points) -> str:
    """WKT de un MULTIPOINT a partir de pares (lat, lon)."""
    return "MULTIPOINT(" + ", ".join(f"({float(lon)} {float(lat)})" for lat, lon in points) + ")"


def _near_clause(param: str) -> str:
    """SQL: el usuario `u` tiene su punto base o un lugar seguido cerca de :param.

    :param es un MULTIPOINT; ST_DWithin mide hasta el punto más cercano.
    """
    return f"""(
                (
                  u.latitude IS NOT NULL
                  AND u.longitude IS NOT NULL
                  AND ST_DWithin(
                    ST_SetSRID(ST_MakePoint(u.longitude, u.latitude), 4326)::geography,
                    ST_GeogFromText(:{param}),
                    COALESCE(u.notify_radius_m, :default_radius_m)
                  )
                )
                OR EXISTS (
                  SELECT 1 FROM tracked_places p
                  WHERE p.user_id = u.id
                    AND p.enabled
                    AND ST_DWithin(
                      ST_SetSRID(ST_MakePoint(p.longitude, p.latitude), 4326)::geography,
                      ST_GeogFromText(:{param}),
                      p.radius_m
                    )
                )
              )"""


async def notify_users_near_outage(
    session: AsyncSession,
    lat: float,
    lon: float,
    title: str,
    body: Localized | None = None,
    push_title: Localized = DEFAULT_PUSH_TITLE,
    resolved: bool = False,
    extra_points: Sequence[tuple[float, float]] = (),
    exclude_points: Sequence[tuple[float, float]] = (),
) -> None:
    """Find users within their notify radius of (lat, lon) and send them a push notification.

    Радиус и типы пушей — личные настройки устройства (notify_radius_m,
    notify_outages / notify_resolved). resolved=True — пуш "вернулся свет".

    Два канала параллельно: Expo Push (нативный Android, fcm_token) и
    Web Push (PWA на iOS, web_push_subscription). Один SELECT на оба.

    extra_points: más puntos (lat, lon) del mismo evento. Un corte vecinal
    confirmado abarca una ciudad entera, así que se avisa a quien esté cerca
    de cualquiera de sus reportes; cada usuario recibe un solo push.
    exclude_points: puntos (lat, lon) por los que ya se avisó antes. Quien
    esté cerca de alguno de ellos no recibe el push otra vez.

    push_title y body pueden ser funciones del idioma: cada usuario recibe el
    push en el suyo (users.locale). `title` es lo que publicó la fuente (la
    ANDE, por ejemplo) y va tal cual cuando no hay body.
    """
    # Колонка выбирается кодом, не из ввода — f-string здесь безопасен.
    pref_column = "notify_resolved" if resolved else "notify_outages"
    params = {
        "target": _points_wkt([(lat, lon), *extra_points]),
        "default_radius_m": NOTIFY_RADIUS_M,
    }
    exclude_sql = ""
    if exclude_points:
        params["excluded"] = _points_wkt(exclude_points)
        exclude_sql = f"AND NOT {_near_clause('excluded')}"
    # Устройство получает пуш, если отключение в его радиусе от основной
    # точки ИЛИ от любого включенного отслеживаемого места (у места свой
    # радиус, tracked_places.radius_m). Выборка
    # идет по users, поэтому при нескольких совпадениях пуш все равно один.
    result = await session.execute(
        text(f"""
            SELECT u.fcm_token, u.web_push_subscription, u.locale FROM users u
            WHERE (u.fcm_token IS NOT NULL OR u.web_push_subscription IS NOT NULL)
              AND u.{pref_column}
              AND {_near_clause('target')}
              {exclude_sql}
        """),
        params,
    )
    rows = result.all()
    if not rows:
        logger.info("No users to notify near (%.4f, %.4f)", lat, lon)
        return

    # Un envío por idioma: el mismo push, con el texto de cada uno.
    by_locale: dict[str, tuple[list[str], list[str]]] = {}
    for token, web_sub, locale in rows:
        tokens, web_subs = by_locale.setdefault(normalize_locale(locale), ([], []))
        if token:
            tokens.append(token)
        if web_sub:
            web_subs.append(web_sub)

    data = {"lat": lat, "lon": lon}
    expired: list[str] = []
    for locale, (tokens, web_subs) in by_locale.items():
        push_title_text = text_for(push_title, locale)
        body_text = text_for(body, locale) if body is not None else title
        if tokens:
            logger.info("Sending push to %d users (%s) near (%.4f, %.4f)", len(tokens), locale, lat, lon)
            await _send_expo_push(tokens=tokens, title=push_title_text, body=body_text, data=data)
        if web_subs:
            logger.info("Sending web push to %d PWA users (%s) near (%.4f, %.4f)", len(web_subs), locale, lat, lon)
            expired += await _send_web_push(subscriptions=web_subs, title=push_title_text, body=body_text, data=data)
    if expired:
        await _drop_web_push_subscriptions(session, expired)


async def _send_expo_push(
    tokens: list[str],
    title: str,
    body: str,
    data: dict | None = None,
) -> None:
    messages = [
        {"to": token, "title": title, "body": body, "sound": "default", "data": data or {}}
        for token in tokens
        if token.startswith("ExponentPushToken[")
    ]
    if not messages:
        return

    async with httpx.AsyncClient(timeout=15) as client:
        # Expo accepts up to 100 messages per request
        for i in range(0, len(messages), 100):
            batch = messages[i : i + 100]
            try:
                resp = await client.post(
                    EXPO_PUSH_URL,
                    json=batch,
                    headers={
                        "Content-Type": "application/json",
                        "Accept": "application/json",
                    },
                )
                resp.raise_for_status()
                logger.debug("Expo push response: %s", resp.json())
            except Exception as exc:
                logger.error("Failed to send push batch: %s", exc)


async def _send_web_push(
    subscriptions: list[str],
    title: str,
    body: str,
    data: dict | None = None,
) -> list[str]:
    """Отправить Web Push каждой подписке. Возвращает протухшие (404/410).

    pywebpush синхронный (requests), поэтому каждый вызов уходит в поток,
    чтобы не блокировать event loop.
    """
    if not settings.VAPID_PRIVATE_KEY:
        logger.warning("VAPID_PRIVATE_KEY not set, skipping %d web push", len(subscriptions))
        return []
    # Ленивый импорт: этот модуль тянет и scraper. Если в его образе
    # pywebpush не окажется, упасть должна только web push ветка, а не
    # весь импорт вместе с рабочим Expo Push.
    try:
        from pywebpush import WebPushException, webpush
    except ImportError:
        logger.error("pywebpush not installed, skipping %d web push", len(subscriptions))
        return []

    payload = json.dumps({"title": title, "body": body, "data": data or {}})
    expired: list[str] = []

    async def send_one(raw: str) -> None:
        try:
            subscription_info = json.loads(raw)
        except ValueError:
            expired.append(raw)
            return
        try:
            await asyncio.to_thread(
                webpush,
                subscription_info=subscription_info,
                data=payload,
                vapid_private_key=settings.VAPID_PRIVATE_KEY,
                vapid_claims={"sub": settings.VAPID_SUBJECT},
                ttl=60 * 60,
                timeout=15,
            )
        except WebPushException as exc:
            status = exc.response.status_code if exc.response is not None else None
            if status in (404, 410):
                expired.append(raw)
            else:
                logger.error("Failed to send web push (status %s): %s", status, exc)
        except Exception as exc:
            logger.error("Failed to send web push: %s", exc)

    await asyncio.gather(*(send_one(raw) for raw in subscriptions))
    return expired


async def _drop_web_push_subscriptions(session: AsyncSession, subscriptions: list[str]) -> None:
    """Удалить подписки, которые push-сервис объявил несуществующими."""
    try:
        await session.execute(
            text("UPDATE users SET web_push_subscription = NULL WHERE web_push_subscription = ANY(:subs)"),
            {"subs": subscriptions},
        )
        await session.commit()
        logger.info("Dropped %d expired web push subscriptions", len(subscriptions))
    except Exception as exc:
        logger.error("Failed to drop expired web push subscriptions: %s", exc)
