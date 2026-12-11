"""Idioma de los textos del servidor (docs/design/idioma.md)."""
import json
import re
from datetime import datetime

import pytest

from app import notifications
from app.i18n import LOCALES, TEXTS, locale_from_header, normalize_locale, tr
from app.models import User, UserReport
from app.report_reminder import reminder_body

SUB = json.dumps({"endpoint": "https://web.push.apple.com/{name}", "keys": {"p256dh": "p", "auth": "a"}})


# ---------- reglas puras ----------

def test_every_text_has_all_locales_and_same_placeholders():
    for key, entry in TEXTS.items():
        assert set(entry) == set(LOCALES), key
        names = {loc: set(re.findall(r"\{(\w+)\}", text)) for loc, text in entry.items()}
        assert names["en"] == names["es"] == names["pt-BR"], key


def test_normalize_locale():
    assert normalize_locale("pt-BR") == "pt-BR"
    assert normalize_locale("pt") == "pt-BR"
    assert normalize_locale("pt_PT") == "pt-BR"
    assert normalize_locale("en-US") == "en"
    assert normalize_locale("es-PY") == "es"
    assert normalize_locale("gn") == "es"  # guaraní: español
    assert normalize_locale(None) == "es"


def test_locale_from_header_takes_first_known_language():
    assert locale_from_header("pt-BR,pt;q=0.9,en;q=0.8") == "pt-BR"
    assert locale_from_header("en") == "en"
    assert locale_from_header("gn-PY, en;q=0.5") == "en"
    assert locale_from_header("fr-FR") == "es"
    assert locale_from_header(None) == "es"


def test_tr_formats_and_falls_back_to_spanish():
    assert tr("en", "push.outage_confirmed.body", place="Villa Morra") == "Outage confirmed in Villa Morra"
    assert tr("xx", "push.outage_near.title") == tr("es", "push.outage_near.title")


def test_reminder_body_in_each_language():
    report = UserReport(created_at=datetime(2026, 11, 17, 0, 0), barrio="Villa Morra", city=None, kind="sin_luz")
    now = datetime(2026, 11, 17, 10, 0)
    assert reminder_body(report, now) == (
        "Hace 10 h reportaste un corte en Villa Morra. Si nadie lo confirma, en 2 h se quita del mapa."
    )
    assert reminder_body(report, now, "en") == (
        "10 h ago you reported an outage in Villa Morra. If no one confirms it, it comes off the map in 2 h."
    )
    assert reminder_body(report, now, "pt-BR") == (
        "Há 10 h você relatou uma queda em Villa Morra. Se ninguém confirmar, ela sai do mapa em 2 h."
    )


# ---------- con base de datos ----------

@pytest.mark.asyncio
async def test_user_locale_saved_and_kept(client):
    device_id = "device-locale-1"
    created = await client.post("/users/", json={"device_id": device_id})
    assert created.json()["locale"] == "es"

    changed = await client.post("/users/", json={"device_id": device_id, "locale": "pt-BR"})
    assert changed.json()["locale"] == "pt-BR"

    # Otro POST sin locale (por ejemplo, el token) no lo cambia.
    kept = await client.post("/users/", json={"device_id": device_id, "fcm_token": "ExponentPushToken[x]"})
    assert kept.json()["locale"] == "pt-BR"

    bad = await client.post("/users/", json={"device_id": device_id, "locale": "fr"})
    assert bad.status_code == 422


@pytest.mark.asyncio
async def test_api_error_follows_accept_language(client):
    device_id = "device-locale-2"
    await client.post("/users/", json={"device_id": device_id})
    res = await client.post(
        "/feedback/",
        # Pasa la validación de largo, pero sin los espacios quedan 4 letras.
        json={"device_id": device_id, "kind": "falla", "text": "hola          \n"},
        headers={"Accept-Language": "en-US,en;q=0.9"},
    )
    assert res.status_code == 422
    assert res.json()["detail"] == "Write at least 10 characters."


@pytest.mark.asyncio
async def test_push_goes_out_in_each_users_language(db, monkeypatch):
    sent = []

    async def fake_web(subscriptions, title, body, data=None):
        sent.extend((sub, title, body) for sub in subscriptions)
        return []

    monkeypatch.setattr(notifications, "_send_web_push", fake_web)
    users = [
        User(device_id=f"loc-{loc}", web_push_subscription=SUB.replace("{name}", loc), latitude=-25.2637,
             longitude=-57.5759, locale=loc)
        for loc in LOCALES
    ]
    db.add_all(users)
    await db.commit()
    try:
        await notifications.notify_users_near_outage(
            db, -25.2637, -57.5759, "CORTE PROGRAMADO VILLA MORRA",
        )
        titles = {json.loads(sub)["endpoint"].rsplit("/", 1)[1]: (title, body) for sub, title, body in sent}
        assert titles["es"] == ("⚡ Corte de luz cercano", "CORTE PROGRAMADO VILLA MORRA")
        assert titles["en"] == ("⚡ Power outage near you", "CORTE PROGRAMADO VILLA MORRA")  # el texto de la ANDE va tal cual
        assert titles["pt-BR"][0] == "⚡ Queda de energia perto de você"

        sent.clear()
        await notifications.notify_users_near_outage(
            db, -25.2637, -57.5759, "Volvió",
            body=notifications.RESOLVED_PUSH_BODY, push_title=notifications.RESOLVED_PUSH_TITLE, resolved=True,
        )
        titles = {json.loads(sub)["endpoint"].rsplit("/", 1)[1]: (title, body) for sub, title, body in sent}
        assert titles["en"] == ("✅ Power restored in your area", "Power has been restored in your area.")
    finally:
        for u in users:
            await db.delete(u)
        await db.commit()
