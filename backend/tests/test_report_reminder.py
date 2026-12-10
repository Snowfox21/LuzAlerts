"""Recordatorio antes de que venza un reporte vecinal (docs/design/recordatorio-reporte.md, modo-temporal.md)."""
from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update

from app import report_reminder
from app.models import User, UserReport
from app.report_reminder import is_quiet_hour, reminder_body, send_report_reminders

# 15:00 UTC = 12:00 en Paraguay: fuera del horario nocturno.
NOON_PY = datetime.now(timezone.utc).replace(tzinfo=None).replace(hour=15, minute=0, second=0, microsecond=0)


@pytest.fixture
def mock_geocoder(monkeypatch):
    async def fake_reverse_geocode(lat: float, lon: float):
        return {"barrio": "Villa Morra", "street": "Avda. Mcal. López", "city": "Asunción"}

    monkeypatch.setattr("app.routers.reports.reverse_geocode", fake_reverse_geocode)


@pytest.fixture
def sent(monkeypatch):
    """Captura los pushes en lugar de mandarlos."""
    calls = []

    async def fake_expo(tokens, title, body, data=None):
        calls.append(("expo", tokens[0], title, body, data))

    async def fake_web(subscriptions, title, body, data=None):
        calls.append(("web", subscriptions[0], title, body, data))
        return []

    monkeypatch.setattr(report_reminder, "_send_expo_push", fake_expo)
    monkeypatch.setattr(report_reminder, "_send_web_push", fake_web)
    return calls


async def _report(client: AsyncClient, db, suffix: str, age_hours: float, *, token=True, now=NOON_PY, lat=-25.61, lon=-57.91):
    device_id = f"device-reminder-{suffix}"
    await client.post("/users/", json={"device_id": device_id})
    res = await client.post("/reports/", json={"device_id": device_id, "latitude": lat, "longitude": lon})
    assert res.status_code == 201, res.text
    report_id = res.json()["id"]
    await db.execute(
        update(UserReport).where(UserReport.id == report_id)
        .values(created_at=now - timedelta(hours=age_hours), barrio="Villa Morra")
    )
    if token:
        await db.execute(
            update(User).where(User.device_id == device_id)
            .values(fcm_token=f"ExponentPushToken[{suffix}]")
        )
    await db.commit()
    return device_id, report_id


async def _row(db, report_id):
    db.expire_all()
    return (await db.execute(select(UserReport).where(UserReport.id == report_id))).scalar_one()


def _for(sent, report_id):
    return [c for c in sent if c[4]["report_id"] == report_id]


@pytest.mark.asyncio
async def test_reminder_once_per_cycle_at_10h(client, db, mock_geocoder, sent, monkeypatch):
    device_id, rid = await _report(client, db, "once", 10.5)

    await send_report_reminders(db, now=NOON_PY)
    calls = _for(sent, rid)
    assert len(calls) == 1
    kind, token, title, body, data = calls[0]
    assert (kind, token, title) == ("expo", "ExponentPushToken[once]", "¿Sigue sin luz?")
    assert body == "Hace 10 h reportaste un corte en Villa Morra. Si nadie lo confirma, en 2 h se quita del mapa."
    assert data == {"type": "report_reminder", "report_id": rid}
    assert (await _row(db, rid)).reminder_sent_at == NOON_PY

    # La hora siguiente no vuelve a salir.
    await send_report_reminders(db, now=NOON_PY + timedelta(hours=1))
    assert len(_for(sent, rid)) == 1

    # «Sigo sin luz» renueva: 10 h después vuelve a preguntar (de noche no sale;
    # acá se ignora para mirar solo el ciclo).
    monkeypatch.setattr(report_reminder, "is_quiet_hour", lambda now: False)
    await db.execute(update(UserReport).where(UserReport.id == rid).values(last_confirmed_at=NOON_PY + timedelta(hours=1)))
    await db.commit()
    await send_report_reminders(db, now=NOON_PY + timedelta(hours=11, minutes=30))
    assert len(_for(sent, rid)) == 2


