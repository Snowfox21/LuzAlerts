"""Автозакрытие отключений ANDE по scheduled_end — в местном времени Парагвая."""
from datetime import timedelta

import pytest
from sqlalchemy import select

import processor
from app.models import Outage, OutageSource, OutageStatus


@pytest.mark.asyncio
async def test_mark_resolved_uses_paraguay_time(db, monkeypatch):
    pushes = []

    async def fake_notify(session, lat, lon, title, body=None, push_title=None, resolved=False):
        pushes.append((title, resolved))

    monkeypatch.setattr("app.notifications.notify_users_near_outage", fake_notify)

    now_py = processor.paraguay_now()
    # Кончится через час по местному времени. По UTC это уже "прошлое" —
    # раньше такое отключение закрывалось на 3 часа раньше срока.
    ongoing = Outage(source=OutageSource.ande_official, status=OutageStatus.planned, title="Sigue",
                     latitude=-25.3, longitude=-57.6, scheduled_end=now_py + timedelta(hours=1))
    finished = Outage(source=OutageSource.ande_official, status=OutageStatus.planned, title="Terminó",
                      latitude=-25.3, longitude=-57.6, scheduled_end=now_py - timedelta(minutes=5))
    db.add_all([ongoing, finished])
    await db.commit()
    try:
        await processor.mark_resolved_outages()
        rows = {o.title: o.status for o in (await db.execute(
            select(Outage).where(Outage.id.in_([ongoing.id, finished.id])).execution_options(populate_existing=True)
        )).scalars()}
        assert rows == {"Sigue": OutageStatus.planned, "Terminó": OutageStatus.resolved}
        assert pushes == [("Terminó", True)]
    finally:
        for o in (ongoing, finished):
            await db.delete(o)
        await db.commit()


@pytest.mark.asyncio
async def test_mark_resolved_push_says_how_long(db, monkeypatch):
    """El push «volvió la luz» dice cuánto duró el corte (contador-temporal.md)."""
    bodies = []

    async def fake_notify(session, lat, lon, title, body=None, push_title=None, resolved=False):
        bodies.append((title, body("es"), body("en")))

    monkeypatch.setattr("app.notifications.notify_users_near_outage", fake_notify)
    # Sesiones de prueba (NullPool): el pool de la app queda atado al loop del test anterior.
    from app import database
    from tests.conftest import TestingSessionLocal
    monkeypatch.setattr(database, "AsyncSessionLocal", TestingSessionLocal)

    now_py = processor.paraguay_now()
    with_start = Outage(source=OutageSource.ande_official, status=OutageStatus.active, title="Con horario",
                        latitude=-25.3, longitude=-57.6,
                        scheduled_start=now_py - timedelta(hours=9, minutes=45),
                        scheduled_end=now_py - timedelta(minutes=5))
    no_start = Outage(source=OutageSource.ande_official, status=OutageStatus.active, title="Sin inicio",
                      latitude=-25.3, longitude=-57.6, scheduled_end=now_py - timedelta(minutes=5))
    db.add_all([with_start, no_start])
    await db.commit()
    try:
        await processor.mark_resolved_outages()
        got = dict((t, (es, en)) for t, es, en in bodies)
        assert got["Con horario"] == ("Volvió la luz después de 9 h 40 min de corte.",
                                      "Power is back after a 9 h 40 min outage.")
        assert got["Sin inicio"] == ("La energía ha sido restaurada en tu área.",
                                     "Power has been restored in your area.")
    finally:
        for o in (with_start, no_start):
            await db.delete(o)
        await db.commit()


def test_outage_minutes_rejects_odd_schedules():
    from datetime import datetime
    t0 = datetime(2026, 12, 13, 8, 0)
    assert processor.outage_minutes(t0, t0 + timedelta(hours=2)) == 120
    assert processor.outage_minutes(None, t0) is None
    assert processor.outage_minutes(t0, t0 - timedelta(minutes=1)) is None
    assert processor.outage_minutes(t0, t0 + timedelta(days=4)) is None


def test_format_duration_matches_app():
    from app.i18n import format_duration
    assert [format_duration(m) for m in (0.2, 43, 60, 130, 300)] == ["1 min", "43 min", "1 h", "2 h 10 min", "5 h"]
