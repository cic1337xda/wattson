<p align="center">
  <img src="logo.svg" width="120" height="120" alt="WattsOn Logo" />
</p>

<h1 align="center">WattsOn</h1>

<p align="center">
  <b>Smart Building Switchboard &amp; Real-Time 6-Channel AC Energy Monitoring Platform with Interactive 3D Digital Twin</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Edge-ESP32%20%2B%20CD74HC4067-3d63dd?style=for-the-badge&logo=espressif&logoColor=white" alt="ESP32" />
  <img src="https://img.shields.io/badge/Backend-FastAPI%20%2B%20WebSocket-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/Database-PostgreSQL%2016-336791?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
  <img src="https://img.shields.io/badge/Protocol-MQTT%20%2B%20LWT-660066?style=for-the-badge&logo=eclipsemosquitto&logoColor=white" alt="MQTT" />
  <img src="https://img.shields.io/badge/Frontend-Three.js%203D%20%2B%20PWA-111113?style=for-the-badge&logo=threedotjs&logoColor=white" alt="Three.js PWA" />
  <img src="https://img.shields.io/badge/Infra-Docker%20Compose-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker" />
  <img src="https://img.shields.io/badge/Auth-JWT%20HttpOnly%20%2B%20OTP-32D74B?style=for-the-badge" alt="JWT HttpOnly OTP" />
</p>

> **WattsOn** is a full-stack smart building energy management platform built for two-room commercial and residential spaces (2 sockets + 1 ceiling lamp per room). It pairs an **ESP32** 6-channel calibrated AC sensor & relay controller with a containerized **FastAPI + PostgreSQL + Mosquitto** backend and an installable **Android & iOS PWA** featuring a live interactive **3D skyscraper digital twin**, real-time **`kW` / `kWh` / `VA`** telemetry, Malaysia **TNB tiered billing**, automated **MYT ON/OFF schedules**, shared multi-account control, and a server-enforced **Admin Control Panel**.

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](README_MY.md)**

---

## 🏗️ High-Level System Architecture

```text
+---------------------------------------------------------------------------------------------------+
|                           WATTSON — END-TO-END SYSTEM ARCHITECTURE                                |
+---------------------------------------------------------------------------------------------------+

  [ 230V AC Two-Room Distribution Box ]
    ├── 1× ZMPT101B Voltage Ref (GPIO 34)
    ├── 6× ZMCT103C Current Sensors ──► CD74HC4067 16-Ch Mux + 2×47kΩ Bias (GPIO 35)
    ├── 6× 5V High-Trigger Relays (GPIOs 26, 25, 18, 27, 23, 19)
    └── Hi-Link 5V 2A Isolated PSU (Star Power Rail)
                       │
                       ▼ (Wi-Fi via WiFiManager Captive Portal "WattsOn-Setup")
        +------------------------------+
        |   ESP32 Controller (Edge)    |   Publishes 1.5s RMS Telemetry + 5s Keep-Alive LWT
        +------------------------------+
                       │  MQTT (TCP :1896)
                       ▼
        +------------------------------+        +------------------------------------------+
        |  wattson_mqtt (Mosquitto)    |◄──────►|  wattson_backend (FastAPI, Non-Root)     |
        +------------------------------+        |   • MQTT Bridge + 10s Presence Watchdog  |
                                                |   • MYT (GMT+8) Automated Scheduler      |
        +------------------------------+        |   • Shared Multi-Account WebSocket Hub   |
        |  wattson_db (PostgreSQL 16)  |◄──────►|   • Admin RBAC, Room Lock & Audit Logs   |
        +------------------------------+        |   • Bcrypt + HttpOnly JWT + CSRF + OTP   |
                                                +--------------------+---------------------+
                                                                     │ HTTPS / WSS + Resend API
                                                                     ▼
                                                +------------------------------------------+
                                                |  wattson_frontend (Nginx + 3D PWA)       |
                                                |   • Interactive 3D Skyscraper Twin       |
                                                |   • Click-Room Usage Inspector (kW/kWh)  |
                                                |   • Android & iOS Installable PWA        |
                                                +------------------------------------------+
```

