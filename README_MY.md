<p align="center">
  <img src="logo.svg" width="120" height="120" alt="Logo WattsOn" />
</p>

<h1 align="center">WattsOn</h1>

<p align="center">
  <b>Papan Suis Bangunan Pintar &amp; Platform Pemantauan Tenaga AC 6-Saluran Masa Nyata dengan Kembar Digital 3D Interaktif</b>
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

> **WattsOn** ialah platform pengurusan tenaga bangunan pintar tindanan penuh yang direka untuk ruang pejabat dan kediaman dua bilik (2 soket + 1 lampu siling setiap bilik). Ia menggabungkan pengawal geganti & sensor AC 6-saluran terkalibrasi berasaskan **ESP32** dengan pelayan berkontena **FastAPI + PostgreSQL + Mosquitto** serta aplikasi web **PWA Android & iOS** yang menampilkan **kembar digital bangunan 3D interaktif**, telemetri masa nyata **`kW` / `kWh` / `VA`**, pengiraan bil bertingkat **TNB Malaysia**, **jadual automatik ON/OFF waktu MYT**, sokongan **perkongsian berbilang akaun**, dan **Panel Kawalan Admin** di sisi pelayan.

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](README_MY.md)**

---

## 🏗️ Seni Bina Sistem Peringkat Tinggi

```text
+---------------------------------------------------------------------------------------------------+
|                             WATTSON — SENI BINA SISTEM HUJUNG KE HUJUNG                           |
+---------------------------------------------------------------------------------------------------+

  [ Kotak Agihan AC 230V Dua Bilik ]
    ├── 1× Rujukan Voltan ZMPT101B (GPIO 34)
    ├── 6× Sensor Arus ZMCT103C ──► Mux Analog 16-Ch CD74HC4067 + Bias 2×47kΩ (GPIO 35)
    ├── 6× Geganti 5V HIGH-Trigger (GPIO 26, 25, 18, 27, 23, 19)
    └── PSU Terasing Hi-Link 5V 2A (Pendawaian Star)
                       │
                       ▼ (Wi-Fi melalui Captive Portal WiFiManager "WattsOn-Setup")
        +------------------------------+
        |   Pengawal ESP32 (Pinggir)   |   Hantar Telemetri RMS 1.5s + LWT Keep-Alive 5s
        +------------------------------+
                       │  MQTT (TCP :1896)
                       ▼
        +------------------------------+        +------------------------------------------+
        |  wattson_mqtt (Mosquitto)    |◄──────►|  wattson_backend (FastAPI, Bukan-Root)   |
        +------------------------------+        |   • Jambatan MQTT + Watchdog 10 Saat     |
                                                |   • Penjadual Automatik MYT (GMT+8)      |
        +------------------------------+        |   • Hab WebSocket Berbilang Akaun        |
        |  wattson_db (PostgreSQL 16)  |◄──────►|   • RBAC Admin, Kunci Bilik & Log Audit  |
        +------------------------------+        |   • Bcrypt + JWT HttpOnly + CSRF + OTP   |
                                                +--------------------+---------------------+
                                                                     │ HTTPS / WSS + Resend API
                                                                     ▼
                                                +------------------------------------------+
                                                |  wattson_frontend (Nginx + PWA 3D)       |
                                                |   • Kembar Digital Pencakar Langit 3D    |
                                                |   • Klik Bilik -> Kad Penggunaan kW/kWh  |
                                                |   • Aplikasi PWA Android & iOS           |
                                                +------------------------------------------+
```

---

## 🔌 Skematik Litar & Pendawaian Perkakasan

<p align="center">
  <img src="Schematic_wattson_2026-12-27.png" width="860" alt="Skematik Litar Perkakasan WattsOn" />
</p>

* 📄 **Muat Turun Skematik PDF Boleh Cetak:** [`Schematic_wattson_2026-12-27.pdf`](Schematic_wattson_2026-12-27.pdf)
* 📄 **Panduan Terperinci Pinout, Pembahagi Bias & Keselamatan Elektrik:** [`esp32 (public)/PINOUT_AND_WIRING_MY.md`](esp32%20(public)/PINOUT_AND_WIRING_MY.md)

---

## 📌 Jadual Pemetaan Pin Perkakasan

