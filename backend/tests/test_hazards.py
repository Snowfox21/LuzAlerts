"""Averías con foto, moderación y soporte (docs/design/averia.md, moderacion.md, soporte.md)."""
import io
from datetime import datetime, timedelta, timezone

import pytest
from PIL import Image
from sqlalchemy import func, select, update

from app.config import settings
from app.i18n import text_for
from app.models import FeedbackMessage, HazardReport, HazardStatus, ModerationSession, User
from app.moderation_auth import sha256, session_expiry

MOD_EMAIL = "mod@example.com"


def _now_iso(delta_min=0):
    return (datetime.now(timezone.utc) + timedelta(minutes=delta_min)).isoformat()


def _jpeg(with_exif=False) -> bytes:
    img = Image.new("RGB", (640, 480), (40, 60, 90))
    buf = io.BytesIO()
    if with_exif:
        exif = Image.Exif()
        exif[0x010F] = "Fabricante"  # Make
        exif[0x0110] = "Modelo secreto"  # Model
        img.save(buf, "JPEG", exif=exif.tobytes())
    else:
        img.save(buf, "JPEG")
    return buf.getvalue()


@pytest.fixture(autouse=True)
def _env(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "MEDIA_DIR", str(tmp_path))
    monkeypatch.setattr(settings, "MODERATOR_EMAILS", MOD_EMAIL)

    async def fake_geo(lat, lon):
        return {"city": "Asunción", "barrio": "Villa Morra", "street": "Avda. Mcal. López"}

    monkeypatch.setattr("app.routers.hazards.reverse_geocode", fake_geo)


@pytest.fixture
def pushes(monkeypatch):
    calls = []

    async def fake_notify(db, hazard, title, body):
        # El texto se arma según el idioma del autor; acá, el de la app por defecto.
        calls.append((hazard.id, text_for(title, "es"), text_for(body, "es")))

    monkeypatch.setattr("app.routers.moderation.notify_author", fake_notify)
    return calls


@pytest.fixture
def mails(monkeypatch):
    sent = []

    async def fake_send(to, subject, body, reply_to=None):
        sent.append({"to": to, "subject": subject, "body": body, "reply_to": reply_to})
        return True

    monkeypatch.setattr("app.support_mail.send_mail", fake_send)
    monkeypatch.setattr("app.routers.moderation.send_mail", fake_send)
    monkeypatch.setattr("app.routers.moderation.mail_configured", lambda: True)
    return sent


async def _user(client, suffix):
    device_id = f"device-hazard-{suffix}"
    await client.post("/users/", json={"device_id": device_id})
    return device_id


async def _create(client, device_id, *, category="cable", lat=-25.2880, lon=-57.5880, taken=None, photo=None):
    return await client.post("/hazards/", data={
        "device_id": device_id, "category": category, "latitude": str(lat), "longitude": str(lon),
        "accuracy_m": "12", "taken_at": taken or _now_iso(-1), "comment": "Está chispeando",
    }, files={"photo": ("foto.jpg", photo or _jpeg(), "image/jpeg")})


async def _mod_headers(db):
    token = f"tok-{datetime.now().timestamp()}"
    db.add(ModerationSession(token_hash=sha256(token), email=MOD_EMAIL, expires_at=session_expiry()))
    await db.commit()
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_pending_is_not_public_until_published(client, db, pushes):
    dev = await _user(client, "flow")
    res = await _create(client, dev)
    assert res.status_code == 201, res.text
    hid = res.json()["id"]
    assert res.json()["status"] == "pending"

    assert hid not in [h["id"] for h in (await client.get("/hazards/")).json()]
    assert (await client.get(f"/media/hazards/{hid}.jpg")).status_code == 404

    headers = await _mod_headers(db)
    queue = (await client.get("/moderation/hazards", headers=headers)).json()
    item = next(h for h in queue if h["id"] == hid)
    assert item["context"]["sender"]["alias"].startswith("#")
    assert "device" not in str(item)

    res = await client.post(f"/moderation/hazards/{hid}/publish", headers=headers)
    assert res.status_code == 200 and res.json()["status"] == "published"
    assert pushes[-1][1] == "Tu aviso está en el mapa"

    public = (await client.get("/hazards/")).json()
    got = next(h for h in public if h["id"] == hid)
    assert got["category_label"] == "Cable caído" and got["barrio"] == "Villa Morra"
    photo = await client.get(f"/media/hazards/{hid}.jpg")
    assert photo.status_code == 200 and photo.headers["content-type"] == "image/jpeg"
    assert photo.headers["cache-control"] == "no-cache"


@pytest.mark.asyncio
async def test_photo_saved_without_exif(client, db):
    dev = await _user(client, "exif")
    res = await _create(client, dev, photo=_jpeg(with_exif=True))
    h = await db.get(HazardReport, res.json()["id"])
    for rel in (h.photo_original, h.photo_public):
        img = Image.open(f"{settings.MEDIA_DIR}/{rel}")
        assert not img.getexif(), rel