---

## 🔌 Hardware Circuit & Wiring Schematic

<p align="center">
  <img src="Schematic_wattson_2026-12-27.png" width="860" alt="WattsOn Hardware Circuit Schematic" />
</p>

* 📄 **Download Printable Schematic PDF:** [`Schematic_wattson_2026-12-27.pdf`](Schematic_wattson_2026-12-27.pdf)
* 📄 **Detailed Wiring, Bias Divider & Electrical Safety Guide:** [`esp32 (public)/PINOUT_AND_WIRING.md`](esp32%20(public)/PINOUT_AND_WIRING.md)

---

## 📌 Hardware Pinout Table

| ESP32 Pin | Connected Component | Signal Description | Electrical / Hardware Specs |
| :---: | :--- | :--- | :--- |
| `GPIO 26` | 8-Ch Relay `IN5` (Relay 5) | Room 1 · Socket 1 Control | `3.3 V` Digital Output · Jumper **`H`** (HIGH Trigger) |
| `GPIO 25` | 8-Ch Relay `IN8` (Relay 8) | Room 1 · Socket 2 Control | `3.3 V` Digital Output · Jumper **`H`** (HIGH Trigger) |
| `GPIO 18` | 8-Ch Relay `IN3` (Relay 3) | Room 2 · Socket 1 Control | `3.3 V` Digital Output · Jumper **`H`** (HIGH Trigger) |
| `GPIO 27` | 8-Ch Relay `IN4` (Relay 4) | Room 2 · Socket 2 Control | `3.3 V` Digital Output · Jumper **`H`** (HIGH Trigger) |
| `GPIO 23` | 8-Ch Relay `IN1` (Relay 1) | Room 1 · Ceiling Lamp Control | `3.3 V` Digital Output · Jumper **`H`** (HIGH Trigger) |
| `GPIO 19` | 8-Ch Relay `IN2` (Relay 2) | Room 2 · Ceiling Lamp Control | `3.3 V` Digital Output · Jumper **`H`** (HIGH Trigger) |
| `GPIO 34` | `ZMPT101B` (`OUT`) | AC Grid Voltage Reference | `ADC1_CH6` (Input-only, Wi-Fi safe, 12-bit, `11 dB`) |
| `GPIO 35` | `CD74HC4067` (`SIG`) | Multiplexed Current Signal (`C0–C5`) | `ADC1_CH7` + **`2× 47 kΩ`** DC Bias (`~1.65 V` mid) |
| `GPIO 16` | `CD74HC4067` (`S0`) | Mux Address Bit 0 | `3.3 V` Digital Output (`S3` & `EN` tied to `GND`) |
| `GPIO 17` | `CD74HC4067` (`S1`) | Mux Address Bit 1 | `3.3 V` Digital Output |
| `GPIO 4` | `CD74HC4067` (`S2`) | Mux Address Bit 2 | `3.3 V` Digital Output |
| `GPIO 21` | I2C LCD 20×4 (`SDA`) | Live Display & Switch Toast Data | Hardware I2C `SDA` (auto-detects `0x27` / `0x3F`, `5 V` VCC) |
| `GPIO 22` | I2C LCD 20×4 (`SCL`) | Live Display & Switch Toast Clock | Hardware I2C `SCL` |
| `GPIO 0` | Onboard `BOOT` Button | Wi-Fi Reset Trigger | `INPUT_PULLUP` — hold **5 seconds** to open `WattsOn-Setup` (`30 s` timeout) |
| `VIN / GND` | Hi-Link `HLK-10M05` | `5 V / 2 A` Star Power Rail | Isolated AC 230V → 5V DC (separate branch to Relay `DC+`) |
| `3.3V / GND` | All Sensors & Mux | Regulated `3.3 V` Logic Rail | Powers `ZMPT101B`, `6× ZMCT103C`, `CD74HC4067`, bias divider |

