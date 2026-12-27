# ⚡ WattsOn — ESP32 Smart Switch & 6-Channel Energy Controller

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](README_MY.md)**

---

## 🎯 Subsystem Overview

This directory contains the production ESP32 firmware and complete hardware documentation for the **WattsOn** two-room smart switch and calibrated AC energy monitoring controller.

The controller monitors **1× AC Grid Voltage Reference (`ZMPT101B`)** and **6× Independent AC Load Current Channels (`ZMCT103C`)** through a **16-Channel Analog Multiplexer (`CD74HC4067`)**, switches **6× High-Voltage Relays** (two rooms × 2 sockets + 1 ceiling lamp), and communicates over **MQTT** with automatic captive-portal Wi-Fi provisioning (`WiFiManager`).

---

## 📦 Bill of Materials (BOM)

| Qty | Component | Role in System |
| :-: | :--- | :--- |
| 1 | **ESP32 DevKit V1** (30/38-pin) | Main dual-core Wi-Fi MCU, ADC1 RMS sampling, MQTT client |
| 1 | **8-Channel 5V Relay Module (H/L Trigger)** | Switches 6× 230V AC circuits (jumper set to **`H` = HIGH trigger**) |
| 1 | **ZMPT101B AC Voltage Sensor** | Shared 230V AC grid voltage reference (`GPIO 34`) |
| 6 | **ZMCT103C 5A/5mA Current Sensors** | Per-circuit AC current measurement (2 sockets + 1 lamp per room) |
| 1 | **CD74HC4067 16-Channel Analog Multiplexer** | Multiplexes 6× ZMCT103C analog signals into 1 ADC1 pin (`GPIO 35`) |
| 2 | **`47 kΩ` Resistors (1/4W, 1%)** | DC bias voltage divider (`~1.65 V` midpoint) on multiplexer `SIG` |
| 1 | **20×4 I2C Character LCD (`PCF8574`)** | Live boot diagnostics, portal SSID/IP, telemetry pages & switch popups (`GPIO 21/22`) |
| 1 | **Hi-Link 5V 2A AC-DC Module (`HLK-10M05`)** | Isolated 230V AC → 5V DC power rail for ESP32, relay coils & LCD |

---

## 🧱 Hardware Block Diagram

```text
                       ┌──────────────────────┐
  230V AC Mains (L/N) ─┤ Hi-Link 5V 2A PSU    ├───► +5V / GND (Star Rail) ──► 8-Ch Relay Coils & ESP32 VIN
          │            └──────────────────────┘
          ├── (Parallel) ──► ZMPT101B Voltage Sensor ──────────────────────► ESP32 GPIO 34 (ADC1_CH6)
          │
          └── Live (COM) ──► 6× Relays (IN1,2,3,4,5,8) ◄───────────────────► ESP32 GPIOs (23,19,18,27,26,25)
                                  │
                               (NO Switched Live)
                                  │
                       6× ZMCT103C Current Sensors (C0..C5)
                                  │
                       CD74HC4067 Analog Multiplexer ◄─── S0/S1/S2 (GPIO 16,17,4)
                                  │
                     SIG + [2× 47kΩ Bias Divider (~1.65V)] ────────────────► ESP32 GPIO 35 (ADC1_CH7)
```

---

## 📚 Scoped Hardware Documentation

| Document | Description |
| :--- | :--- |
| **[PINOUT_AND_WIRING.md](PINOUT_AND_WIRING.md)** ([BM](PINOUT_AND_WIRING_MY.md)) | Full GPIO mapping, 2× `47kΩ` bias circuit, star power wiring, AC 230V safety & calibration constants |
| **[MQTT_SPECIFICATION.md](MQTT_SPECIFICATION.md)** ([BM](MQTT_SPECIFICATION_MY.md)) | Topic structure, telemetry/command JSON schemas, LWT online/offline contract & non-blocking loop |
| **[FLASHING_AND_SETUP.md](FLASHING_AND_SETUP.md)** ([BM](FLASHING_AND_SETUP_MY.md)) | Arduino IDE library installation, `WiFiManager` captive portal setup, MAC pairing & bench commands |
| **`wattson_esp32_controller/`** | Ready-to-flash production Arduino sketch (`wattson_esp32_controller.ino`) |