@pytest.mark.asyncio
async def test_validations(client, db):
    dev = await _user(client, "valid")
    assert (await _create(client, dev, lat=-34.6, lon=-58.4)).status_code == 422  # Buenos Aires
    assert (await _create(client, dev, taken=_now_iso(-90))).status_code == 422  # foto vieja
    assert (await _create(client, dev, photo=b"no soy una foto")).status_code == 422
    assert (await _create(client, "device-hazard-nadie")).status_code == 404


@pytest.mark.asyncio
async def test_rate_limit_per_device(client, db):
    dev = await _user(client, "rate")
    for _ in range(settings.HAZARD_MAX_PER_HOUR):
        assert (await _create(client, dev)).status_code == 201
    assert (await _create(client, dev)).status_code == 429


@pytest.mark.asyncio
async def test_reject_inappropriate_blocks_without_push(client, db, pushes):
    dev = await _user(client, "inap")
    hid = (await _create(client, dev)).json()["id"]
    headers = await _mod_headers(db)
    res = await client.post(f"/moderation/hazards/{hid}/reject", json={"reason": "inapropiado"}, headers=headers)
    assert res.status_code == 200 and res.json()["status"] == "rejected"
    assert pushes == []
    assert (await _create(client, dev)).status_code == 403


@pytest.mark.asyncio
async def test_reject_with_reason_tells_author(client, db, pushes):
    dev = await _user(client, "rej")
    hid = (await _create(client, dev)).json()["id"]
    headers = await _mod_headers(db)
    await client.post(f"/moderation/hazards/{hid}/reject", json={"reason": "no_averia"}, headers=headers)
    assert pushes[-1][1] == "No publicamos tu aviso"
    assert "no se ve una avería" in pushes[-1][2]
    again = await client.post(f"/moderation/hazards/{hid}/publish", headers=headers)
    assert again.status_code == 409


@pytest.mark.asyncio
async def test_seen_once_per_device_and_flags_hide(client, db, pushes):
    dev = await _user(client, "seen")
    hid = (await _create(client, dev)).json()["id"]
    headers = await _mod_headers(db)
    await client.post(f"/moderation/hazards/{hid}/publish", headers=headers)

    for _ in range(2):
        r = await client.post(f"/hazards/{hid}/seen", json={"device_id": "device-otro-1"})
    assert r.json()["seen_count"] == 1
    r = await client.post(f"/hazards/{hid}/seen", json={"device_id": "device-otro-2"})
    assert r.json()["seen_count"] == 2

    for i in range(settings.HAZARD_FLAG_HIDE_THRESHOLD):
        assert (await client.post(f"/hazards/{hid}/flag", json={"device_id": f"device-flag-{i}", "reason": "se_ve_mi_casa"})).status_code == 204
    assert hid not in [h["id"] for h in (await client.get("/hazards/")).json()]
    flagged = (await client.get("/moderation/hazards?status=flagged", headers=headers)).json()
    assert next(h for h in flagged if h["id"] == hid)["flags"] == {"se_ve_mi_casa": 3}

    r = await client.post(f"/moderation/hazards/{hid}/flags/resolve", json={"action": "keep"}, headers=headers)
    assert r.json()["hidden_by_flags"] is False
    assert hid in [h["id"] for h in (await client.get("/hazards/")).json()]


@pytest.mark.asyncio
async def test_manual_blur_and_category_change(client, db):
    dev = await _user(client, "blur")
    hid = (await _create(client, dev)).json()["id"]
    headers = await _mod_headers(db)
    r = await client.patch(f"/moderation/hazards/{hid}", json={"category": "arbol_calle", "blur_boxes": [[0.1, 0.1, 0.3, 0.2]]}, headers=headers)
    assert r.status_code == 200 and r.json()["category"] == "arbol_calle"
    assert r.json()["blur_boxes"] == [[0.1, 0.1, 0.3, 0.2]]
    bad = await client.patch(f"/moderation/hazards/{hid}", json={"blur_boxes": [[0.1, 2, 0.3, 0.2]]}, headers=headers)
    assert bad.status_code == 422
    orig = await client.get(f"/moderation/hazards/{hid}/photo?variant=original", headers=headers)
    assert orig.status_code == 200


@pytest.mark.asyncio
async def test_moderation_requires_session(client, db):
    assert (await client.get("/moderation/hazards")).status_code == 401
    assert (await client.get("/moderation/me", headers={"Authorization": "Bearer inventado"})).status_code == 401


