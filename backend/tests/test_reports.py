from datetime import timedelta

import pytest
from httpx import AsyncClient

from app.config import settings
from app.crowdsource import auto_resolve_expired_reports
from app.report_lifecycle import expires_at

@pytest.fixture
def mock_geocoder(monkeypatch):
    async def mock_reverse_geocode(lat: float, lon: float):
        # Если координаты Асунсьона, возвращаем мок
        if -26.0 < lat < -25.0 and -58.0 < lon < -57.0:
            return {"barrio": "Villa Morra", "street": "Av. Mariscal Lopez", "city": "Asunción"}
        return {"barrio": None, "street": None, "city": None}
    
    monkeypatch.setattr("app.routers.reports.reverse_geocode", mock_reverse_geocode)


@pytest.mark.asyncio
async def test_create_report_unregistered_user(client: AsyncClient, mock_geocoder):
    payload = {
        "device_id": "unregistered_device",
        "latitude": -25.2866,
        "longitude": -57.6333,
        "comment": "Sin luz!"
    }
    response = await client.post("/reports/", json=payload)
    assert response.status_code == 404
    assert response.json()["detail"] == "Usuario no encontrado. Regístrese primero."


@pytest.mark.asyncio
async def test_create_report(client: AsyncClient, normal_user, mock_geocoder):
    payload = {
        "device_id": normal_user.device_id,
        "latitude": -25.2866,
        "longitude": -57.6333,
        "comment": "Sin luz!"
    }
    response = await client.post("/reports/", json=payload)
    assert response.status_code == 201
    data = response.json()
    assert data["latitude"] == -25.2866
    assert data["barrio"] == "Villa Morra"
    assert data["confirmed"] is False


@pytest.mark.asyncio
async def test_crowdsource_validation(client: AsyncClient, db, mock_geocoder):
    # Создать 3 пользователей
    users = []
    for i in range(3):
        res = await client.post("/users/", json={"device_id": f"device-test-cs-{i}"})
        users.append(res.json()["device_id"])
    
    # 1-й репорт (не подтвержден)
    p1 = {"device_id": users[0], "latitude": -25.3001, "longitude": -57.6501}
    r1 = await client.post("/reports/", json=p1)
    assert r1.json()["confirmed"] is False
    # El contador cuenta el propio reporte y se ve aun antes del umbral.
    assert r1.json()["confirmation_count"] == 1
    assert r1.json()["confirmation_threshold"] == settings.REPORT_THRESHOLD
    
    # 2-й репорт (не подтвержден)
    p2 = {"device_id": users[1], "latitude": -25.3002, "longitude": -57.6502} # Рядом
    r2 = await client.post("/reports/", json=p2)
    assert r2.json()["confirmed"] is False
    assert r2.json()["confirmation_count"] == 2
    
    # 3-й репорт (трешхолд достигнут -> все должны стать confirmed)
    p3 = {"device_id": users[2], "latitude": -25.3003, "longitude": -57.6503}
    r3 = await client.post("/reports/", json=p3)
    
    # Этот репорт уже возвращается как confirmed = True
    assert r3.json()["confirmed"] is True
    
    # Проверим через GET /reports
    res_get = await client.get("/reports/?latitude=-25.3001&longitude=-57.6501&radius_m=1000")
    reports = res_get.json()
    assert len(reports) >= 3
    for rep in reports:
        if rep["latitude"] in [-25.3001, -25.3002, -25.3003]:
            assert rep["confirmed"] is True


# ---------- Cerrar reporte propio: POST /reports/{id}/resolve ----------

async def _create_user_and_report(client: AsyncClient, suffix: str, lat: float, lon: float):
    device_id = f"device-resolve-{suffix}"
    await client.post("/users/", json={"device_id": device_id})
    res = await client.post("/reports/", json={"device_id": device_id, "latitude": lat, "longitude": lon})
    assert res.status_code == 201, res.text
    return device_id, res.json()


@pytest.mark.asyncio
async def test_report_out_has_resolved_fields(client: AsyncClient, mock_geocoder):
    _, report = await _create_user_and_report(client, "fields", -25.4101, -57.7101)
    assert report["resolved"] is False
    assert report["resolved_at"] is None
    # created_at отдается как tz-aware ISO с суффиксом Z
    assert report["created_at"].endswith("Z")
    assert "device_id" not in report


@pytest.mark.asyncio
async def test_resolve_own_report(client: AsyncClient, mock_geocoder):
    device_id, report = await _create_user_and_report(client, "own", -25.4201, -57.7201)

    res = await client.post(f"/reports/{report['id']}/resolve", json={"device_id": device_id})
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["id"] == report["id"]
    assert data["resolved"] is True
    assert data["resolved_at"] is not None
    assert data["resolved_at"].endswith("Z")


