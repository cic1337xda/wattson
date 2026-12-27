from datetime import datetime
from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.config import now_myt
from app.core.database import Base


class Schedule(Base):
    __tablename__ = "schedules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[int] = mapped_column(Integer, ForeignKey("devices.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    target_type: Mapped[str] = mapped_column(String(16), nullable=False)  # "channel" | "room" | "all"
    target_index: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 0..5 for channel, 1..2 for room
    action: Mapped[str] = mapped_column(String(8), nullable=False)  # "ON" | "OFF"
    time_myt: Mapped[str] = mapped_column(String(5), nullable=False, index=True)  # "HH:MM" in GMT+8
    days_of_week: Mapped[str] = mapped_column(String(32), default="0,1,2,3,4,5,6", nullable=False)  # 0=Mon..6=Sun
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    last_triggered_date: Mapped[str | None] = mapped_column(String(16), nullable=True)  # "YYYY-MM-DD"
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_myt, nullable=False)

    device = relationship("Device", back_populates="schedules")