| Pin ESP32 | Komponen Disambung | Penerangan Isyarat | Spesifikasi Elektrik / Perkakasan |
| :---: | :--- | :--- | :--- |
| `GPIO 26` | Geganti 8-Ch `IN5` (Relay 5) | Kawalan Bilik 1 · Soket 1 | Output Digital `3.3 V` · Pelompat **`H`** (HIGH Trigger) |
| `GPIO 25` | Geganti 8-Ch `IN8` (Relay 8) | Kawalan Bilik 1 · Soket 2 | Output Digital `3.3 V` · Pelompat **`H`** (HIGH Trigger) |
| `GPIO 18` | Geganti 8-Ch `IN3` (Relay 3) | Kawalan Bilik 2 · Soket 1 | Output Digital `3.3 V` · Pelompat **`H`** (HIGH Trigger) |
| `GPIO 27` | Geganti 8-Ch `IN4` (Relay 4) | Kawalan Bilik 2 · Soket 2 | Output Digital `3.3 V` · Pelompat **`H`** (HIGH Trigger) |
| `GPIO 23` | Geganti 8-Ch `IN1` (Relay 1) | Kawalan Bilik 1 · Lampu Siling | Output Digital `3.3 V` · Pelompat **`H`** (HIGH Trigger) |
| `GPIO 19` | Geganti 8-Ch `IN2` (Relay 2) | Kawalan Bilik 2 · Lampu Siling | Output Digital `3.3 V` · Pelompat **`H`** (HIGH Trigger) |
| `GPIO 34` | `ZMPT101B` (`OUT`) | Rujukan Voltan Grid AC | `ADC1_CH6` (Input sahaja, selamat dengan Wi-Fi, 12-bit) |
| `GPIO 35` | `CD74HC4067` (`SIG`) | Isyarat Arus Termultipleks (`C0–C5`) | `ADC1_CH7` + Bias DC **`2× 47 kΩ`** (`~1.65 V` tengah) |
| `GPIO 16` | `CD74HC4067` (`S0`) | Bit Alamat Mux 0 | Output Digital `3.3 V` (`S3` & `EN` ke `GND`) |
| `GPIO 17` | `CD74HC4067` (`S1`) | Bit Alamat Mux 1 | Output Digital `3.3 V` |
| `GPIO 4` | `CD74HC4067` (`S2`) | Bit Alamat Mux 2 | Output Digital `3.3 V` |
| `GPIO 21` | LCD I2C 20×4 (`SDA`) | Data Paparan Langsung & Notifikasi Suis | I2C Perkakasan `SDA` (auto-kesan `0x27` / `0x3F`, `5 V` VCC) |
| `GPIO 22` | LCD I2C 20×4 (`SCL`) | Jam Paparan Langsung & Notifikasi Suis | I2C Perkakasan `SCL` |
| `GPIO 0` | Butang `BOOT` Papan | Pencetus Reset Wi-Fi | `INPUT_PULLUP` — tahan **5 saat** untuk buka `WattsOn-Setup` (tamat masa `30 s`) |
| `VIN / GND` | Hi-Link `HLK-10M05` | Talian Kuasa Star `5 V / 2 A` | AC 230V → DC 5V terasing (cabang berasingan ke Relay `DC+`) |
| `3.3V / GND` | Semua Sensor & Mux | Talian Logik `3.3 V` | Membekalkan kuasa `ZMPT101B`, `6× ZMCT103C`, `CD74HC4067` |

---

## ✨ Ciri Utama & Sorotan Teknikal

