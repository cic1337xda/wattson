from datetime import datetime
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.config import now_myt
from app.core.database import Base

# Exact locked hardware channel specs matching WattsOn ESP32 WIRING_PINOUT.md
DEFAULT_LOAD_CHANNELS = [
    {"channel_index": 0, "code": "R1-Socket1", "label": "Room 1 · Socket 1",     "room_number": 1, "load_type": "socket", "relay_number": 5, "gpio_pin": 26},
    {"channel_index": 1, "code": "R1-Socket2", "label": "Room 1 · Socket 2",     "room_number": 1, "load_type": "socket", "relay_number": 8, "gpio_pin": 25},
    {"channel_index": 2, "code": "R2-Socket1", "label": "Room 2 · Socket 1",     "room_number": 2, "load_type": "socket", "relay_number": 3, "gpio_pin": 18},
    {"channel_index": 3, "code": "R2-Socket2", "label": "Room 2 · Socket 2",     "room_number": 2, "load_type": "socket", "relay_number": 4, "gpio_pin": 27},
    {"channel_index": 4, "code": "R1-Lamp",    "label": "Room 1 · Ceiling Lamp", "room_number": 1, "load_type": "lamp",   "relay_number": 1, "gpio_pin": 23},
    {"channel_index": 5, "code": "R2-Lamp",    "label": "Room 2 · Ceiling Lamp", "room_number": 2, "load_type": "lamp",   "relay_number": 2, "gpio_pin": 19},
]


class Device(Base):
    __tablename__ = "devices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    owner_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    mac_address: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    is_online: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    overload_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    overload_limit_va: Mapped[float] = mapped_column(Float, default=1000.0, nullable=False)
    room1_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    room1_lock_reason: Mapped[str | None] = mapped_column(String(200), nullable=True)
    room2_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    room2_lock_reason: Mapped[str | None] = mapped_column(String(200), nullable=True)
    last_voltage: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_myt, nullable=False)

    owner = relationship("User", back_populates="devices")
    members = relationship("DeviceMember", back_populates="device", cascade="all, delete-orphan")
    channels = relationship("LoadChannel", back_populates="device", cascade="all, delete-orphan", order_by="LoadChannel.channel_index")
    telemetry_logs = relationship("TelemetryLog", back_populates="device", cascade="all, delete-orphan")
    switch_events = relationship("SwitchEvent", back_populates="device", cascade="all, delete-orphan")
    daily_usages = relationship("DailyEnergyUsage", back_populates="device", cascade="all, delete-orphan", order_by="DailyEnergyUsage.usage_date")
    schedules = relationship("Schedule", back_populates="device", cascade="all, delete-orphan", order_by="Schedule.time_myt")


class DeviceMember(Base):
    """Allows multiple user accounts to share & control the same ESP32 controller by MAC."""

    __tablename__ = "device_members"
    __table_args__ = (UniqueConstraint("device_id", "user_id", name="uq_device_member"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[int] = mapped_column(Integer, ForeignKey("devices.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    role: Mapped[str] = mapped_column(String(24), default="member", nullable=False)  # "owner" | "member"
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_myt, nullable=False)

    device = relationship("Device", back_populates="members")
    user = relationship("User", back_populates="device_memberships")


def get_device_member_ids(device: Device) -> set[int]:
    ids: set[int] = {device.owner_id}
    for m in device.members:
        ids.add(m.user_id)
    return ids


class LoadChannel(Base):
    __tablename__ = "load_channels"
    __table_args__ = (UniqueConstraint("device_id", "channel_index", name="uq_device_channel"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[int] = mapped_column(Integer, ForeignKey("devices.id", ondelete="CASCADE"), index=True, nullable=False)
    channel_index: Mapped[int] = mapped_column(Integer, nullable=False)
    code: Mapped[str] = mapped_column(String(32), nullable=False)
    label: Mapped[str] = mapped_column(String(80), nullable=False)
    room_number: Mapped[int] = mapped_column(Integer, nullable=False)
    load_type: Mapped[str] = mapped_column(String(16), nullable=False)
    relay_number: Mapped[int] = mapped_column(Integer, nullable=False)
    gpio_pin: Mapped[int] = mapped_column(Integer, nullable=False)
    is_on: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    last_current_a: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    last_power_va: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    today_kwh: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)

    device = relationship("Device", back_populates="channels")
