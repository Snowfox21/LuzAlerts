from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    DATABASE_URL: str = "postgresql+asyncpg://luz:luz@localhost:5432/luzalerts"
    NOMINATIM_URL: str = "https://nominatim.openstreetmap.org"
    NOMINATIM_EMAIL: str = "dev@luzalerts.local"
    # Photon (komoot): búsqueda mientras se escribe. Nominatim prohíbe el
    # autocompletado en su política de uso, Photon está hecho para eso.
    PHOTON_URL: str = "https://photon.komoot.io"
    # Zonas de confirmación (ver app/report_zones.py). En una ciudad común
    # la zona es la ciudad entera; en las de REPORT_BARRIO_LEVEL_CITIES (lista
    # separada por comas) es el barrio y los de al lado, aproximados con
    # REPORT_RADIUS_M. El mismo radio se usa cuando no se sabe la ciudad.
    REPORT_RADIUS_M: int = 1500
    REPORT_BARRIO_LEVEL_CITIES: str = "Asunción"
    # Hasta dónde se buscan reportes de "la misma ciudad": evita juntar
    # ciudades homónimas de departamentos distintos.
    REPORT_CITY_MAX_DISTANCE_M: int = 25000
    REPORT_THRESHOLD: int = 3
    # Через сколько часов после создания метка "нет света" считается
    # протухшей и закрывается автоматически, если автор не закрыл ее сам.
    REPORT_AUTO_RESOLVE_HOURS: int = 96
    # A las cuántas horas de creado un reporte abierto se le manda al autor
    # un único recordatorio "¿Volvió la luz?" (docs/design/recordatorio-reporte.md).
    REPORT_REMINDER_HOURS: int = 24
    # Cuántas horas después de resolverse un corte sigue saliendo en el
    # listado de /outages/ (mapa y lista). Más viejos no se muestran, aunque
    # sigan en la base hasta la limpieza de 30 días del scraper.
    RESOLVED_VISIBLE_HOURS: int = 168
    ADMIN_API_KEY: str | None = None
    # Базовый URL публичной части. Из него собираются ссылки для шеринга
    # (/r/{code}) и абсолютный og:image — относительные пути краулер
    # WhatsApp не резолвит.
    PUBLIC_BASE_URL: str = "https://luzalerts.lat"
    # Схема диплинка мобильного приложения (app.config.js -> scheme).
    APP_SCHEME: str = "luzalerts"
    # Web Push (VAPID) для PWA на iOS. Параллельно Expo Push -> FCM, не вместо.
    # Пустой приватный ключ = web push выключен (бэкенд молча пропускает
    # отправку), пустой публичный = GET /config/vapid-public-key отдает 503.
    VAPID_PUBLIC_KEY: str | None = None
    VAPID_PRIVATE_KEY: str | None = None
    VAPID_SUBJECT: str = "https://luzalerts.lat"
    # Откуда можно ходить в API из браузера. PWA живет на app.luzalerts.lat,
    # API на luzalerts.lat — это cross-origin. Нативное приложение CORS не
    # касается. Через запятую; localhost — для `expo start --web`.
    CORS_ORIGINS: str = "https://app.luzalerts.lat,http://localhost:8081,http://localhost:19006"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
