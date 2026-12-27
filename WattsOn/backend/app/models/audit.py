from datetime import date, datetime
from sqlalchemy import Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.config import now_myt
from app.core.database import Base


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True)
    user_email: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    user_name: Mapped[str] = mapped_column(String(120), nullable=False)
    action: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    target: Mapped[str] = mapped_column(String(160), default="-", nullable=False)
    details: Mapped[str] = mapped_column(Text, default="", nullable=False)
    ip_address: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_myt, index=True, nullable=False)

    user = relationship("User", back_populates="audit_logs")


class DailyEnergyUsage(Base):
    __tablename__ = "daily_energy_usage"
    __table_args__ = (UniqueConstraint("device_id", "usage_date", name="uq_device_usage_date"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[int] = mapped_column(Integer, ForeignKey("devices.id", ondelete="CASCADE"), index=True, nullable=False)
    usage_date: Mapped[date] = mapped_column(Date, index=True, nullable=False)

    # Room 1 breakdown (kWh)
    r1_sock1_kwh: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    r1_sock2_kwh: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    r1_lamp_kwh: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)

    # Room 2 breakdown (kWh)
    r2_sock1_kwh: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    r2_sock2_kwh: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    r2_lamp_kwh: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)

    peak_power_va: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    avg_voltage_v: Mapped[float] = mapped_column(Float, default=237.5, nullable=False)

    device = relationship("Device", back_populates="daily_usages")
