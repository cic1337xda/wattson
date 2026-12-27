# 🔌 Hardware Pinout, Wiring & Electrical Safety

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](PINOUT_AND_WIRING.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](PINOUT_AND_WIRING_MY.md)**

---

## 1. Master Circuit Mapping (Load ↔ Relay ↔ ESP32 ↔ CD74HC4067)

| Channel ID | Load Circuit | 8-Ch Relay Board | ESP32 GPIO | Mux Channel | Current Sensor |
| :-: | :--- | :---: | :---: | :---: | :--- |
| `0` | **Room 1 · Socket 1** | Relay 5 (`IN5`) | `GPIO 26` | `C0` | ZMCT103C #1 |
| `1` | **Room 1 · Socket 2** | Relay 8 (`IN8`) | `GPIO 25` | `C1` | ZMCT103C #2 |
| `2` | **Room 2 · Socket 1** | Relay 3 (`IN3`) | `GPIO 18` | `C2` | ZMCT103C #3 |
| `3` | **Room 2 · Socket 2** | Relay 4 (`IN4`) | `GPIO 27` | `C3` | ZMCT103C #4 |
| `4` | **Room 1 · Ceiling Lamp** | Relay 1 (`IN1`) | `GPIO 23` | `C4` | ZMCT103C #5 |
| `5` | **Room 2 · Ceiling Lamp** | Relay 2 (`IN2`) | `GPIO 19` | `C5` | ZMCT103C #6 |
| — | *Spare Channels* | Relay 6 (`IN6`), Relay 7 (`IN7`) | *Unused* | `C6–C15` | — |

> **Relay Trigger Setting:** Set the H/L trigger jumper on Relay channels **1, 2, 3, 4, 5, and 8** to **`H` (HIGH Trigger)** so ESP32 `3.3 V` GPIO signals switch the optocouplers reliably without leakage back-feed.

---

## 2. Analog Multiplexer (`CD74HC4067`) & `2× 47kΩ` DC Bias Divider

ESP32 ADC1 only reads positive voltages (`0 V – 3.3 V`). Adding two matched `47 kΩ` resistors on the shared `SIG` line biases the AC current waveform cleanly to `~1.65 V` (`~1654 mV`) so both positive and negative AC half-cycles stay within linear ADC1 range without manual potentiometer tuning on every sensor.

| CD74HC4067 Pin | Connect To | Notes |
| :---: | :--- | :--- |
| `VCC` | ESP32 `3.3V` | Clean regulated 3.3V rail |
| `GND`, `EN`, `S3` | ESP32 `GND` | Tie directly to GND (`EN=LOW` enables mux; `S3=LOW` selects `C0–C7`) |
| `S0` | ESP32 `GPIO 16` (`RX2`) | Channel select bit 0 |
| `S1` | ESP32 `GPIO 17` (`TX2`) | Channel select bit 1 |
| `S2` | ESP32 `GPIO 4` (`D4`) | Channel select bit 2 |
| `SIG` | ESP32 `GPIO 35` (`ADC1_CH7`) | Connected to center node of `2× 47kΩ` bias divider |
| `C0` – `C5` | `OUT` pins of 6× ZMCT103C | Mapped per Master Table above |

```text
               ESP32 3.3V
                   │
               R1 [47kΩ]
                   │
MUX (SIG) ─────────┼─────────► ESP32 GPIO 35 (ADC1_CH7)
                   │
               R2 [47kΩ]
                   │
               ESP32 GND
```

---

## 3. Voltage Reference Sensor (`ZMPT101B`)

| ZMPT101B Pin | Connect To | Notes |
| :---: | :--- | :--- |
| `VCC` | ESP32 `3.3V` | Keeps peak analog swing strictly ≤ 3.3 V |
| `GND` | ESP32 `GND` | Common sensor ground |
| `OUT` | ESP32 `GPIO 34` (`ADC1_CH6`) | Direct dedicated ADC1 pin (bypasses mux) |
| `L` & `N` (AC Side) | 230V AC Mains (*parallel*) | Connected upstream of relays as live grid reference |

