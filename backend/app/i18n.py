"""Textos del servidor que lee una persona, en su idioma (docs/design/idioma.md).

La app guarda el idioma de cada dispositivo en users.locale ("es", "en" o
"pt-BR") y lo manda en Accept-Language. Los pushes salen con users.locale;
los errores que la app muestra tal cual, con Accept-Language.

Lo que publican la ANDE, los medios y los vecinos (títulos de cortes, barrios,
comentarios) no se traduce: va como llegó.
"""
from collections.abc import Callable
from typing import Literal

Locale = Literal["es", "en", "pt-BR"]
LOCALES: tuple[Locale, ...] = ("es", "en", "pt-BR")
DEFAULT_LOCALE: Locale = "es"

# Un texto para un push: fijo, o armado según el idioma de quien lo recibe.
Localized = str | Callable[[str], str]

TEXTS: dict[str, dict[str, str]] = {
    # Pushes de cortes (notifications.py, crowdsource.py, scraper)
    "push.outage_near.title": {
        "es": "⚡ Corte de luz cercano",
        "en": "⚡ Power outage near you",
        "pt-BR": "⚡ Queda de energia perto de você",
    },
    "push.outage_confirmed.body": {
        "es": "Corte confirmado en {place}",
        "en": "Outage confirmed in {place}",
        "pt-BR": "Queda confirmada em {place}",
    },
    "push.outage_confirmed.body_no_place": {
        "es": "Corte confirmado por usuarios cercanos",
        "en": "Outage confirmed by people nearby",
        "pt-BR": "Queda confirmada por pessoas próximas",
    },
    "push.restored.title": {
        "es": "✅ Luz restaurada en tu zona",
        "en": "✅ Power restored in your area",
        "pt-BR": "✅ A luz voltou na sua área",
    },
    "push.restored.body": {
        "es": "La energía ha sido restaurada en tu área.",
        "en": "Power has been restored in your area.",
        "pt-BR": "A energia foi restabelecida na sua área.",
    },
    # Con la duración del corte de ANDE (contador-temporal.md): «9 h 40 min».
    "push.restored.body_duration": {
        "es": "Volvió la luz después de {time} de corte.",
        "en": "Power is back after a {time} outage.",
        "pt-BR": "A luz voltou depois de {time} de queda.",
    },
    # Recordatorio antes de que venza un reporte (report_reminder.py)
    "push.reminder.title_sin_luz": {
        "es": "¿Sigue sin luz?",
        "en": "Still no power?",
        "pt-BR": "Continua sem luz?",
    },
    "push.reminder.title_hay_luz": {
        "es": "¿Sigue habiendo luz?",
        "en": "Is the power still on?",
        "pt-BR": "A luz continua?",
    },
    "push.reminder.body_sin_luz": {
        "es": "Hace {hours} h reportaste un corte{where}. Si nadie lo confirma, en {left} h se quita del mapa.",
        "en": "{hours} h ago you reported an outage{where}. If no one confirms it, it comes off the map in {left} h.",
        "pt-BR": "Há {hours} h você relatou uma queda{where}. Se ninguém confirmar, ela sai do mapa em {left} h.",
    },
    "push.reminder.body_hay_luz": {
        "es": "Hace {hours} h marcaste que había luz{where}. Si nadie lo confirma, en {left} h se quita del mapa.",
        "en": "{hours} h ago you marked that the power was on{where}. If no one confirms it, it comes off the map in {left} h.",
        "pt-BR": "Há {hours} h você marcou que tinha luz{where}. Se ninguém confirmar, sai do mapa em {left} h.",
    },
    "push.reminder.where": {
        "es": " en {place}",
        "en": " in {place}",
        "pt-BR": " em {place}",
    },
    # Aviso al autor de una avería después de la moderación (routers/moderation.py)
    "push.hazard_published.title": {
        "es": "Tu aviso está en el mapa",
        "en": "Your report is on the map",
        "pt-BR": "Seu aviso está no mapa",
    },
    "push.hazard_published.body": {
        "es": "Publicamos el aviso «{category}»{where}. ¡Gracias por avisar!",
        "en": "We published your “{category}” report{where}. Thanks for letting us know!",
        "pt-BR": "Publicamos o aviso “{category}”{where}. Obrigado por avisar!",
    },
    "push.hazard_rejected.title": {
        "es": "No publicamos tu aviso",
        "en": "We didn't publish your report",
        "pt-BR": "Não publicamos seu aviso",
    },
    "push.hazard_rejected.body": {
        "es": "{reason} Si sigue ahí, podés mandar otra.",
        "en": "{reason} If it's still there, you can send another one.",
        "pt-BR": "{reason} Se ainda estiver lá, você pode mandar outro.",
    },
    "hazard.reject.no_averia": {
        "es": "En la foto no se ve una avería.",
        "en": "The photo doesn't show a hazard.",
        "pt-BR": "A foto não mostra um perigo.",
    },
    "hazard.reject.no_se_entiende": {
        "es": "La foto no se entiende.",
        "en": "We couldn't make out the photo.",
        "pt-BR": "Não deu para entender a foto.",
    },
    "hazard.reject.ubicacion": {
        "es": "La ubicación no coincide con la foto.",
        "en": "The location doesn't match the photo.",
        "pt-BR": "A localização não bate com a foto.",
    },
    "hazard.reject.duplicada": {
        "es": "Ya está publicada en el mapa.",
        "en": "It's already on the map.",
        "pt-BR": "Já está publicado no mapa.",
    },
    "hazard.category.cable": {"es": "Cable caído", "en": "Downed wire", "pt-BR": "Fio caído"},
    "hazard.category.poste": {"es": "Poste caído o inclinado", "en": "Fallen or leaning pole", "pt-BR": "Poste caído ou inclinado"},
    "hazard.category.chispas": {"es": "Chispas, fuego o explosión", "en": "Sparks, fire or explosion", "pt-BR": "Faíscas, fogo ou explosão"},
    "hazard.category.arbol_cables": {
        "es": "Árbol o rama sobre los cables",
        "en": "Tree or branch on the wires",
        "pt-BR": "Árvore ou galho sobre os fios",
    },
    "hazard.category.arbol_calle": {"es": "Árbol caído en la calle", "en": "Fallen tree in the street", "pt-BR": "Árvore caída na rua"},
    "hazard.category.otra": {"es": "Otra avería", "en": "Other hazard", "pt-BR": "Outro perigo"},
    # Errores de la API que la app muestra tal cual (detail)
    "error.hazard_blocked": {
        "es": "Este dispositivo no puede mandar averías.",
        "en": "This device can't send hazard reports.",
        "pt-BR": "Este aparelho não pode mandar avisos de perigo.",
    },
    "error.hazard_outside_paraguay": {
        "es": "La ubicación está fuera de Paraguay.",
        "en": "The location is outside Paraguay.",
        "pt-BR": "A localização está fora do Paraguai.",
    },
    "error.hazard_photo_old": {
        "es": "La foto tiene que ser recién sacada.",
        "en": "The photo has to be freshly taken.",
        "pt-BR": "A foto precisa ser tirada agora.",
    },
    "error.hazard_too_many": {
        "es": "Mandaste varias averías seguidas. Probá de nuevo en un rato.",
        "en": "You sent several hazard reports in a row. Try again in a while.",
        "pt-BR": "Você mandou vários avisos seguidos. Tente de novo daqui a pouco.",
    },
    "error.photo_too_big": {
        "es": "La foto es muy grande.",
        "en": "The photo is too large.",
        "pt-BR": "A foto é grande demais.",
    },
    "error.not_a_photo": {
        "es": "El archivo no es una foto.",
        "en": "The file isn't a photo.",
        "pt-BR": "O arquivo não é uma foto.",
    },
    "error.feedback_too_short": {
        "es": "Escribí al menos 10 caracteres.",
        "en": "Write at least 10 characters.",
        "pt-BR": "Escreva pelo menos 10 caracteres.",
    },
    "error.feedback_empty_reply": {
        "es": "Escribí tu respuesta.",
        "en": "Write your reply.",
        "pt-BR": "Escreva sua resposta.",
    },
    # Respuestas a «Reportar un problema» (respuestas.md)
    "push.feedback_reply.title": {
        "es": "Te respondimos",
        "en": "We replied to you",
        "pt-BR": "Respondemos você",
    },
    "mail.feedback_reply.subject": {
        "es": "Re: tu mensaje a LuzAlerts · #{id}",
        "en": "Re: your message to LuzAlerts · #{id}",
        "pt-BR": "Re: sua mensagem para o LuzAlerts · #{id}",
    },
    "mail.feedback_reply.quote": {
        "es": "Tu mensaje:",
        "en": "Your message:",
        "pt-BR": "Sua mensagem:",
    },
    "mail.feedback_reply.footer": {
        "es": "También lo ves en la app: Ajustes → Mis mensajes. Podés contestar ahí o respondiendo este correo.",
        "en": "You can also see it in the app: Settings → My messages. Reply there or to this email.",
        "pt-BR": "Você também vê no app: Ajustes → Minhas mensagens. Responda por lá ou respondendo este e-mail.",
    },
    "error.feedback_too_many": {
        "es": "Ya nos mandaste varios mensajes hoy. Probá mañana, por favor.",
        "en": "You've already sent us several messages today. Please try again tomorrow.",
        "pt-BR": "Você já mandou várias mensagens hoje. Tente amanhã, por favor.",
    },
    "error.too_many_places": {
        "es": "Podés seguir hasta {max} lugares además de tu zona.",
        "en": "You can follow up to {max} places besides your area.",
        "pt-BR": "Você pode seguir até {max} lugares além da sua área.",
    },
}