@pytest.mark.asyncio
async def test_resolve_foreign_report_forbidden(client: AsyncClient, mock_geocoder):
    _, report = await _create_user_and_report(client, "victim", -25.4301, -57.7301)
    await client.post("/users/", json={"device_id": "device-resolve-attacker"})

    res = await client.post(f"/reports/{report['id']}/resolve", json={"device_id": "device-resolve-attacker"})
    assert res.status_code == 403

    # Метка осталась активной
    check = await client.get(f"/reports/{report['id']}")
    assert check.json()["resolved"] is False


@pytest.mark.asyncio
async def test_resolve_unknown_device_forbidden(client: AsyncClient, mock_geocoder):
    _, report = await _create_user_and_report(client, "unknown", -25.4351, -57.7351)
    res = await client.post(f"/reports/{report['id']}/resolve", json={"device_id": "device-never-registered"})
    assert res.status_code == 403


@pytest.mark.asyncio
async def test_resolve_missing_report_404(client: AsyncClient):
    res = await client.post("/reports/99999999/resolve", json={"device_id": "whatever"})
    assert res.status_code == 404


@pytest.mark.asyncio
async def test_resolve_is_idempotent(client: AsyncClient, mock_geocoder):
    device_id, report = await _create_user_and_report(client, "idem", -25.4401, -57.7401)

    first = await client.post(f"/reports/{report['id']}/resolve", json={"device_id": device_id})
    assert first.status_code == 200
    second = await client.post(f"/reports/{report['id']}/resolve", json={"device_id": device_id})
    assert second.status_code == 200
    assert second.json()["resolved"] is True
    assert second.json()["resolved_at"] == first.json()["resolved_at"]


@pytest.mark.asyncio
async def test_resolved_report_disappears_from_list(client: AsyncClient, mock_geocoder):
    device_id, report = await _create_user_and_report(client, "list", -25.4501, -57.7501)

    before = await client.get("/reports/?latitude=-25.4501&longitude=-57.7501&radius_m=500")
    assert report["id"] in [r["id"] for r in before.json()]

    res = await client.post(f"/reports/{report['id']}/resolve", json={"device_id": device_id})
    assert res.status_code == 200

    after = await client.get("/reports/?latitude=-25.4501&longitude=-57.7501&radius_m=500")
    assert report["id"] not in [r["id"] for r in after.json()]

    # По прямой ссылке метка по-прежнему доступна, но помечена закрытой
    detail = await client.get(f"/reports/{report['id']}")
    assert detail.status_code == 200
    assert detail.json()["resolved"] is True


# ---------- Авторство: is_mine ----------

@pytest.mark.asyncio
async def test_is_mine_true_for_own_device(client: AsyncClient, mock_geocoder):
    device_id, report = await _create_user_and_report(client, "mine-own", -25.4601, -57.7601)

    # В списке
    res = await client.get(
        f"/reports/?latitude=-25.4601&longitude=-57.7601&radius_m=200&device_id={device_id}"
    )
    assert res.status_code == 200
    mine = [r for r in res.json() if r["id"] == report["id"]]
    assert len(mine) == 1
    assert mine[0]["is_mine"] is True
    assert "device_id" not in mine[0]

    # По id
    detail = await client.get(f"/reports/{report['id']}?device_id={device_id}")
    assert detail.status_code == 200
    assert detail.json()["is_mine"] is True
    assert "device_id" not in detail.json()


@pytest.mark.asyncio
async def test_is_mine_false_for_foreign_device(client: AsyncClient, mock_geocoder):
    _, report = await _create_user_and_report(client, "mine-foreign", -25.4701, -57.7701)
    other = "device-is-mine-stranger"
    await client.post("/users/", json={"device_id": other})

    res = await client.get(
        f"/reports/?latitude=-25.4701&longitude=-57.7701&radius_m=200&device_id={other}"
    )
    mine = [r for r in res.json() if r["id"] == report["id"]]
    assert len(mine) == 1
    assert mine[0]["is_mine"] is False
    assert "device_id" not in mine[0]

    detail = await client.get(f"/reports/{report['id']}?device_id={other}")
    assert detail.json()["is_mine"] is False

    # Незарегистрированное устройство — тоже не автор
    unknown = await client.get(f"/reports/{report['id']}?device_id=device-never-seen")
    assert unknown.json()["is_mine"] is False


