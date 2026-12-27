# 📡 MQTT Protocol Specification & Non-Blocking Firmware State Machine

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](MQTT_SPECIFICATION.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](MQTT_SPECIFICATION_MY.md)**

---

## 1. Broker Connection & Identity Parameters

| Parameter | Value / Format | Notes |
| :--- | :--- | :--- |
| **Protocol** | MQTT v3.1.1 over TCP | Configured via `WiFiManager` captive portal & stored in NVS |
| **Client ID** | `wattson-<MAC_NO_COLONS>` | Example: `wattson-AABBCCDDEEFF` (unique per hardware unit) |
| **Topic Prefix** | `wattson` | Configurable via `MQTT_TOPIC_PREFIX` |
| **Keep-Alive** | `5 seconds` | Enables fast broker LWT offline detection |
| **Socket Timeout** | `5 seconds` | Prevents blocking reconnect stalls |
| **Packet Buffer** | `1024 bytes` | Accommodates full 6-channel JSON telemetry payload |

---

## 2. Topic Architecture

Every ESP32 controller constructs isolated topics using its uppercase Wi-Fi MAC address (`AA:BB:CC:DD:EE:FF`):

| Direction | Topic Pattern | QoS | Retain | Purpose |
| :--- | :--- | :-: | :-: | :--- |
| **ESP32 → Server** | `wattson/{MAC}/telemetry` | `0` | `false` | Periodic 1.5s & instant post-command live readings |
| **Server → ESP32** | `wattson/{MAC}/cmd` | `1` | `false` | Relay switching commands (single channel or master all) |
| **ESP32 → Server (LWT)** | `wattson/{MAC}/status` | `1` | `true` | Birth (`online`) and Last Will (`offline`) presence |

---

## 3. JSON Payload Schemas

### A. Telemetry Publish (`wattson/{MAC}/telemetry`)
Published every `1500 ms` and immediately (`forcePublishNow = true`) whenever a relay state changes:
```json
{
  "voltage": 237.5,
  "loads": [
    { "id": 0, "relay": 0, "current": 0.000, "power": 0.0 },
    { "id": 1, "relay": 1, "current": 0.300, "power": 71.3 },
    { "id": 2, "relay": 0, "current": 0.000, "power": 0.0 },
    { "id": 3, "relay": 0, "current": 0.000, "power": 0.0 },
    { "id": 4, "relay": 1, "current": 0.092, "power": 21.8 },
    { "id": 5, "relay": 1, "current": 0.091, "power": 21.6 }
  ]
}
```

### B. Single-Channel Switch Command (`wattson/{MAC}/cmd`)
```json
{
  "cmd": "set",
  "ch": 1,
  "state": 1
}
```
* `ch`: Integer `0..5` (`0=R1-Socket1`, `1=R1-Socket2`, `2=R2-Socket1`, `3=R2-Socket2`, `4=R1-Lamp`, `5=R2-Lamp`)
* `state`: `1` (ON) or `0` (OFF)

### C. Master All-Channel Command (`wattson/{MAC}/cmd`)
```json
{
  "cmd": "all",
  "state": 0
}
```
* Used by the dashboard Master Switch and Server-Side Overload Protection Auto-Cutoff.

### D. Presence & Last Will (`wattson/{MAC}/status`)
* On MQTT connect: ESP32 publishes `"online"` (`retain=true`).
* On sudden power loss or Wi-Fi drop: Mosquitto broker automatically publishes `"offline"` (`retain=true`) once the `5 s` keep-alive expires. The backend also runs a strict `10 s` heartbeat watchdog.

---

## 4. Non-Blocking `millis()` Firmware Loop Architecture

The firmware avoids long `delay()` calls so incoming relay commands execute in **< 80 ms**:

1. **`checkBootButtonReset()`**: Polls `GPIO 0` (`BOOT`) via `millis()`; holding for 5 seconds clears saved Wi-Fi credentials and reopens the `WattsOn-Setup` portal.
2. **`handleSerialCommands()`**: Parses local USB serial bench commands (`STATUS`, `MAC`, `ON 1`, `OFF ALL`, `RESETWIFI`).
3. **`ensureMqttConnected()`**: Non-blocking 4-second retry interval via `millis()` if broker disconnects.
4. **`mqttClient.loop()`**: Serviced on every main loop iteration **and** between every 60 ms ADC sampling window (`1× voltage + 6× active current channels`), ensuring instant switch responsiveness even while sampling 50 Hz AC waveforms.
5. **Idle Channel Skip**: Channels whose relays are `OFF` skip ADC sampling and immediately report `0.000 A` / `0.0 VA`, minimizing sweep latency.
