import logging
import threading
from sqlalchemy.orm import Session

from app.core.config import now_myt
from app.core.database import SessionLocal
from app.models.device import Device, get_device_member_ids
from app.models.schedule import Schedule
from app.models.telemetry import SwitchEvent
from app.services.audit_service import record_audit
from app.services.mqtt_service import mqtt_service
from app.services.ws_manager import ws_manager

logger = logging.getLogger("wattson.scheduler")

ROOM_CHANNELS = {
    1: (0, 1, 4),
    2: (2, 3, 5),
}


class ScheduleRunnerService:
    """Checks active ON/OFF schedules every 15 seconds in Malaysia Time (GMT+8)."""

    def __init__(self) -> None:
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._loop, daemon=True)
        self._thread.start()
        logger.info("Automated MYT schedule runner started")

    def stop(self) -> None:
        self._stop_event.set()

    def _loop(self) -> None:
        while not self._stop_event.wait(15.0):
            self._tick()

    def _tick(self) -> None:
        db = SessionLocal()
        try:
            now = now_myt()
            hhmm = now.strftime("%H:%M")
            today_str = now.strftime("%Y-%m-%d")
            weekday_str = str(now.weekday())  # 0=Mon..6=Sun

            due = (
                db.query(Schedule)
                .filter(Schedule.enabled.is_(True), Schedule.time_myt == hhmm)
                .all()
            )
            for sched in due:
                if sched.last_triggered_date == today_str:
                    continue
                days = {d.strip() for d in (sched.days_of_week or "").split(",") if d.strip()}
                if weekday_str not in days:
                    continue
                self._execute_schedule(db, sched, today_str, now)
        except Exception as exc:
            logger.warning("Schedule runner tick error: %s", exc)
        finally:
            db.close()

    def _execute_schedule(self, db: Session, sched: Schedule, today_str: str, now) -> None:
        device: Device | None = sched.device
        if not device:
            return

        turn_on = sched.action == "ON"
        target_indices: list[int] = []
        target_label = "All Circuits"

        if sched.target_type == "all":
            target_indices = [0, 1, 2, 3, 4, 5]
            target_label = "All Circuits"
        elif sched.target_type == "room" and sched.target_index in ROOM_CHANNELS:
            target_indices = list(ROOM_CHANNELS[sched.target_index])
            target_label = f"Room {sched.target_index} (All Circuits)"
        elif sched.target_type == "channel" and sched.target_index is not None:
            target_indices = [sched.target_index]
            ch_match = next((c for c in device.channels if c.channel_index == sched.target_index), None)
            target_label = ch_match.label if ch_match else f"Channel #{sched.target_index + 1}"

        affected = 0
        for ch in device.channels:
            if ch.channel_index not in target_indices:
                continue
            # Respect Admin Room Lock when schedule wants to turn ON
            room_locked = (ch.room_number == 1 and device.room1_locked) or (ch.room_number == 2 and device.room2_locked)
            if turn_on and room_locked:
                continue
            ch.is_on = turn_on
            if not turn_on:
                ch.last_current_a = 0.0
                ch.last_power_va = 0.0
            mqtt_service.publish_command(device.mac_address, {"cmd": "set", "ch": ch.channel_index, "state": 1 if turn_on else 0})
            affected += 1

        sched.last_triggered_date = today_str
        db.add(SwitchEvent(
            device_id=device.id,
            channel_index=sched.target_index if sched.target_type == "channel" else None,
            circuit_name=target_label,
            action=f"SCHEDULE {sched.action}",
            voltage_v=device.last_voltage,
            current_a=0.0,
            power_va=0.0,
            source=f"Schedule: {sched.name}",
            created_at=now,
        ))
        record_audit(
            db,
            action="SCHEDULE_TRIGGER",
            target=f"{device.name} · {target_label}",
            details=f"{sched.name} ({sched.time_myt} MYT) -> {sched.action} ({affected} circuit(s))",
            user_email="scheduler@wattson.local",
            user_name="Auto Scheduler",
            commit=False,
        )
        db.commit()
        logger.info("Executed schedule '%s' (%s) on %s", sched.name, sched.action, device.mac_address)

        ws_manager.broadcast_to_users(get_device_member_ids(device), {
            "type": "schedule_fired",
            "device_id": device.id,
            "schedule_id": sched.id,
            "name": sched.name,
            "action": sched.action,
            "target": target_label,
        })


scheduler_service = ScheduleRunnerService()