@pytest.mark.asyncio
async def test_is_mine_false_without_param(client: AsyncClient, mock_geocoder):
    """Старый клиент, который не шлет device_id, получает is_mine=false везде."""
    device_id, report = await _create_user_and_report(client, "mine-noparam", -25.4801, -57.7801)

    res = await client.get("/reports/?latitude=-25.4801&longitude=-57.7801&radius_m=200")
    assert res.status_code == 200
    for r in res.json():
        assert r["is_mine"] is False
        assert "device_id" not in r

    detail = await client.get(f"/reports/{report['id']}")
    assert detail.status_code == 200
    assert detail.json()["is_mine"] is False
    assert "device_id" not in detail.json()

    # А с device_id автора — true, тот же самый репорт
    with_id = await client.get(f"/reports/{report['id']}?device_id={device_id}")
    assert with_id.json()["is_mine"] is True


@pytest.mark.asyncio
async def test_is_mine_true_on_create_and_resolve(client: AsyncClient, mock_geocoder):
    device_id, report = await _create_user_and_report(client, "mine-create", -25.4901, -57.7901)
    assert report["is_mine"] is True
    assert "device_id" not in report

    res = await client.post(f"/reports/{report['id']}/resolve", json={"device_id": device_id})
    assert res.status_code == 200
    assert res.json()["is_mine"] is True
    assert "device_id" not in res.json()


# ---------- Автозакрытие по сроку (REPORT_AUTO_RESOLVE_HOURS) ----------

async def _age_report(db, report_id: int, hours: float):
    """Состарить метку: отодвинуть created_at на N часов назад."""
    from sqlalchemy import update
    from app.models import UserReport
    from app.report_lifecycle import utcnow_naive

    await db.execute(
        update(UserReport)
        .where(UserReport.id == report_id)
        .values(created_at=utcnow_naive() - timedelta(hours=hours))
    )
    await db.commit()


async def _get_report_row(db, report_id: int):
    from sqlalchemy import select
    from app.models import UserReport

    return (
        await db.execute(select(UserReport).where(UserReport.id == report_id))
    ).scalar_one()


@pytest.mark.asyncio
async def test_fresh_report_stays_in_list(client: AsyncClient, db, mock_geocoder):
    """Метка младше срока жизни остается активной."""
    _, report = await _create_user_and_report(client, "ttl-fresh", -25.5101, -57.8101)
    await _age_report(db, report["id"], settings.REPORT_AUTO_RESOLVE_HOURS - 1)

    res = await client.get("/reports/?latitude=-25.5101&longitude=-57.8101&radius_m=200")
    assert report["id"] in [r["id"] for r in res.json()]

    detail = await client.get(f"/reports/{report['id']}")
    assert detail.json()["resolved"] is False
    assert detail.json()["resolved_reason"] is None


@pytest.mark.asyncio
async def test_expired_report_hidden_from_list_and_resolved_by_id(
    client: AsyncClient, db, mock_geocoder
):
    """Просроченная метка пропадает из списка и по id отдается закрытой.

    Проверяется до прогона фоновой задачи — работает защита на чтении.
    """
    _, report = await _create_user_and_report(client, "ttl-expired", -25.5201, -57.8201)
    await _age_report(db, report["id"], settings.REPORT_AUTO_RESOLVE_HOURS + 1)

    res = await client.get("/reports/?latitude=-25.5201&longitude=-57.8201&radius_m=200")
    assert report["id"] not in [r["id"] for r in res.json()]

    detail = await client.get(f"/reports/{report['id']}")
    assert detail.status_code == 200
    assert detail.json()["resolved"] is True
    assert detail.json()["resolved_reason"] == "auto"
    assert detail.json()["resolved_at"].endswith("Z")

    # В БД метка при этом еще не тронута — оверлей только на чтении.
    assert (await _get_report_row(db, report["id"])).resolved_at is None


@pytest.mark.asyncio
async def test_expired_report_excluded_from_confirmation(
    client: AsyncClient, db, mock_geocoder
):
    """Просроченные метки не участвуют в подтверждении по threshold."""
    lat, lon = -25.5301, -57.8301
    ids = []
    for i in range(settings.REPORT_THRESHOLD - 1):
        _, rep = await _create_user_and_report(client, f"ttl-conf-{i}", lat + i * 0.0001, lon)
        ids.append(rep["id"])
    for rid in ids:
        await _age_report(db, rid, settings.REPORT_AUTO_RESOLVE_HOURS + 1)

    # Свежая метка рядом: соседей "живых" нет, threshold не должен сработать
    _, fresh = await _create_user_and_report(client, "ttl-conf-fresh", lat + 0.0005, lon)
    assert fresh["confirmed"] is False