---

## ✨ Key Features & Technical Highlights

* **Interactive 3D Cutaway Skyscraper Digital Twin (`Three.js`):** Real-time day/night sky dome, sun/moon/stars, drifting clouds, swappable 3D socket appliances, and **clickable room floors** that highlight the selected room and open its live `kW`/`A`/`VA` + 30-day `kWh`/`RM` room breakdown card with quick **Room ON / Room OFF** control.
* **Dual `kW` + `kWh` Telemetry & Malaysia TNB Tariff Engine:** Displays instantaneous demand in **`kW`** and **`VA`** alongside daily/30-day **`kWh`** consumption and tiered Malaysia TNB domestic billing (`RM 0.218` → `RM 0.546 / kWh`).
* **Automated MYT (GMT+8) ON / OFF Schedules:** Background scheduler executes recurring weekday/weekend rules for **All Circuits**, **Room 1**, **Room 2**, or **Individual Channels** in Malaysia Time while respecting Admin Room Locks.
* **Shared Multi-Account ESP32 Pairing:** Multiple roommates or office staff can link the exact same ESP32 MAC address in **Settings** (`device_members` table) with live multi-user WebSocket sync and safe per-user unpairing.
* **Admin Control Panel & Penalty Room Power-Off Lock:** Server-enforced RBAC console to promote/add admins, inspect full login & switch audit trails, and power off & lock Room 1 or Room 2 across REST, Scheduler, and MQTT layers.
* **Installable Android & iOS PWA:** Native Chrome `beforeinstallprompt` install flow on Android/Desktop and Safari *Add to Home Screen* guide on iOS, powered by a network-first Service Worker.
* **Strict Hardware Presence & Safety:** `5 s` MQTT LWT keep-alive + `10 s` server/client heartbeat watchdog for instant Online/Offline accuracy, plus configurable **Overload Auto-Cutoff** protection.
* **On-Device 20×4 I2C LCD Display & Switch Toast Popups:** Displays step-by-step hardware init checks, `WattsOn-Setup` captive portal SSID/IP (`30 s` timeout), auto-rotating live building `kW`/`VA`/`V`/`A` + Room 1 & Room 2 telemetry pages, and instant `2.8 s` popup notifications whenever any switch toggles from the dashboard.
* **Single-ADC Multiplexed AC RMS Sampling:** Reads 6× `ZMCT103C` current sensors through a `CD74HC4067` multiplexer biased via `2× 47 kΩ` resistors (`~1.65 V` midpoint) over 50 Hz AC windows with automatic DC-offset removal and noise-floor gating.

---

## 📂 Repository Structure