@pytest.mark.asyncio
async def test_login_with_code(client, db, mails):
    assert (await client.post("/moderation/login", json={"email": "otro@example.com"})).status_code == 204
    assert mails == []  # a un correo que no es moderador no se le manda nada
    assert (await client.post("/moderation/login", json={"email": MOD_EMAIL})).status_code == 204
    code = mails[-1]["subject"].rsplit(" ", 1)[1]
    assert len(code) == 6
    wrong = "000000" if code != "000000" else "111111"
    assert (await client.post("/moderation/verify", json={"email": MOD_EMAIL, "code": wrong})).status_code == 401
    ok = await client.post("/moderation/verify", json={"email": MOD_EMAIL, "code": code})
    assert ok.status_code == 200
    token = ok.json()["token"]
    me = await client.get("/moderation/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200 and me.json()["email"] == MOD_EMAIL
    # el código no sirve dos veces
    assert (await client.post("/moderation/verify", json={"email": MOD_EMAIL, "code": code})).status_code == 401
    await client.post("/moderation/logout", headers={"Authorization": f"Bearer {token}"})
    assert (await client.get("/moderation/me", headers={"Authorization": f"Bearer {token}"})).status_code == 401


@pytest.mark.asyncio
async def test_feedback_is_mailed_anonymously(client, db, mails):
    r = await client.post("/feedback/", json={
        "device_id": "device-feedback-1", "kind": "falla",
        "text": "No me llegó el aviso del corte anoche.", "email": "vecino@example.com",
        "tech": {"app_version": "1.2.14", "platform": "android", "device_model": "Pixel 6a", "os_version": "Android 14"},
    })
    assert r.status_code == 202
    m = mails[-1]
    assert m["to"] == settings.SUPPORT_EMAIL
    assert m["subject"].startswith("[LuzAlerts] Algo no funciona · #")
    assert m["reply_to"] == "vecino@example.com"
    assert "Pixel 6a" in m["body"] and "device-feedback-1" not in m["body"]


@pytest.mark.asyncio
async def test_feedback_limits_and_retry(client, db, monkeypatch):
    async def failing(*a, **k):
        return False
    monkeypatch.setattr("app.support_mail.send_mail", failing)
    for i in range(settings.FEEDBACK_MAX_PER_DAY):
        r = await client.post("/feedback/", json={"device_id": "device-feedback-2", "kind": "idea", "text": f"Idea número {i} para la app"})
        assert r.status_code == 202  # guardado aunque el correo falle
    r = await client.post("/feedback/", json={"device_id": "device-feedback-2", "kind": "idea", "text": "Una más de las que sobran"})
    assert r.status_code == 429
    assert (await client.post("/feedback/", json={"device_id": "device-feedback-3", "kind": "otro", "text": "corto"})).status_code == 422

    sent = []

    async def ok(to, subject, body, reply_to=None):
        sent.append(subject)
        return True
    monkeypatch.setattr("app.support_mail.send_mail", ok)
    from app.support_mail import retry_unsent_feedback
    assert await retry_unsent_feedback(db) >= settings.FEEDBACK_MAX_PER_DAY
    assert (await db.execute(select(FeedbackMessage).where(FeedbackMessage.sent_at.is_(None)))).first() is None


@pytest.mark.asyncio
async def test_delete_my_data_removes_hazard_photos(client, db):
    import os
    dev = await _user(client, "borrar")
    hid = (await _create(client, dev)).json()["id"]
    h = await db.get(HazardReport, hid)
    files = [f"{settings.MEDIA_DIR}/{rel}" for rel in (h.photo_original, h.photo_public)]
    assert all(os.path.exists(f) for f in files)
    db.expunge_all()

    assert (await client.delete(f"/users/{dev}/data")).status_code == 204
    assert await db.get(HazardReport, hid) is None
    assert not any(os.path.exists(f) for f in files)


@pytest.mark.asyncio
async def test_delete_my_data_removes_feedback(client, db, mails):
    from app.models import FeedbackMessage
    r = await client.post("/feedback/", json={"device_id": "device-borra-fb", "kind": "falla", "text": "La app se cierra al abrir el mapa"})
    assert r.status_code == 202
    assert (await db.execute(select(func.count(FeedbackMessage.id)))).scalar_one() >= 1
    before = (await db.execute(select(func.count(FeedbackMessage.id)))).scalar_one()
    assert (await client.delete("/users/device-borra-fb/data")).status_code == 204
    after = (await db.execute(select(func.count(FeedbackMessage.id)))).scalar_one()
    assert after == before - 1


@pytest.mark.asyncio
async def test_hidden_hazard_stays_in_flagged_queue_after_reporters_erase(client, db, pushes):
    from app.models import HazardReport
    dev = await _user(client, "oculta")
    hid = (await _create(client, dev)).json()["id"]
    hdr = await _mod_headers(db)
    assert (await client.post(f"/moderation/hazards/{hid}/publish", headers=hdr)).status_code == 200
    for i in range(3):
        await client.post(f"/hazards/{hid}/flag", json={"device_id": f"device-denuncia-{i}", "reason": "otro"})
    for i in range(3):
        await client.delete(f"/users/device-denuncia-{i}/data")
    h = await db.get(HazardReport, hid)
    await db.refresh(h)
    assert h.hidden_by_flags
    queue = (await client.get("/moderation/hazards", params={"status": "flagged"}, headers=hdr)).json()
    assert hid in [x["id"] for x in queue]
    assert (await client.get("/moderation/me", headers=hdr)).json()["flagged"] >= 1