@pytest.mark.asyncio
async def test_auto_resolve_task_closes_expired(client: AsyncClient, db, mock_geocoder):
    """Задача проставляет resolved_at = created_at + срок, а не время прогона."""
    _, report = await _create_user_and_report(client, "ttl-task", -25.5401, -57.8401)
    await _age_report(db, report["id"], settings.REPORT_AUTO_RESOLVE_HOURS + 5)

    closed = await auto_resolve_expired_reports(db)
    assert closed >= 1

    row = await _get_report_row(db, report["id"])
    assert row.resolved_at == expires_at(row)
    assert row.resolved_reason == "auto"
    assert row.is_active is False


@pytest.mark.asyncio
async def test_auto_resolve_keeps_manual_resolved_at(client: AsyncClient, db, mock_geocoder):
    """Закрытую вручную метку задача не перезаписывает."""
    device_id, report = await _create_user_and_report(client, "ttl-manual", -25.5501, -57.8501)
    res = await client.post(f"/reports/{report['id']}/resolve", json={"device_id": device_id})
    assert res.status_code == 200
    manual_resolved_at = res.json()["resolved_at"]

    await _age_report(db, report["id"], settings.REPORT_AUTO_RESOLVE_HOURS + 10)
    await auto_resolve_expired_reports(db)

    detail = await client.get(f"/reports/{report['id']}")
    assert detail.json()["resolved_at"] == manual_resolved_at
    assert detail.json()["resolved_reason"] == "author"


@pytest.mark.asyncio
async def test_auto_resolve_is_idempotent(client: AsyncClient, db, mock_geocoder):
    """Повторный прогон ничего не меняет и никого не закрывает повторно."""
    _, report = await _create_user_and_report(client, "ttl-idem", -25.5601, -57.8601)
    await _age_report(db, report["id"], settings.REPORT_AUTO_RESOLVE_HOURS + 2)

    await auto_resolve_expired_reports(db)
    first = (await _get_report_row(db, report["id"])).resolved_at
    assert first is not None

    second_run = await auto_resolve_expired_reports(db)
    assert second_run == 0
    assert (await _get_report_row(db, report["id"])).resolved_at == first


@pytest.mark.asyncio
async def test_create_report_same_client_ref_is_not_duplicated(client: AsyncClient, db, normal_user, mock_geocoder):
    """Un aviso guardado sin señal que se manda dos veces deja un solo reporte."""
    from sqlalchemy import func, select
    from app.models import UserReport

    payload = {
        "device_id": normal_user.device_id,
        "latitude": -25.2866,
        "longitude": -57.6333,
        "comment": "Sin luz!",
        "client_ref": "abc12345-retry",
    }
    r1 = await client.post("/reports/", json=payload)
    r2 = await client.post("/reports/", json=payload)
    assert r1.status_code == r2.status_code == 201
    assert r1.json()["id"] == r2.json()["id"]
    n = (await db.execute(select(func.count()).select_from(UserReport).where(UserReport.user_id == normal_user.id))).scalar()
    assert n == 1

    # Otro envío (otro client_ref) sí crea otro reporte.
    r3 = await client.post("/reports/", json={**payload, "client_ref": "otro-envio-0001"})
    assert r3.status_code == 201 and r3.json()["id"] != r1.json()["id"]

    # Un client_ref raro se rechaza.
    bad = await client.post("/reports/", json={**payload, "client_ref": "a b"})
    assert bad.status_code == 422


@pytest.mark.asyncio
async def test_create_report_same_client_ref_race(client: AsyncClient, normal_user, mock_geocoder, monkeypatch):
    """Dos copias a la vez: la que pierde el insert devuelve el reporte de la otra, sin 500."""
    from app.routers import reports as reports_router

    payload = {
        "device_id": normal_user.device_id,
        "latitude": -25.2866,
        "longitude": -57.6333,
        "client_ref": "carrera-0001",
    }
    first = await client.post("/reports/", json=payload)
    assert first.status_code == 201

    real = reports_router._report_by_client_ref
    calls = {"n": 0}

    async def miss_first(db, user_id, client_ref):
        # La primera búsqueda «no lo ve», como si la otra copia todavía no estuviera.
        calls["n"] += 1
        if calls["n"] == 1:
            return None
        return await real(db, user_id, client_ref)

    monkeypatch.setattr(reports_router, "_report_by_client_ref", miss_first)
    second = await client.post("/reports/", json=payload)
    assert second.status_code == 201
    assert second.json()["id"] == first.json()["id"]
    assert calls["n"] >= 2