> **Why ADC1 (`GPIO 34` & `GPIO 35`)?** On ESP32, `ADC2` pins are shared with the Wi-Fi RF transceiver and cannot be read while Wi-Fi is active. Using `ADC1_CH6` and `ADC1_CH7` guarantees uninterrupted sampling alongside active Wi-Fi/MQTT traffic.

---

## 3B. 20×4 I2C LCD Display (`PCF8574` Backpack)

| LCD I2C Pin | Connect To | Notes |
| :---: | :--- | :--- |
| `VCC` | Hi-Link `+5V` (or ESP32 `VIN`) | Standard 5V backlight & contrast supply |
| `GND` | Common `GND` | Shared ground with ESP32 |
| `SDA` | ESP32 `GPIO 21` | Default ESP32 hardware I2C data (auto-detects `0x27` or `0x3F`) |
| `SCL` | ESP32 `GPIO 22` | Default ESP32 hardware I2C clock |

---

## 4. Power Distribution (Hi-Link 5V 2A — Star Wiring)

Always use **Star Wiring** from the Hi-Link 5V 2A output terminals to avoid relay-coil switching transients resetting the ESP32:

| Hi-Link 5V 2A Terminal | Connect To | Purpose |
| :--- | :--- | :--- |
| `+5V` (Branch 1) | 8-Ch Relay `DC+` | Drives 5V relay coils (~70 mA per active coil) |
| `GND` (Branch 1) | 8-Ch Relay `DC-` | Relay power return |
| `+5V` (Branch 2) | ESP32 `VIN (5V)` | Dedicated ESP32 power feed |
| `GND` (Branch 2) | ESP32 `GND` | Common logic & power ground |

All low-voltage sensors (**1× ZMPT101B**, **6× ZMCT103C**, **1× CD74HC4067**) draw power from **ESP32 `3.3V` & `GND`** so analog outputs can never exceed `3.3 V`.

---

## 5. High-Voltage 230V AC Wiring & Safety Notes

> ⚠️ **ELECTRICAL SAFETY WARNING:** 230V AC mains voltage is lethal. Disconnect mains power and verify zero voltage with a multimeter before touching any AC terminal. Keep all high-voltage AC conductors physically separated from low-voltage 3.3V/5V DC wiring.

1. **Common Live Input:** Connect Mains Live (`L`) via MCB/fuse protection to the **`COM`** terminal of all 6 relays (Relays 1, 2, 3, 4, 5, 8).
2. **Switched Live Through CT Core:** Route **ONLY ONE single conductor (the switched Live wire)** from each relay's **`NO`** (Normally Open) terminal through the center aperture of its matching ZMCT103C transformer, then to the Load Live (`L`) terminal. *(Passing both Live and Neutral through the CT cancels the magnetic field to `0 A`.)*
3. **Neutral & Earth:** Connect Mains Neutral (`N`) in parallel to all 6 loads, and Mains Earth (`E`) to all 4 wall sockets.
4. **Boot-Time Relay Safety:** Firmware sets all 6 relay GPIOs to `OUTPUT` + `LOW` (`RELAY_OFF`) as the very first instruction in `setup()` to prevent unintended load energization during power recovery.

---

## 6. Reference Calibration Constants (50 Hz Mains)

| Channel | Load | Calibration Factor | Noise Floor (mV RMS) |
| :-: | :--- | :---: | :---: |
| Voltage | ZMPT101B (`GPIO 34`) | `1.05300` | `3.00` |
| `0` (`C0`) | Room 1 · Socket 1 | `0.00410` | `2.04` |
| `1` (`C1`) | Room 1 · Socket 2 | `0.00409` | `2.51` |
| `2` (`C2`) | Room 2 · Socket 1 | `0.00408` | `2.42` |
| `3` (`C3`) | Room 2 · Socket 2 | `0.00411` | `2.39` |
| `4` (`C4`) | Room 1 · Ceiling Lamp | `0.00138` | `2.52` |
| `5` (`C5`) | Room 2 · Ceiling Lamp | `0.00139` | `1.90` |
