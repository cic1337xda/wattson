# 🔌 Pemetaan Pin Perkakasan, Pendawaian & Keselamatan Elektrik

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](PINOUT_AND_WIRING.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](PINOUT_AND_WIRING_MY.md)**

---

## 1. Jadual Induk Litar (Beban ↔ Geganti ↔ ESP32 ↔ CD74HC4067)

| ID Saluran | Litar Beban | Modul Geganti 8-Ch | Pin GPIO ESP32 | Saluran Mux | Sensor Arus |
| :-: | :--- | :---: | :---: | :---: | :--- |
| `0` | **Bilik 1 · Soket 1** | Relay 5 (`IN5`) | `GPIO 26` | `C0` | ZMCT103C #1 |
| `1` | **Bilik 1 · Soket 2** | Relay 8 (`IN8`) | `GPIO 25` | `C1` | ZMCT103C #2 |
| `2` | **Bilik 2 · Soket 1** | Relay 3 (`IN3`) | `GPIO 18` | `C2` | ZMCT103C #3 |
| `3` | **Bilik 2 · Soket 2** | Relay 4 (`IN4`) | `GPIO 27` | `C3` | ZMCT103C #4 |
| `4` | **Bilik 1 · Lampu Siling** | Relay 1 (`IN1`) | `GPIO 23` | `C4` | ZMCT103C #5 |
| `5` | **Bilik 2 · Lampu Siling** | Relay 2 (`IN2`) | `GPIO 19` | `C5` | ZMCT103C #6 |
| — | *Saluran Ganti* | Relay 6 (`IN6`), Relay 7 (`IN7`) | *Tidak Diguna* | `C6–C15` | — |

> **Tetapan Pelompat Geganti:** Tetapkan pelompat H/L bagi Relay **1, 2, 3, 4, 5, dan 8** ke **`H` (HIGH Trigger)** supaya isyarat logik `3.3 V` ESP32 mengaktifkan *optocoupler* dengan stabil tanpa kebocoran voltan balik.

---

## 2. Multiplekser Analog (`CD74HC4067`) & Pembahagi Bias DC `2× 10kΩ`

ADC1 ESP32 hanya membaca voltan positif (`0 V – 3.3 V`). Pemasangan dua perintang `10 kΩ` seimbang pada talian `SIG` memberikan titik tengah DC `~1.65 V` (`~1654 mV`) supaya kitaran positif dan negatif gelombang AC dapat dibaca dengan tepat tanpa perlu melaras potensiometer satu persatu.

| Pin CD74HC4067 | Sambung Ke | Nota |
| :---: | :--- | :--- |
| `VCC` | ESP32 `3.3V` | Bekalan 3.3V stabil |
| `GND`, `EN`, `S3` | ESP32 `GND` | Sambung terus ke GND (`EN=LOW` aktifkan mux; `S3=LOW` pilih `C0–C7`) |
| `S0` | ESP32 `GPIO 16` (`RX2`) | Bit pemilihan saluran 0 |
| `S1` | ESP32 `GPIO 17` (`TX2`) | Bit pemilihan saluran 1 |
| `S2` | ESP32 `GPIO 4` (`D4`) | Bit pemilihan saluran 2 |
| `SIG` | ESP32 `GPIO 35` (`ADC1_CH7`) | Disambung ke titik tengah pembahagi bias `2× 10kΩ` |
| `C0` – `C5` | Pin `OUT` bagi 6× ZMCT103C | Mengikut Jadual Induk di atas |

```text
               ESP32 3.3V
                   │
               R1 [10kΩ]
                   │
MUX (SIG) ─────────┼─────────► ESP32 GPIO 35 (ADC1_CH7)
                   │
               R2 [10kΩ]
                   │
               ESP32 GND
```

---

## 3. Sensor Rujukan Voltan (`ZMPT101B`)

| Pin ZMPT101B | Sambung Ke | Nota |
| :---: | :--- | :--- |
| `VCC` | ESP32 `3.3V` | Mengehadkan ayunan isyarat analog ≤ 3.3 V |
| `GND` | ESP32 `GND` | Bumi (*ground*) sepunya sensor |
| `OUT` | ESP32 `GPIO 34` (`ADC1_CH6`) | Terus ke pin ADC1 khusus (tidak melalui mux) |
| `L` & `N` (Sisi AC) | Bekalan Utama AC 230V (*selari*) | Dipasang sebelum geganti sebagai rujukan grid |

