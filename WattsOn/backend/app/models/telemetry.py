from datetime import datetime
from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.config import now_myt
from app.core.database import Base


class TelemetryLog(Base):
    __tablename__ = "telemetry_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[int] = mapped_column(Integer, ForeignKey("devices.id", ondelete="CASCADE"), index=True, nullable=False)
    voltage_v: Mapped[float] = mapped_column(Float, nullable=False)
    total_current_a: Mapped[float] = mapped_column(Float, nullable=False)
    total_power_va: Mapped[float] = mapped_column(Float, nullable=False)
    channels_json: Mapped[str] = mapped_column(Text, nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_myt, index=True, nullable=False)

    device = relationship("Device", back_populates="telemetry_logs")


class SwitchEvent(Base):
    __tablename__ = "switch_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[int] = mapped_column(Integer, ForeignKey("devices.id", ondelete="CASCADE"), index=True, nullable=False)
    channel_index: Mapped[int | None] = mapped_column(Integer, nullable=True)
    circuit_name: Mapped[str] = mapped_column(String(80), nullable=False)
    action: Mapped[str] = mapped_column(String(48), nullable=False)
    voltage_v: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    current_a: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    power_va: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    source: Mapped[str] = mapped_column(String(48), default="Web UI", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_myt, index=True, nullable=False)

    device = relationship("Device", back_populates="switch_events")
