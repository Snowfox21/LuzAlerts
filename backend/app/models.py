import enum
from datetime import datetime

from geoalchemy2 import Geometry
from sqlalchemy import (
    Boolean, DateTime, Enum, Float, ForeignKey, Index,
    Integer, JSON, String, Text, UniqueConstraint, func, text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class OutageSource(str, enum.Enum):
    ande_official = "ande_official"
    crowdsource = "crowdsource"
    twitter = "twitter"


class OutageStatus(str, enum.Enum):
    active = "active"
    resolved = "resolved"
    planned = "planned"


class UserRole(str, enum.Enum):
    admin = "admin"
    user = "user"


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    device_id: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    role: Mapped[UserRole] = mapped_column(Enum(UserRole), default=UserRole.user)
    nis_number: Mapped[str | None] = mapped_column(String(64), nullable=True)
    feeder_number: Mapped[str | None] = mapped_column(String(64), nullable=True)
    fcm_token: Mapped[str | None] = mapped_column(String(512), nullable=True)
    # Web Push подписка PWA (iOS): JSON {endpoint, keys: {p256dh, auth}}.
    # Отдельно от fcm_token: формат другой (объект, а не строковый токен),
    # и у одного device_id их не бывает одновременно, но смешивать нельзя.
    web_push_subscription: Mapped[str | None] = mapped_column(Text, nullable=True)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    # Настройки уведомлений с экрана "Ajustes". server_default — чтобы
    # существующие устройства после миграции вели себя как раньше
    # (все пуши включены, радиус 5 км).
    notify_outages: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true", nullable=False)
    notify_resolved: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true", nullable=False)
    notify_radius_m: Mapped[int] = mapped_column(Integer, default=5000, server_default="5000", nullable=False)
    # Idioma de la app en este dispositivo ("es", "en", "pt-BR"): los pushes
    # salen en este idioma (docs/design/idioma.md).
    locale: Mapped[str] = mapped_column(String(8), default="es", server_default="es", nullable=False)
    # La moderación rechazó una avería suya por «Contenido inapropiado»: no
    # puede mandar más averías (docs/design/moderacion.md).
    hazard_blocked: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=func.now())

    reports: Mapped[list["UserReport"]] = relationship(back_populates="user")
    subscriptions: Mapped[list["Subscription"]] = relationship(back_populates="user")

    @property
    def web_push_enabled(self) -> bool:
        return self.web_push_subscription is not None