```text
.
├── README.md                                  # Primary English documentation
├── README_MY.md                               # Bahasa Melayu documentation
├── logo.svg                                   # Project brand vector logo
├── favicon.svg / favicon.ico                  # Multi-resolution browser icons
├── Schematic_wattson_2026-12-27.png           # High-resolution hardware schematic preview
├── Schematic_wattson_2026-12-27.pdf           # Printable vector hardware schematic
│
├── esp32 (public)/                            # Hardware & ESP32 Production Firmware Scope
│   ├── README.md / README_MY.md               # Hardware overview, BOM & block diagram
│   ├── PINOUT_AND_WIRING.md / _MY.md          # Complete GPIO pinout, bias divider & AC safety
│   ├── MQTT_SPECIFICATION.md / _MY.md         # Topic architecture, JSON payloads & LWT spec
│   ├── FLASHING_AND_SETUP.md / _MY.md         # Arduino IDE, WiFiManager portal & pairing guide
│   └── wattson_esp32_controller/
│       └── wattson_esp32_controller.ino       # Configurable production ESP32 firmware
│
└── WattsOn/                                   # Server, Docker & Web Dashboard Scope
    ├── README.md / README_MY.md               # Tech stack, containers & quick deployment
    ├── API_DOCUMENTATION.md / _MY.md          # Full REST & WebSocket API reference
    ├── DOCKER_AND_SERVICES.md / _MY.md        # Multi-container topology, ports & .env guide
    ├── SECURITY_AND_ARCHITECTURE.md / _MY.md  # Security controls, RBAC, watchdog & scheduler
    ├── docker-compose.yml                     # 4-container production orchestration (wattson_*)
    ├── .env.example                           # Sanitized environment template
    ├── mosquitto/config/mosquitto.conf        # Eclipse Mosquitto 2.0 broker config
    ├── backend/                               # Modular FastAPI + SQLAlchemy + Alembic backend
    │   ├── Dockerfile                         # Non-root appuser container image
    │   ├── requirements.txt
    │   ├── alembic/versions/                  # Automated database schema migrations
    │   └── app/
    │       ├── main.py                        # Minimal FastAPI entry point & lifecycle hooks
    │       ├── core/                          # Config (MYT), DB, Bcrypt/JWT security, CSRF middleware
    │       ├── models/                        # User, OTP, Device, DeviceMember, Telemetry, Audit, Schedule
    │       ├── schemas/                       # Pydantic validation schemas
    │       ├── api/v1/                        # Auth, Devices, Telemetry, Schedules, Admin, Health
    │       └── services/                      # MQTT bridge, MYT scheduler, WS manager, Resend, Seeder
    └── frontend/                              # Liquid Glass 3D Dashboard & Installable PWA
        ├── Dockerfile                         # Nginx Alpine static & reverse proxy image
        ├── nginx.conf                         # SPA routing, API/WS proxy & PWA headers
        ├── manifest.webmanifest / sw.js       # Android & iOS PWA manifest & Service Worker
        ├── icons/                             # 192px, 512px & 180px Apple touch icons
        ├── index.html / login.html / privacy.html / 404.html
        ├── robots.txt / sitemap.xml / llms.txt
        ├── css/style.css                      # Radix Royal Blue + Liquid Glass responsive styles
        └── js/                                # office-3d.js, charts.js, app.js, auth.js
```

---

## 🚀 Quick Start Guide

### 1. Deploy the Docker Stack (`WattsOn/`)
```bash
# Ensure the shared Docker network exists
docker network inspect pwn20wnd-network >/dev/null 2>&1 || docker network create pwn20wnd-network

# Configure environment variables
cd WattsOn
cp .env.example .env
# Edit .env with strong credentials, SECRET_KEY, RESEND_API_KEY, and SUPER_ADMIN_EMAIL

# Build and start all 4 containers
docker compose up -d --build

# Verify healthcheck
curl -s http://localhost:8870/api/v1/health
```
> See [`WattsOn/DOCKER_AND_SERVICES.md`](WattsOn/DOCKER_AND_SERVICES.md) for detailed port bindings, reverse proxy setup, and operational commands.

### 2. Flash & Provision the ESP32 (`esp32 (public)/`)
1. Open `esp32 (public)/wattson_esp32_controller/wattson_esp32_controller.ino` in **Arduino IDE** with libraries **`WiFiManager`** (tzapu), **`PubSubClient`**, **`ArduinoJson`**, and **`LiquidCrystal I2C`** (Frank de Brabander) installed.
2. Flash to **`ESP32 Dev Module`** and power on.
3. Connect your phone/laptop to the **`WattsOn-Setup`** Wi-Fi hotspot, select your Wi-Fi network, enter your MQTT broker host & port, and click **Save**.
4. Copy the MAC address printed on Serial (`115200 baud`), sign in to the WattsOn web dashboard, and link it in **Settings → Pair / Join ESP32 Controller**.
> See [`esp32 (public)/FLASHING_AND_SETUP.md`](esp32%20(public)/FLASHING_AND_SETUP.md) for the complete setup walkthrough.

---

## 📜 License
* Developed for **Educational Purposes Only**.
