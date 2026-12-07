import enum
from datetime import datetime

from geoalchemy2 import Geometry
from sqlalchemy import (
    Boolean, DateTime, Enum, Float, ForeignKey,
    Integer, JSON, String, Text, func,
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

    # Публичный код метки для ссылки вида /r/{share_code}. Наружу отдается
    # он, а не id: последовательный id позволил бы перебором вычитать все
    # метки страны через публичную страницу.
    share_code: Mapped[str | None] = mapped_column(String(12), unique=True, index=True, nullable=True)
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