* **Kembar Digital Bangunan Pencakar Langit 3D Interaktif (`Three.js`):** Langit siang/malam masa nyata, matahari/bulan/bintang, awan bergerak, peralatan soket 3D boleh tukar, serta **lantai bilik boleh diklik** untuk menyerlahkan bilik pilihan dan memaparkan kad pecahan penggunaan langsung `kW`/`A`/`VA` + 30 hari `kWh`/`RM` bersama butang pantas **Room ON / Room OFF**.
* **Telemetri Dwi-Unit `kW` + `kWh` & Enjin Tarif TNB Malaysia:** Memaparkan permintaan kuasa semasa dalam **`kW`** dan **`VA`** di samping penggunaan tenaga harian/30 hari dalam **`kWh`** serta anggaran bil bertingkat domestik TNB (`RM 0.218` → `RM 0.546 / kWh`).
* **Jadual Automatik ON / OFF Waktu Malaysia (MYT GMT+8):** Penjadual latar belakang melaksanakan peraturan berulang hari bekerja/hujung minggu untuk **Semua Litar**, **Bilik 1**, **Bilik 2**, atau **Saluran Individu** sambil menghormati Kunci Bilik Admin.
* **Perkongsian ESP32 Berbilang Akaun:** Beberapa penghuni bilik atau staf pejabat boleh memautkan alamat MAC ESP32 yang sama dalam **Settings** (`device_members`) dengan penyegerakan WebSocket langsung dan pemutusan pautan selamat mengikut pengguna.
* **Panel Kawalan Admin & Kunci Penalti Tutup Kuasa Bilik:** Konsol RBAC di sisi pelayan untuk menambah/menaik taraf pentadbir, menyemak log audit log masuk & pensuisan penuh, serta mematikan kuasa dan mengunci Bilik 1 atau Bilik 2 merentasi API, Penjadual, dan MQTT.
* **Aplikasi PWA Android & iOS Boleh Dipasang:** Pemasangan terus melalui *prompt* natif Chrome pada Android/Desktop serta panduan *Add to Home Screen* Safari pada iOS menggunakan *Service Worker* berkeutamaan rangkaian.
* **Pengesanan Kehadiran Ketat & Perlindungan Beban Lampau:** *Keep-alive* MQTT LWT `5 s` + *watchdog* denyut pelayan/klien `10 s` untuk status *Online/Offline* yang tepat, di samping pemotongan automatik **Overload Guard**.
* **Paparan LCD I2C 20×4 & Notifikasi *Toast* Suis Langsung:** Memaparkan status inisialisasi komponen, SSID/IP portal `WattsOn-Setup` (tamat masa `30 s`), putaran automatik halaman telemetri `kW`/`VA`/`V`/`A` + Bilik 1 & Bilik 2, serta notifikasi *popup* segera `2.8 s` setiap kali suis ditekan daripada papan pemuka.
* **Pensampelan RMS AC Termultipleks 1-ADC:** Membaca 6× sensor arus `ZMCT103C` melalui multiplekser `CD74HC4067` dengan pembahagi bias `2× 47 kΩ` (`~1.65 V`) sepanjang kitaran AC 50 Hz beserta penyingkiran ofset DC automatik.

---

## 📂 Struktur Repositori

