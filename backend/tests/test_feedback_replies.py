"""Respuestas a «Reportar un problema» dentro de la app (docs/design/respuestas.md)."""
from datetime import datetime

import pytest
from sqlalchemy import select, text

from app.config import settings
from app.models import FeedbackMessage, ModerationSession
from app.moderation_auth import session_expiry, sha256
from app.routers.feedback import _device_hash

MOD_EMAIL = "mod-respuestas@example.com"


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setattr(settings, "MODERATOR_EMAILS", MOD_EMAIL)


@pytest.fixture
def mails(monkeypatch):
    sent = []

    async def fake_send(to, subject, body, reply_to=None):
        sent.append({"to": to, "subject": subject, "body": body, "reply_to": reply_to})
        return True

    monkeypatch.setattr("app.support_mail.send_mail", fake_send)
    monkeypatch.setattr("app.feedback_thread.send_mail", fake_send)
    return sent


@pytest.fixture
def pushes(monkeypatch):
    sent = []

    async def fake_expo(tokens, title, body, data=None):
        sent.append({"tokens": tokens, "title": title, "body": body, "data": data})

    async def fake_web(subs, title, body, data=None):
        sent.append({"subs": subs, "title": title, "body": body, "data": data})
        return []

    monkeypatch.setattr("app.feedback_thread._send_expo_push", fake_expo)
    monkeypatch.setattr("app.feedback_thread._send_web_push", fake_web)
    return sent


async def _mod(db):
    token = f"tok-resp-{datetime.now().timestamp()}"
    db.add(ModerationSession(token_hash=sha256(token), email=MOD_EMAIL, expires_at=session_expiry()))
    await db.commit()
    return {"Authorization": f"Bearer {token}"}


async def _send(client, device_id, text="La app no muestra mi país en la lista", email=None):
    body = {"device_id": device_id, "kind": "falla", "text": text}
    if email:
        body["email"] = email
    r = await client.post("/feedback/", json=body)
    assert r.status_code == 202, r.text
    return r.json()["id"]


@pytest.mark.asyncio
async def test_hash_in_migration_matches_python(db):
    """0018 enlaza los mensajes viejos con este mismo hash, en SQL."""
    device_id = "0f3c1d2e-ñandutí-device"
    in_sql = (await db.execute(text(
        "SELECT encode(sha256(convert_to('feedback:' || :d, 'UTF8')), 'hex')"), {"d": device_id})).scalar_one()
    assert in_sql == _device_hash(device_id)


@pytest.mark.asyncio
async def test_old_message_gets_reply_only_on_its_device(client, db, mails, pushes):
    dev = "device-resp-viejo-1"
    # Mandado antes de que el dispositivo se registre: queda sin user_id.
    fid = await _send(client, dev)
    assert (await db.get(FeedbackMessage, fid)).user_id is None
    await client.post("/users/", json={"device_id": dev, "fcm_token": "ExponentPushToken[resp-viejo]"})
    await client.post("/users/", json={"device_id": "device-resp-otro-1", "fcm_token": "ExponentPushToken[otro]"})

    mine = (await client.get(f"/feedback/mine/{dev}")).json()
    assert [t["id"] for t in mine["threads"]] == [fid]
    assert mine["threads"][0]["status"] == "waiting" and mine["unread"] == 0
    db.expire_all()
    assert (await db.get(FeedbackMessage, fid)).user_id is not None  # enlazado al abrir

    h = await _mod(db)
    r = await client.post(f"/moderation/feedback/{fid}/reply", headers=h,
                          json={"text": "Hola. Por ahora LuzAlerts funciona solo en Paraguay."})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["needs_reply"] is False and out["in_app"] is True and out["push"] is True
    assert len(pushes) == 1
    assert pushes[0]["tokens"] == ["ExponentPushToken[resp-viejo]"]
    assert pushes[0]["title"] == "Te respondimos"
    assert pushes[0]["body"].startswith("Hola. Por ahora")
    assert pushes[0]["data"] == {"type": "feedback_reply", "feedback_id": fid}
    assert all("device_id" not in str(p) for p in pushes)

    mine = (await client.get(f"/feedback/mine/{dev}")).json()
    assert mine["unread"] == 1 and mine["threads"][0]["status"] == "answered"
    assert [r["author"] for r in mine["threads"][0]["replies"]] == ["team"]
    shown = mine["threads"][0]["replies"][-1]["id"]
    # Llega otra respuesta después de lo que la app mostró: esa sigue sin leer.
    await client.post(f"/moderation/feedback/{fid}/reply", headers=h, json={"text": "Una cosa más."})
    assert (await client.post(f"/feedback/{fid}/read", json={"device_id": dev, "up_to_id": shown})).status_code == 204
    assert (await client.get(f"/feedback/mine/{dev}")).json()["unread"] == 1
    assert (await client.post(f"/feedback/{fid}/read", json={"device_id": dev})).status_code == 204
    assert (await client.get(f"/feedback/mine/{dev}")).json()["unread"] == 0