@pytest.mark.asyncio
async def test_no_reminder_before_10h(client, db, mock_geocoder, sent):
    _, rid = await _report(client, db, "early", 9)
    await send_report_reminders(db, now=NOON_PY)
    assert _for(sent, rid) == []
    assert (await _row(db, rid)).reminder_sent_at is None


@pytest.mark.asyncio
async def test_no_reminder_for_resolved_report(client, db, mock_geocoder, sent):
    device_id, rid = await _report(client, db, "resolved", 10.5)
    res = await client.post(f"/reports/{rid}/resolve", json={"device_id": device_id})
    assert res.status_code == 200
    await send_report_reminders(db, now=NOON_PY)
    assert _for(sent, rid) == []


@pytest.mark.asyncio
async def test_no_reminder_for_expired_reports(client, db, mock_geocoder, sent):
    """Vencido (12 h sin confirmar): no se avisa."""
    _, rid = await _report(client, db, "old", 13)
    await send_report_reminders(db, now=NOON_PY)
    assert _for(sent, rid) == []


@pytest.mark.asyncio
async def test_quiet_hours_no_reminder(client, db, mock_geocoder, sent):
    night = NOON_PY.replace(hour=2)       # 23:00 en Paraguay
    _, rid = await _report(client, db, "night", 10.5, now=night)
    await send_report_reminders(db, now=night)
    assert _for(sent, rid) == []


@pytest.mark.asyncio
async def test_hay_luz_reminder_text(client, db, mock_geocoder, sent):
    device_id = "device-reminder-hayluz"
    await client.post("/users/", json={"device_id": device_id})
    res = await client.post("/reports/", json={"device_id": device_id, "latitude": -25.63, "longitude": -57.93, "kind": "hay_luz"})
    assert res.status_code == 201, res.text
    rid = res.json()["id"]
    await db.execute(update(UserReport).where(UserReport.id == rid).values(created_at=NOON_PY - timedelta(hours=10.5), barrio="Sajonia"))
    await db.execute(update(User).where(User.device_id == device_id).values(fcm_token="ExponentPushToken[hl]"))
    await db.commit()
    await send_report_reminders(db, now=NOON_PY)
    (_, _, title, body, _), = _for(sent, rid)
    assert title == "¿Sigue habiendo luz?"
    assert body == "Hace 10 h marcaste que había luz en Sajonia. Si nadie lo confirma, en 2 h se quita del mapa."


@pytest.mark.asyncio
async def test_muted_user_marked_but_not_notified(client, db, mock_geocoder, sent):
    device_id, rid = await _report(client, db, "muted", 10.5)
    await db.execute(update(User).where(User.device_id == device_id).values(notify_outages=False, notify_resolved=False))
    await db.commit()
    await send_report_reminders(db, now=NOON_PY)
    assert _for(sent, rid) == []
    assert (await _row(db, rid)).reminder_sent_at == NOON_PY


@pytest.mark.asyncio
async def test_web_push_for_pwa_author(client, db, mock_geocoder, sent):
    device_id, rid = await _report(client, db, "pwa", 10.5, token=False)
    await db.execute(update(User).where(User.device_id == device_id).values(web_push_subscription='{"endpoint":"https://push.example/x"}'))
    await db.commit()
    await send_report_reminders(db, now=NOON_PY)
    assert [c[0] for c in _for(sent, rid)] == ["web"]


def test_quiet_hours_boundaries():
    base = datetime(2026, 11, 19)
    assert is_quiet_hour(base.replace(hour=1))        # 22:00 PY
    assert is_quiet_hour(base.replace(hour=10, minute=59))  # 07:59 PY
    assert not is_quiet_hour(base.replace(hour=11))   # 08:00 PY
    assert not is_quiet_hour(base.replace(hour=0, minute=59))  # 21:59 PY


def test_body_without_place_and_last_hour():
    report = UserReport(created_at=datetime(2026, 11, 17, 0, 0), barrio=None, city=None, kind="sin_luz")
    now = datetime(2026, 11, 17, 11, 0)
    assert reminder_body(report, now) == "Hace 11 h reportaste un corte. Si nadie lo confirma, en 1 h se quita del mapa."