class Outage(Base):
    __tablename__ = "outages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # ID assigned by ANDE (interna.php?id=...).  It is deliberately separate
    # from our local primary key so scraper continuity can be checked.
    ande_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    source: Mapped[OutageSource] = mapped_column(Enum(OutageSource))
    status: Mapped[OutageStatus] = mapped_column(Enum(OutageStatus), default=OutageStatus.active)

    # Текстовое описание из ANDE / OSM reverse-geocode
    title: Mapped[str] = mapped_column(String(256))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    barrio: Mapped[str | None] = mapped_column(String(128), nullable=True)
    feeder_number: Mapped[str | None] = mapped_column(String(64), nullable=True)

    # Геометрия и координаты
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    location: Mapped[Geometry] = mapped_column(Geometry("POINT", srid=4326), nullable=True)

    scheduled_start: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    scheduled_end: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=func.now())
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class UserReport(Base):
    """Краудсорсинговая метка 'У меня нет света'."""
    __tablename__ = "user_reports"
    __table_args__ = (
        Index(
            "ix_user_reports_user_client_ref", "user_id", "client_ref",
            unique=True, postgresql_where=text("client_ref IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    location: Mapped[Geometry] = mapped_column(Geometry("POINT", srid=4326))

    # Reverse-geocode результат
    department: Mapped[str | None] = mapped_column(String(128), nullable=True)
    city: Mapped[str | None] = mapped_column(String(128), nullable=True)
    barrio: Mapped[str | None] = mapped_column(String(128), nullable=True)
    street: Mapped[str | None] = mapped_column(String(256), nullable=True)
    house: Mapped[str | None] = mapped_column(String(64), nullable=True)

    comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    confirmation_count: Mapped[int] = mapped_column(Integer, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=func.now())
    # Метка закрыта: автором ("ya volvio la luz") или автоматически по сроку.
    # Naive UTC, как и created_at.
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Чем закрыта: "author" | "auto" | None (метка активна).
    resolved_reason: Mapped[str | None] = mapped_column(String(16), nullable=True)
    # Cuándo se le mandó al autor el recordatorio "¿Volvió la luz?". Se manda
    # una sola vez por reporte; NULL = todavía no. Naive UTC.
    reminder_sent_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # "sin_luz" (el de siempre) o "hay_luz" (modo temporal, docs/design/modo-temporal.md).
    kind: Mapped[str] = mapped_column(String(16), default="sin_luz", server_default="sin_luz", index=True)
    # Última confirmación: otro vecino que reporta lo mismo en la zona, o el autor
    # que contesta «Sigo sin luz». El reporte vence REPORT_AUTO_RESOLVE_HOURS
    # después de esto (o de created_at, si nunca se confirmó). Naive UTC.
    last_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    # Публичный код метки для ссылки вида /r/{share_code}. Наружу отдается
    # он, а не id: последовательный id позволил бы перебором вычитать все
    # метки страны через публичную страницу.
    share_code: Mapped[str | None] = mapped_column(String(12), unique=True, index=True, nullable=True)
    # Id del envío que pone el teléfono (docs/design/envio-sin-conexion.md): si un
    # aviso guardado sin señal se manda dos veces, el segundo devuelve el mismo
    # reporte en vez de crear otro. Único por usuario; NULL en los viejos.
    client_ref: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # Счетчики вирусной петли: сколько раз автор нажал "поделиться" и
    # сколько раз кто-то открыл публичную страницу метки.
    share_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    share_view_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)

    user: Mapped["User"] = relationship(back_populates="reports")


class OutageComment(Base):
    """Комментарий пользователя к аутажу (анонимный)."""
    __tablename__ = "outage_comments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    outage_id: Mapped[int] = mapped_column(ForeignKey("outages.id", ondelete="CASCADE"), index=True)
    device_id: Mapped[str] = mapped_column(String(128))
    text: Mapped[str] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=func.now())


class Subscription(Base):
    """Подписка пользователя на уведомления по району или фидеру."""
    __tablename__ = "subscriptions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    barrio: Mapped[str | None] = mapped_column(String(128), nullable=True)
    feeder_number: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=func.now())

    user: Mapped["User"] = relationship(back_populates="subscriptions")


class TrackedPlace(Base):
    """Дополнительное место, за которым следит устройство (дом родных и т.п.).

    Пуши уходят и по нему, вдобавок к основной точке users.latitude/longitude.
    Не больше MAX_TRACKED_PLACES на устройство — это защита рассылки, а не
    ограничение продукта: "дом + 1-2 места" покрывает семью.
    """
    __tablename__ = "tracked_places"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    label: Mapped[str] = mapped_column(String(128))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    # Свой радиус и выключатель у каждого места (экран "Mis zonas"):
    # "Mi zona" живет на users.notify_radius_m, места — на своих.
    radius_m: Mapped[int] = mapped_column(Integer, default=2000, server_default="2000", nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=func.now())


MAX_TRACKED_PLACES = 2
# Шаги радиуса места — чипы 1/2/5/10 км в "Mis zonas".
PLACE_RADIUS_STEPS_M = (1000, 2000, 5000, 10000)


class ScraperRun(Base):
    """One observable scraper attempt, including pre-filter source metrics."""

    __tablename__ = "scraper_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    attempted_at: Mapped[datetime] = mapped_column(DateTime, default=func.now(), index=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    success: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    source_reachable: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    identity_valid: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    container_found: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    rows_seen: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    rows_parsed_ok: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    rows_after_filter: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    events_written: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    ande_ids: Mapped[list[int]] = mapped_column(JSON, default=list, nullable=False)
    ids_added: Mapped[list[int]] = mapped_column(JSON, default=list, nullable=False)
    ids_removed: Mapped[list[int]] = mapped_column(JSON, default=list, nullable=False)
    ids_monotonic: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    ids_dense: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)


class HazardCategory(str, enum.Enum):
    cable = "cable"
    poste = "poste"
    chispas = "chispas"
    arbol_cables = "arbol_cables"
    arbol_calle = "arbol_calle"
    otra = "otra"