@pytest.mark.asyncio
async def test_other_device_cannot_read_or_reply(client, db, mails, pushes):
    fid = await _send(client, "device-resp-dueno-2")
    assert (await client.get("/feedback/mine/device-resp-ajeno-2")).json()["threads"] == []
    r = await client.post(f"/feedback/{fid}/replies", json={"device_id": "device-resp-ajeno-2", "text": "Hola"})
    assert r.status_code == 404
    assert (await client.post(f"/feedback/{fid}/read", json={"device_id": "device-resp-ajeno-2"})).status_code == 404


@pytest.mark.asyncio
async def test_user_answer_reopens_and_mails_the_team(client, db, mails, pushes):
    dev = "device-resp-sigue-3"
    await client.post("/users/", json={"device_id": dev})
    fid = await _send(client, dev)
    assert "Responder en la app: https://luzalerts.lat/app/moderacion?mensaje=" in mails[-1]["body"]
    h = await _mod(db)

    me = (await client.get("/moderation/me", headers=h)).json()
    assert me["messages"] >= 1
    assert (await client.post(f"/moderation/feedback/{fid}/close", headers=h)).json()["needs_reply"] is False
    listed = (await client.get("/moderation/feedback", headers=h)).json()
    assert next(m for m in listed if m["id"] == fid)["closed"] is True

    r = await client.post(f"/feedback/{fid}/replies", json={"device_id": dev, "text": "¿Y van a sumar otros países?"})
    assert r.status_code == 201, r.text
    assert r.json()["status"] == "waiting"
    assert mails[-1]["to"] == settings.SUPPORT_EMAIL
    assert mails[-1]["subject"].startswith("Re: [LuzAlerts] Algo no funciona · #")
    assert "¿Y van a sumar otros países?" in mails[-1]["body"]

    listed = (await client.get("/moderation/feedback", headers=h)).json()
    first_waiting = [m["id"] for m in listed if m["needs_reply"]]
    assert fid in first_waiting
    # Los que esperan van antes que los que no.
    flags = [m["needs_reply"] for m in listed]
    assert flags == sorted(flags, reverse=True)
    assert (await client.get(f"/moderation/feedback/{fid}", headers=h)).json()["replies"][-1]["author"] == "user"


@pytest.mark.asyncio
async def test_reply_also_by_email_and_nowhere_to_reply(client, db, mails, pushes):
    h = await _mod(db)
    # Con correo: la respuesta también le llega ahí.
    fid = await _send(client, "device-resp-correo-4", email="persona@example.com")
    r = await client.post(f"/moderation/feedback/{fid}/reply", headers=h, json={"text": "Gracias, ya lo miramos."})
    assert r.status_code == 200
    assert r.json()["push"] is False
    to_person = [m for m in mails if m["to"] == "persona@example.com"]
    assert to_person and "Gracias, ya lo miramos." in to_person[0]["body"]
    assert to_person[0]["reply_to"] == settings.SUPPORT_EMAIL
    assert pushes == []

    # Sin dispositivo registrado ni correo: no hay a dónde responder.
    lost = FeedbackMessage(kind="otro", text="Mensaje sin a dónde volver", device_hash="x" * 64)
    db.add(lost)
    await db.commit()
    r = await client.post(f"/moderation/feedback/{lost.id}/reply", headers=h, json={"text": "Hola"})
    assert r.status_code == 409


@pytest.mark.asyncio
async def test_device_reply_limit_and_auth(client, db, mails, pushes, monkeypatch):
    monkeypatch.setattr(settings, "FEEDBACK_REPLIES_PER_DAY", 2)
    dev = "device-resp-limite-5"
    fid = await _send(client, dev)
    for i in range(2):
        assert (await client.post(f"/feedback/{fid}/replies", json={"device_id": dev, "text": f"otra {i}"})).status_code == 201
    assert (await client.post(f"/feedback/{fid}/replies", json={"device_id": dev, "text": "una más"})).status_code == 429
    assert (await client.get("/moderation/feedback")).status_code == 401


@pytest.mark.asyncio
async def test_delete_my_data_takes_the_conversation(client, db, mails, pushes):
    dev = "device-resp-borra-6"
    await client.post("/users/", json={"device_id": dev})
    fid = await _send(client, dev)
    await client.post(f"/feedback/{fid}/replies", json={"device_id": dev, "text": "Una respuesta mía"})
    assert (await client.delete(f"/users/{dev}/data")).status_code == 204
    db.expire_all()
    assert await db.get(FeedbackMessage, fid) is None
    left = (await db.execute(text("SELECT count(*) FROM feedback_replies WHERE feedback_id = :f"), {"f": fid})).scalar_one()
    assert left == 0