> **Mengapa guna ADC1 (`GPIO 34` & `GPIO 35`)?** Pada ESP32, pin `ADC2` dikongsi bersama radio Wi-Fi dan tidak boleh dibaca semasa Wi-Fi aktif. Menggunakan `ADC1` memastikan bacaan sensor sentiasa tepat serentak dengan sambungan MQTT.

---

## 3B. Paparan LCD I2C 20×4 (Modul `PCF8574`)

| Pin LCD I2C | Sambung Ke | Nota |
| :---: | :--- | :--- |
| `VCC` | Hi-Link `+5V` (atau ESP32 `VIN`) | Bekalan lampu latar & kontras 5V |
| `GND` | `GND` Sepunya | Bumi sepunya bersama ESP32 |
| `SDA` | ESP32 `GPIO 21` | Data I2C perkakasan lalai ESP32 (auto-kesan `0x27` atau `0x3F`) |
| `SCL` | ESP32 `GPIO 22` | Jam I2C perkakasan lalai ESP32 |

---

## 4. Agihan Bekalan Kuasa (Hi-Link 5V 2A — Pendawaian *Star*)

Gunakan **Pendawaian *Star*** terus dari terminal output Hi-Link 5V 2A supaya lonjakan arus gegelung geganti tidak menyebabkan ESP32 ter-*reset*:

| Terminal Hi-Link 5V 2A | Sambung Ke | Tujuan |
| :--- | :--- | :--- |
| `+5V` (Cabang 1) | Geganti 8-Ch `DC+` | Kuasa gegelung geganti (~70 mA setiap geganti aktif) |
| `GND` (Cabang 1) | Geganti 8-Ch `DC-` | Laluan balik kuasa geganti |
| `+5V` (Cabang 2) | ESP32 `VIN (5V)` | Bekalan kuasa khusus ESP32 |
| `GND` (Cabang 2) | ESP32 `GND` | Bumi sepunya kuasa & logik |

Semua sensor voltan rendah (**1× ZMPT101B**, **6× ZMCT103C**, **1× CD74HC4067**) mengambil bekalan daripada **ESP32 `3.3V` & `GND`** supaya output analog tidak melebihi had `3.3 V`.

---

## 5. Pendawaian Voltan Tinggi AC 230V & Keselamatan Elektrik

> ⚠️ **AMARAN KESELAMATAN ELEKTRIK:** Voltan AC 230V boleh membawa maut. Putuskan bekalan utama dan sahkan ketiadaan voltan menggunakan multimeter sebelum menyentuh sebarang terminal AC. Asingkan laluan wayar AC 230V daripada litar DC 3.3V/5V secara fizikal.

1. **Input Live Sepunya:** Sambung talian Live (`L`) utama melalui MCB/fius ke terminal **`COM`** semua 6 geganti (Relay 1, 2, 3, 4, 5, 8).
2. **Live Tersuis Melalui Teras CT:** Lalukan **HANYA SATU wayar (wayar Live tersuis)** daripada terminal **`NO`** (*Normally Open*) setiap geganti menerusi lubang sensor ZMCT103C pasangannya terus ke terminal Live (`L`) beban. *(Melalukan Live dan Neutral serentak akan membatalkan medan magnet dan memberi bacaan `0 A`.)*
3. **Neutral & Bumi:** Sambung Neutral (`N`) secara selari ke kesemua 6 beban, dan Bumi (`E`) ke semua 4 soket dinding.
4. **Keselamatan Semasa *Boot*:** Perisian tegar menetapkan semua 6 pin geganti kepada `OUTPUT` + `LOW` (`RELAY_OFF`) sebagai arahan pertama dalam `setup()` bagi mengelakkan beban menyala secara tidak sengaja selepas gangguan bekalan.

---

## 6. Pemalar Kalibrasi Rujukan (Grid 50 Hz)

| Saluran | Beban | Faktor Kalibrasi | Paras Hingar (*Noise Floor* mV RMS) |
| :-: | :--- | :---: | :---: |
| Voltan | ZMPT101B (`GPIO 34`) | `1.05300` | `3.00` |
| `0` (`C0`) | Bilik 1 · Soket 1 | `0.00410` | `2.04` |
| `1` (`C1`) | Bilik 1 · Soket 2 | `0.00409` | `2.51` |
| `2` (`C2`) | Bilik 2 · Soket 1 | `0.00408` | `2.42` |
| `3` (`C3`) | Bilik 2 · Soket 2 | `0.00411` | `2.39` |
| `4` (`C4`) | Bilik 1 · Lampu Siling | `0.00138` | `2.52` |
| `5` (`C5`) | Bilik 2 · Lampu Siling | `0.00139` | `1.90` |