class HazardStatus(str, enum.Enum):
    pending = "pending"        # esperando la moderación; nadie más la ve
    published = "published"    # en el mapa
    rejected = "rejected"      # la moderación no la publicó
    removed = "removed"        # se publicó y después se quitó (denuncias)


class HazardReport(Base):
    """Avería con foto (docs/design/averia.md) o de una fuente externa, sin foto ni
    autor (docs/design/averia-fuente-externa.md). Naive UTC en todas las fechas."""
    __tablename__ = "hazard_reports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Vacío en lo que viene de los medios (source="media").
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=True)
    # "user": la mandó alguien con foto y pasó la moderación. "media": la armó el
    # scraper con notas de medios y se publica sola.
    source: Mapped[str] = mapped_column(String(16), default="user", server_default="user", index=True)
    # "point": avería en un lugar. "zone": zona afectada (evento masivo), con radius_m.
    kind: Mapped[str] = mapped_column(String(8), default="point", server_default="point")
    radius_m: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Notas que la respaldan: [{"outlet", "url", "title", "published"}], la más nueva al final.
    sources: Mapped[list | None] = mapped_column(JSON, nullable=True)
    # Última vez que una nota la volvió a mencionar; de ahí cuenta su vida.
    refreshed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    category: Mapped[HazardCategory] = mapped_column(Enum(HazardCategory, name="hazardcategory"))
    status: Mapped[HazardStatus] = mapped_column(Enum(HazardStatus, name="hazardstatus"), default=HazardStatus.pending, index=True)
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    accuracy_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    city: Mapped[str | None] = mapped_column(String(128), nullable=True)
    barrio: Mapped[str | None] = mapped_column(String(128), nullable=True)
    street: Mapped[str | None] = mapped_column(String(256), nullable=True)
    comment: Mapped[str | None] = mapped_column(String(280), nullable=True)
    taken_at: Mapped[datetime] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=func.now())
    # Rutas relativas a MEDIA_DIR. La original solo la ve la moderación.
    photo_original: Mapped[str | None] = mapped_column(String(256), nullable=True)
    photo_public: Mapped[str | None] = mapped_column(String(256), nullable=True)
    # Zonas tapadas a mano por la moderación: [[x, y, w, h], ...] en fracciones 0–1.
    blur_boxes: Mapped[list | None] = mapped_column(JSON, nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    reviewed_by: Mapped[str | None] = mapped_column(String(256), nullable=True)
    reject_reason: Mapped[str | None] = mapped_column(String(32), nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    seen_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    # Oculta por denuncias hasta que la moderación decida.
    hidden_by_flags: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)


class HazardSeen(Base):
    """«Yo también lo veo»: uno por dispositivo."""
    __tablename__ = "hazard_seen"
    __table_args__ = (UniqueConstraint("hazard_id", "device_id", name="uq_hazard_seen_device"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    hazard_id: Mapped[int] = mapped_column(ForeignKey("hazard_reports.id", ondelete="CASCADE"), index=True)
    device_id: Mapped[str] = mapped_column(String(128))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=func.now())


class HazardFlag(Base):
    """Denuncia de una foto publicada: una abierta por dispositivo."""
    __tablename__ = "hazard_flags"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    hazard_id: Mapped[int] = mapped_column(ForeignKey("hazard_reports.id", ondelete="CASCADE"), index=True)
    device_id: Mapped[str] = mapped_column(String(128))
    reason: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=func.now())
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class ModerationCode(Base):
    """Código de 6 dígitos por correo para entrar a la moderación (se guarda el hash)."""
    __tablename__ = "moderation_codes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(256), index=True)
    code_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    attempts: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=func.now())


class ModerationSession(Base):
    """Sesión de moderación (30 días). Se guarda el hash del token."""
    __tablename__ = "moderation_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    email: Mapped[str] = mapped_column(String(256))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class ModerationLog(Base):
    """Quién hizo qué en la moderación."""
    __tablename__ = "moderation_log"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(256))
    action: Mapped[str] = mapped_column(String(32))
    hazard_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    detail: Mapped[str | None] = mapped_column(String(256), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=func.now())