def normalize_locale(raw: str | None) -> Locale:
    """«pt», «pt-PT», «pt_BR» → pt-BR; «en-US» → en; cualquier otro → es."""
    if not raw:
        return DEFAULT_LOCALE
    tag = raw.strip().replace("_", "-").lower()
    if tag.startswith("pt"):
        return "pt-BR"
    if tag.startswith("en"):
        return "en"
    return DEFAULT_LOCALE


def locale_from_header(accept_language: str | None) -> Locale:
    """El primer idioma de Accept-Language que conocemos; si no hay, español."""
    for part in (accept_language or "").split(","):
        tag = part.split(";")[0].strip()
        if tag and tag != "*":
            lowered = tag.lower()
            if lowered.startswith(("es", "en", "pt")):
                return normalize_locale(tag)
    return DEFAULT_LOCALE


def tr(locale: str | None, key: str, **params) -> str:
    """El texto `key` en `locale` (o en español si falta), con {params} reemplazados."""
    entry = TEXTS[key]
    template = entry.get(normalize_locale(locale)) or entry[DEFAULT_LOCALE]
    return template.format(**params) if params else template


def format_duration(minutes: float) -> str:
    """Minutos → «43 min», «2 h 10 min», «5 h» (igual que la app, districts/format.ts)."""
    m = max(1, round(minutes))
    if m < 60:
        return f"{m} min"
    h, rest = divmod(m, 60)
    return f"{h} h {rest} min" if rest else f"{h} h"


def text_for(value: Localized, locale: str | None) -> str:
    """Resuelve un Localized para un idioma."""
    return value(normalize_locale(locale)) if callable(value) else value


def request_text(request, key: str, **params) -> str:
    """Un error para la app en el idioma del pedido (Accept-Language)."""
    return tr(locale_from_header(request.headers.get("accept-language")), key, **params)
