import json
import logging
import threading
import time
import paho.mqtt.client as mqtt

from app.core.config import now_myt, settings
from app.core.database import SessionLocal
from app.models.device import Device, get_device_member_ids
from app.models.telemetry import SwitchEvent, TelemetryLog
from app.services.ws_manager import ws_manager

logger = logging.getLogger("wattson.mqtt")

OFFLINE_TIMEOUT_SECONDS = 10.0  # Strict heartbeat timeout: ESP32 publishes every 1.5s


def is_device_strictly_online(device: Device) -> bool:
    if not device.is_online or not device.last_seen_at:
        return False
    return (now_myt() - device.last_seen_at).total_seconds() <= OFFLINE_TIMEOUT_SECONDS


class MqttBridgeService:
    """
    Bridges ESP32 MQTT telemetry, LWT status & relay control:
      - ESP32 publishes telemetry -> wattson/{MAC}/telemetry (every 1.5s)
      - ESP32 publishes LWT/status -> wattson/{MAC}/status ("online" / "offline")
      - Backend publishes command -> wattson/{MAC}/cmd
      - Strict Watchdog marks device offline within 10s if heartbeat stops
    """

    def __init__(self) -> None:
        self.client: mqtt.Client | None = None
        self.connected = False
        self._stop_event = threading.Event()
        self._watchdog_thread: threading.Thread | None = None

    def start(self) -> None:
        self._stop_event.clear()
        try:
            self.client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="wattson-backend")
            self.client.on_connect = self._on_connect
            self.client.on_message = self._on_message
            self.client.on_disconnect = self._on_disconnect
            self.client.connect_async(settings.MQTT_HOST, settings.MQTT_PORT, keepalive=30)
            self.client.loop_start()
            logger.info("MQTT bridge loop started (%s:%s)", settings.MQTT_HOST, settings.MQTT_PORT)
        except Exception as exc:
            logger.warning("MQTT bridge could not start immediately: %s", exc)

        self._watchdog_thread = threading.Thread(target=self._heartbeat_watchdog_loop, daemon=True)
        self._watchdog_thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self.client:
            try:
                self.client.loop_stop()
                self.client.disconnect()
            except Exception:
                pass

    def _on_connect(self, client, userdata, flags, reason_code, properties=None) -> None:
        self.connected = True
        telemetry_topic = f"{settings.MQTT_TOPIC_PREFIX}/+/telemetry"
        status_topic = f"{settings.MQTT_TOPIC_PREFIX}/+/status"
        client.subscribe([(telemetry_topic, 0), (status_topic, 1)])
        logger.info("Connected to MQTT broker; subscribed to %s and %s", telemetry_topic, status_topic)

    def _on_disconnect(self, client, userdata, disconnect_flags, reason_code, properties=None) -> None:
        self.connected = False

    def publish_command(self, mac_address: str, payload: dict) -> bool:
        if not self.client or not self.connected:
            logger.warning("MQTT not connected; command skipped for %s", mac_address)
            return False
        topic = f"{settings.MQTT_TOPIC_PREFIX}/{mac_address.upper()}/cmd"
        self.client.publish(topic, json.dumps(payload), qos=1)
        return True

    def _heartbeat_watchdog_loop(self) -> None:
        """Strictly marks any silent ESP32 offline if no telemetry arrives for >10s."""
        while not self._stop_event.wait(3.0):
            db = SessionLocal()
            try:
                now = now_myt()
                online_devices = db.query(Device).filter(Device.is_online.is_(True)).all()
                for dev in online_devices:
                    stale = (dev.last_seen_at is None) or ((now - dev.last_seen_at).total_seconds() > OFFLINE_TIMEOUT_SECONDS)
                    if stale:
                        dev.is_online = False
                        dev.last_voltage = 0.0
                        for ch in dev.channels:
                            ch.last_current_a = 0.0
                            ch.last_power_va = 0.0
                        db.commit()
                        logger.info("Watchdog: %s (%s) timed out -> OFFLINE", dev.name, dev.mac_address)
                        ws_manager.broadcast_to_users(get_device_member_ids(dev), {
                            "type": "device_status",
                            "device_id": dev.id,
                            "mac": dev.mac_address,
                            "is_online": False,
                            "reason": "heartbeat_timeout",
                            "timestamp": now.isoformat(),
                        })
            except Exception as exc:
                logger.warning("Watchdog check error: %s", exc)
            finally:
                db.close()

    def _on_message(self, client, userdata, msg) -> None:
        try:
            parts = msg.topic.split("/")
            if len(parts) < 3:
                return
            mac = parts[1].upper()
            kind = parts[2].lower()
            raw_text = msg.payload.decode("utf-8", errors="ignore").strip()

            if kind == "status":
                self._handle_lwt_status(mac, raw_text.lower())
            elif kind == "telemetry":
                data = json.loads(raw_text)
                self._handle_telemetry(mac, data)
        except Exception as exc:
            logger.warning("Failed processing MQTT message on %s: %s", msg.topic, exc)

    def _handle_lwt_status(self, mac: str, status_str: str) -> None:
        db = SessionLocal()
        try:
            device = db.query(Device).filter(Device.mac_address == mac).first()
            if not device:
                return
            now = now_myt()
            is_on = status_str == "online"
            device.is_online = is_on
            if is_on:
                device.last_seen_at = now
            else:
                device.last_voltage = 0.0
                for ch in device.channels:
                    ch.last_current_a = 0.0
                    ch.last_power_va = 0.0
            db.commit()
            logger.info("LWT Status for %s -> %s", mac, "ONLINE" if is_on else "OFFLINE")
            ws_manager.broadcast_to_users(get_device_member_ids(device), {
                "type": "device_status",
                "device_id": device.id,
                "mac": device.mac_address,
                "is_online": is_on,
                "reason": "mqtt_lwt",
                "timestamp": now.isoformat(),
            })
        finally:
            db.close()

    def _handle_telemetry(self, mac: str, data: dict) -> None:
        db = SessionLocal()
        try:
            device = db.query(Device).filter(Device.mac_address == mac).first()
            if not device:
                return

            voltage = float(data.get("voltage", 0.0))
            loads_in = data.get("loads", [])
            now = now_myt()

            elapsed_hours = 0.0
            if device.last_seen_at:
                dt_sec = max(0.0, min(60.0, (now - device.last_seen_at).total_seconds()))
                elapsed_hours = dt_sec / 3600.0

            total_i = 0.0
            total_p = 0.0
            channel_map = {ch.channel_index: ch for ch in device.channels}
            ws_loads = []

            for item in loads_in:
                idx = int(item.get("id", -1))
                ch = channel_map.get(idx)
                if not ch:
                    continue
                relay_on = bool(item.get("relay", False))
                # Enforce Admin Room Lock even if ESP32 reports a channel ON
                room_is_locked = (ch.room_number == 1 and device.room1_locked) or (ch.room_number == 2 and device.room2_locked)
                if room_is_locked and relay_on:
                    self.publish_command(mac, {"cmd": "set", "ch": idx, "state": 0})
                    relay_on = False

                curr = float(item.get("current", 0.0)) if relay_on else 0.0
                pwr = float(item.get("power", curr * voltage)) if relay_on else 0.0

                ch.is_on = relay_on
                ch.last_current_a = round(curr, 4)
                ch.last_power_va = round(pwr, 2)
                if elapsed_hours > 0 and pwr > 0:
                    ch.today_kwh = round(ch.today_kwh + (pwr / 1000.0) * elapsed_hours, 6)

                total_i += curr
                total_p += pwr
                ws_loads.append({
                    "id": idx,
                    "relay": relay_on,
                    "current": ch.last_current_a,
                    "power": ch.last_power_va,
                    "kwh": ch.today_kwh,
                })

            device.is_online = True
            device.last_voltage = round(voltage, 2)
            device.last_seen_at = now

            # Server-side overload safety protection
            if device.overload_enabled and total_p > device.overload_limit_va:
                self.publish_command(mac, {"cmd": "all", "state": 0})
                db.add(SwitchEvent(
                    device_id=device.id,
                    channel_index=None,
                    circuit_name="All Circuits",
                    action=f"OVERLOAD TRIP (>{int(device.overload_limit_va)} VA)",
                    voltage_v=device.last_voltage,
                    current_a=round(total_i, 3),
                    power_va=round(total_p, 1),
                    source="Safety Guard",
                    created_at=now,
                ))

            db.add(TelemetryLog(
                device_id=device.id,
                voltage_v=device.last_voltage,
                total_current_a=round(total_i, 4),
                total_power_va=round(total_p, 2),
                channels_json=json.dumps(ws_loads),
                recorded_at=now,
            ))
            db.commit()

            ws_manager.broadcast_to_users(get_device_member_ids(device), {
                "type": "telemetry",
                "device_id": device.id,
                "mac": device.mac_address,
                "voltage": device.last_voltage,
                "total_current": round(total_i, 3),
                "total_power": round(total_p, 1),
                "loads": ws_loads,
                "timestamp": now.isoformat(),
            })
        finally:
            db.close()


mqtt_service = MqttBridgeService()
