# 🚀 Firmware Flashing, Wi-Fi Provisioning & Pairing Guide

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](FLASHING_AND_SETUP.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](FLASHING_AND_SETUP_MY.md)**

---

## 1. Arduino IDE Prerequisites

1. Install **Arduino IDE 2.x** and add the **ESP32 Board Package** by *Espressif Systems* via **Boards Manager**.
2. Install these **4 libraries** via **Sketch → Include Library → Manage Libraries**:
   * **WiFiManager** by *tzapu*
   * **PubSubClient** by *Nick O'Leary*
   * **ArduinoJson** by *Benoit Blanchon* (v6 or v7)
   * **LiquidCrystal I2C** by *Frank de Brabander*

### Recommended Board Configuration
| Setting | Value |
| :--- | :--- |
| **Board** | `ESP32 Dev Module` |
| **Upload Speed** | `921600` (fallback `115200` if unstable) |
| **Flash Frequency** | `80 MHz` |
| **Serial Monitor Baud** | `115200` (`Both NL & CR`) |

---

## 2. Flashing the Production Firmware

1. Open `wattson_esp32_controller/wattson_esp32_controller.ino` in Arduino IDE.
2. *(Optional)* Update `DEFAULT_MQTT_HOST` and `DEFAULT_MQTT_PORT` if you prefer pre-filled defaults, or leave them as-is to configure live from your phone via the Captive Portal.
3. Connect the ESP32 via USB (disconnect 230V AC mains before connecting USB to your laptop for safety).
4. Click **Upload**.

---

## 3. First-Time Wi-Fi & MQTT Provisioning (`WiFiManager`)

No Wi-Fi SSID or password is ever hardcoded in firmware:

1. Power on the ESP32. The 20×4 LCD displays hardware initialization (`Relays 6-Ch: OK`, `Mux CD74HC: OK`, `ZMPT + ZMCT: OK`), then opens the **`WattsOn-Setup`** hotspot (displaying `AP: WattsOn-Setup`, `IP: 192.168.4.1`, and **`Timeout: 30 seconds`**).
2. Connect to **`WattsOn-Setup`** from a smartphone or laptop within 30 seconds (if no configuration is saved within 30s, the ESP32 restarts automatically to retry saved Wi-Fi). The setup captive portal opens automatically (or browse to `http://192.168.4.1`).
3. Tap **Configure WiFi**, select your 2.4 GHz Wi-Fi network, enter the Wi-Fi password, and fill in:
   * **MQTT Broker Host:** Your WattsOn server's MQTT hostname or IP (e.g. `mqtt.your-domain.com` or local LAN IP)
   * **MQTT Broker Port:** Your configured `MQTT_PORT` (default `1883` or `1896`)
4. Tap **Save**. The ESP32 stores the MQTT host/port in persistent flash (`Preferences` NVS) and reboots onto your network.

### Resetting Wi-Fi Credentials Later
* **Hardware Method:** Hold the onboard **`BOOT` button (`GPIO 0`)** for **5 seconds** — all relays safely switch OFF and `WattsOn-Setup` reopens.
* **USB Serial Method:** Type `RESETWIFI` in Serial Monitor (`115200 baud`).

---

## 4. Linking the ESP32 to WattsOn Dashboard Accounts

1. After Wi-Fi connects, open Serial Monitor (`115200 baud`) or type `MAC`:
   ```text
   PAIR THIS MAC IN WATTSON SETTINGS -> AA:BB:CC:DD:EE:FF
   ```
2. Sign in to the WattsOn web dashboard (`/login`).
3. Open **Settings → Pair / Join ESP32 Controller**, enter a friendly name and the MAC address, and click **Link Controller to Account**.
4. **Shared Multi-Account Support:** Multiple roommate or staff accounts can link the exact same ESP32 MAC address to share real-time 3D controls, schedules, and telemetry, while unrelated accounts remain strictly isolated.

---

## 5. USB Serial Bench Commands

| Command | Action |
| :--- | :--- |
| `STATUS` or `MAC` | Print ESP32 MAC address, IP, MQTT broker connection status & topic names |
| `ON <1..6>` / `OFF <1..6>` | Toggle individual load channels `#1..#6` locally & push instant MQTT update |
| `ON ALL` / `OFF ALL` | Switch all 6 relays ON or OFF |
| `RESETWIFI` | Wipe saved Wi-Fi credentials and restart into `WattsOn-Setup` portal |