```text
.
├── README.md                                  # Dokumentasi utama Bahasa Inggeris
├── README_MY.md                               # Dokumentasi Bahasa Melayu
├── logo.svg                                   # Logo vektor jenama projek
├── favicon.svg / favicon.ico                  # Ikon pelayar berbilang resolusi
├── Schematic_wattson_2026-12-27.png           # Pratonton skematik perkakasan resolusi tinggi
├── Schematic_wattson_2026-12-27.pdf           # Skematik vektor perkakasan boleh cetak
│
├── esp32 (public)/                            # Skop Perkakasan & Perisian Tegar Produksi ESP32
│   ├── README.md / README_MY.md               # Gambaran perkakasan, BOM & rajah blok
│   ├── PINOUT_AND_WIRING.md / _MY.md          # Pinout GPIO penuh, litar bias & keselamatan AC
│   ├── MQTT_SPECIFICATION.md / _MY.md         # Seni bina topik, muatan JSON & spesifikasi LWT
│   ├── FLASHING_AND_SETUP.md / _MY.md         # Arduino IDE, portal WiFiManager & panduan pemadanan
│   └── wattson_esp32_controller/
│       └── wattson_esp32_controller.ino       # Perisian tegar produksi ESP32 boleh dikonfigurasi
│
└── WattsOn/                                   # Skop Pelayan, Docker & Papan Pemuka Web
    ├── README.md / README_MY.md               # Tindanan teknologi, kontena & pemasangan pantas
    ├── API_DOCUMENTATION.md / _MY.md          # Rujukan penuh REST & WebSocket API
    ├── DOCKER_AND_SERVICES.md / _MY.md        # Topologi kontena, port & panduan .env
    ├── SECURITY_AND_ARCHITECTURE.md / _MY.md  # Kawalan keselamatan, RBAC, watchdog & penjadual
    ├── docker-compose.yml                     # Orkestrasi produksi 4 kontena (wattson_*)
    ├── .env.example                           # Templat persekitaran bersih
    ├── mosquitto/config/mosquitto.conf        # Konfigurasi broker Eclipse Mosquitto 2.0
    ├── backend/                               # Pelayan modular FastAPI + SQLAlchemy + Alembic
    │   ├── Dockerfile                         # Imej kontena bukan-root appuser
    │   ├── requirements.txt
    │   ├── alembic/versions/                  # Migrasi skema pangkalan data automatik
    │   └── app/
    │       ├── main.py                        # Titik masuk FastAPI & kitar hayat perkhidmatan
    │       ├── core/                          # Konfigurasi (MYT), DB, keselamatan Bcrypt/JWT, CSRF
    │       ├── models/                        # User, OTP, Device, DeviceMember, Telemetry, Audit, Schedule
    │       ├── schemas/                       # Skema pengesahan Pydantic
    │       ├── api/v1/                        # Auth, Devices, Telemetry, Schedules, Admin, Health
    │       └── services/                      # Jambatan MQTT, penjadual MYT, WS manager, Resend, Seeder
    └── frontend/                              # Papan Pemuka 3D Liquid Glass & PWA Boleh Dipasang
        ├── Dockerfile                         # Imej Nginx Alpine statik & proksi terbalik
        ├── nginx.conf                         # Penghalaan SPA, proksi API/WS & pengepala PWA
        ├── manifest.webmanifest / sw.js       # Manifes PWA Android & iOS serta Service Worker
        ├── icons/                             # Ikon aplikasi 192px, 512px & Apple touch 180px
        ├── index.html / login.html / privacy.html / 404.html
        ├── robots.txt / sitemap.xml / llms.txt
        ├── css/style.css                      # Gaya responsif Radix Royal Blue + Liquid Glass
        └── js/                                # office-3d.js, charts.js, app.js, auth.js
```

---

## 🚀 Panduan Permulaan Pantas

### 1. Jalankan Tindanan Docker (`WattsOn/`)
```bash
# Pastikan rangkaian Docker berkongsi wujud
docker network inspect pwn20wnd-network >/dev/null 2>&1 || docker network create pwn20wnd-network

# Sediakan pemboleh ubah persekitaran
cd WattsOn
cp .env.example .env
# Sunting .env dengan kata laluan kukuh, SECRET_KEY, RESEND_API_KEY, dan SUPER_ADMIN_EMAIL

# Bina dan hidupkan kesemua 4 kontena
docker compose up -d --build

# Sahkan status kesihatan pelayan
curl -s http://localhost:8870/api/v1/health
```
> Rujuk [`WattsOn/DOCKER_AND_SERVICES_MY.md`](WattsOn/DOCKER_AND_SERVICES_MY.md) untuk pemetaan port, proksi terbalik, dan arahan operasi.

### 2. Muat Naik & Tetapkan ESP32 (`esp32 (public)/`)
1. Buka `esp32 (public)/wattson_esp32_controller/wattson_esp32_controller.ino` dalam **Arduino IDE** dengan pustaka **`WiFiManager`** (tzapu), **`PubSubClient`**, **`ArduinoJson`**, dan **`LiquidCrystal I2C`** (Frank de Brabander) dipasang.
2. Muat naik ke **`ESP32 Dev Module`** dan hidupkan kuasa.
3. Sambungkan telefon atau komputer riba ke *hotspot* Wi-Fi **`WattsOn-Setup`**, pilih rangkaian Wi-Fi anda, masukkan hos & port broker MQTT anda, dan tekan **Save**.
4. Salin alamat MAC yang dicetak pada Serial Monitor (`115200 baud`), log masuk ke papan pemuka web WattsOn, dan pautkannya dalam **Settings → Pair / Join ESP32 Controller**.
> Rujuk [`esp32 (public)/FLASHING_AND_SETUP_MY.md`](esp32%20(public)/FLASHING_AND_SETUP_MY.md) untuk panduan lengkap langkah demi langkah.

---

## 📜 Lesen
* Dibangunkan untuk **Tujuan Pendidikan Sahaja** (*Developed for Educational Purposes Only*).
