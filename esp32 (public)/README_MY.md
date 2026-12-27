# ⚡ WattsOn — Pengawal Suis Pintar & Pemantau Tenaga 6-Saluran ESP32

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](README_MY.md)**

---

## 🎯 Gambaran Keseluruhan Subsistem

Direktori ini mengandungi perisian tegar (*firmware*) produksi ESP32 serta dokumentasi perkakasan lengkap untuk sistem suis pintar dua bilik dan pemantauan tenaga AC terkalibrasi **WattsOn**.

Pengawal ini memantau **1× Rujukan Voltan Grid AC (`ZMPT101B`)** dan **6× Saluran Arus Beban AC Bebas (`ZMCT103C`)** melalui **Multiplekser Analog 16-Saluran (`CD74HC4067`)**, mengawal **6× Geganti Voltan Tinggi** (2 bilik × 2 soket + 1 lampu siling), dan berkomunikasi melalui **MQTT** dengan penetapan Wi-Fi automatik *captive portal* (`WiFiManager`).

---

## 📦 Senarai Bahan (BOM)

| Kuantiti | Komponen | Peranan Dalam Sistem |
| :-: | :--- | :--- |
| 1 | **ESP32 DevKit V1** (30/38-pin) | Mikropengawal Wi-Fi dwi-teras, pensampelan RMS ADC1, klien MQTT |
| 1 | **Modul Geganti 8-Saluran 5V (H/L Trigger)** | Pensuisan 6× litar AC 230V (pelompat ditetapkan pada **`H` = HIGH trigger**) |
| 1 | **Sensor Voltan AC ZMPT101B** | Rujukan voltan grid AC 230V berkongsi (`GPIO 34`) |
| 6 | **Sensor Arus ZMCT103C (5A/5mA)** | Pengukuran arus AC setiap litar (2 soket + 1 lampu bagi setiap bilik) |
| 1 | **Multiplekser Analog CD74HC4067 (16-Ch)** | Menggabungkan 6 isyarat analog ZMCT103C ke 1 pin ADC1 (`GPIO 35`) |
| 2 | **Perintang `47 kΩ` (1/4W, 1%)** | Pembahagi voltan bias DC (`~1.65 V`) pada pin `SIG` multiplekser |
| 1 | **LCD Karakter I2C 20×4 (`PCF8574`)** | Status inisialisasi, SSID/IP portal, halaman telemetri & *toast* suis (`GPIO 21/22`) |
| 1 | **Modul Bekalan Kuasa Hi-Link 5V 2A (`HLK-10M05`)** | Penukar terasing AC 230V → DC 5V untuk ESP32, gegelung geganti & LCD |

---

## 🧱 Rajah Blok Perkakasan

```text
                       ┌──────────────────────┐
  Bekalan AC 230V (L/N)┤ PSU Hi-Link 5V 2A    ├───► +5V / GND (Star Rail) ──► Gegelung Relay & ESP32 VIN
          │            └──────────────────────┘
          ├── (Selari) ──► Sensor Voltan ZMPT101B ─────────────────────────► ESP32 GPIO 34 (ADC1_CH6)
          │
          └── Live (COM) ─► 6× Geganti (IN1,2,3,4,5,8) ◄───────────────────► GPIO ESP32 (23,19,18,27,26,25)
                                  │
                            (NO Live Tersuis)
                                  │
                       6× Sensor Arus ZMCT103C (C0..C5)
                                  │
                       Multiplekser Analog CD74HC4067 ◄─── S0/S1/S2 (GPIO 16,17,4)
                                  │
                     SIG + [Pembahagi Bias 2× 47kΩ (~1.65V)] ──────────────► ESP32 GPIO 35 (ADC1_CH7)
```

---

## 📚 Dokumentasi Skop Perkakasan

| Dokumen | Penerangan |
| :--- | :--- |
| **[PINOUT_AND_WIRING_MY.md](PINOUT_AND_WIRING_MY.md)** ([EN](PINOUT_AND_WIRING.md)) | Pemetaan pin GPIO penuh, litar bias 2× `47kΩ`, pendawaian *star*, keselamatan AC 230V & kalibrasi |
| **[MQTT_SPECIFICATION_MY.md](MQTT_SPECIFICATION_MY.md)** ([EN](MQTT_SPECIFICATION.md)) | Struktur topik, skema JSON telemetri/arahan, kontrak LWT *online/offline* & gelung tidak menyekat |
| **[FLASHING_AND_SETUP_MY.md](FLASHING_AND_SETUP_MY.md)** ([EN](FLASHING_AND_SETUP.md)) | Pemasangan pustaka Arduino IDE, portal Wi-Fi `WiFiManager`, pemadanan MAC & arahan Serial |
| **`wattson_esp32_controller/`** | Kod produksi Arduino sedia muat naik (`wattson_esp32_controller.ino`) |