class FeedbackMessage(Base):
    """«Reportar un problema» (docs/design/soporte.md).

    device_hash es un hash del dispositivo solo para el límite por día: el
    correo que sale no lo lleva.
    """
    __tablename__ = "feedback_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(16))
    text: Mapped[str] = mapped_column(Text)
    email: Mapped[str | None] = mapped_column(String(256), nullable=True)
    tech: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    device_hash: Mapped[str] = mapped_column(String(64), index=True)
    # Dispositivo al que van las respuestas del equipo (docs/design/respuestas.md):
    # solo para el push, nunca se muestra en la moderación ni va en el correo.
    # Los mensajes de antes de esta columna se enlazaron por device_hash (0018).
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=func.now())
    sent_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    send_attempts: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    # «Cerrar sin responder» en la moderación; se reabre si la persona escribe de nuevo.
    closed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Último mensaje de la conversación (el primero o una respuesta): ordena las
    # listas y cuenta los 30 días antes de borrarla.
    last_activity_at: Mapped[datetime] = mapped_column(DateTime, default=func.now(), server_default=func.now())
    # Quién escribió lo último: "user" (espera respuesta) o "team".
    last_author: Mapped[str] = mapped_column(String(8), default="user", server_default="user", nullable=False)

    replies: Mapped[list["FeedbackReply"]] = relationship(
        back_populates="feedback", cascade="all, delete-orphan", passive_deletes=True,
        order_by="FeedbackReply.id")


class FeedbackReply(Base):
    """Un mensaje más en la conversación de soporte (docs/design/respuestas.md):
    del equipo (author="team") o de la persona (author="user")."""
    __tablename__ = "feedback_replies"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    feedback_id: Mapped[int] = mapped_column(ForeignKey("feedback_messages.id", ondelete="CASCADE"), index=True)
    author: Mapped[str] = mapped_column(String(8))
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=func.now())
    # Respuesta del equipo que la persona ya vio en la app.
    read_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    feedback: Mapped[FeedbackMessage] = relationship(back_populates="replies")


class Department(Base):
    """Departamento (y Asunción) con su borde (docs/design/distritos.md).

    geom es el borde completo (para ubicar puntos); geom_simple, simplificado
    a ~50 m, es el que se manda a la app para dibujar.
    """
    __tablename__ = "departments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(128), unique=True)
    source_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    geom: Mapped[Geometry] = mapped_column(Geometry("MULTIPOLYGON", srid=4326, spatial_index=False))
    geom_simple: Mapped[Geometry] = mapped_column(Geometry("MULTIPOLYGON", srid=4326, spatial_index=False))


class District(Base):
    """Distrito con su borde. source: "osm" o "dgeec" (de dónde salió el borde)."""
    __tablename__ = "districts"
    __table_args__ = (UniqueConstraint("department_id", "name", name="uq_district_department_name"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    department_id: Mapped[int] = mapped_column(ForeignKey("departments.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(128))
    source: Mapped[str] = mapped_column(String(16), default="osm")
    source_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    geom: Mapped[Geometry] = mapped_column(Geometry("MULTIPOLYGON", srid=4326, spatial_index=False))
    geom_simple: Mapped[Geometry] = mapped_column(Geometry("MULTIPOLYGON", srid=4326, spatial_index=False))

    department: Mapped["Department"] = relationship()


class DistrictHourlyStat(Base):
    """Historial por hora y distrito que no se borra (los cortes y reportes
    sueltos se borran a los 30 días). Solo hay fila si en esa hora pasó algo:
    sin fila = 0 minutos sin luz, 0 cortes, 0 reportes. hour = inicio de la
    hora, naive UTC."""
    __tablename__ = "district_hourly_stats"

    district_id: Mapped[int] = mapped_column(ForeignKey("districts.id", ondelete="CASCADE"), primary_key=True)
    hour: Mapped[datetime] = mapped_column(DateTime, primary_key=True)
    outage_minutes: Mapped[float] = mapped_column(Float, default=0)
    outages_started: Mapped[int] = mapped_column(Integer, default=0)
    reports_hay_luz: Mapped[int] = mapped_column(Integer, default=0)
    reports_sin_luz: Mapped[int] = mapped_column(Integer, default=0)


class DistrictStatsRun(Base):
    """Última hora ya escrita en district_hourly_stats (una sola fila, id=1),
    para saber desde dónde rellenar si el scraper estuvo parado."""
    __tablename__ = "district_stats_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    last_hour: Mapped[datetime] = mapped_column(DateTime)
