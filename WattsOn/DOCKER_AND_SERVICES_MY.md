# 🐳 Topologi Docker, Perkhidmatan & Konfigurasi Persekitaran

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](DOCKER_AND_SERVICES.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](DOCKER_AND_SERVICES_MY.md)**

---

## 1. Seni Bina Rangkaian Berbilang Kontena

Kesemua kontena WattsOn dijalankan di dalam rangkaian jambatan Docker luaran berkongsi **`pwn20wnd-network`** dengan nama perkhidmatan, kontena, dan volum yang unik (`wattson_*`) bagi mengelakkan sebarang pertindihan DNS atau volum dengan projek lain pada pelayan yang sama.

```text
  Internet / LAN
        │
        ▼
  Cloudflare + Nginx Proxy Manager (SSL/TLS, WAF, Penghalaan Domain)
        │
        ├──── HTTPS ────► [ wattson_frontend :80  (Hos :8871) ]
        │                      ├── Aplikasi 3D & PWA (/manifest.webmanifest, /sw.js)
        │                      ├── Proksi /api/* ──► [ wattson_backend :8000 (Hos :8870) ]
        │                      └── Proksi /ws/*  ──► [ wattson_backend :8000 (WebSocket) ]
        │                                                 │              │
        │                                       SQLAlchemy ORM      Paho MQTT
        │                                                 ▼              ▼
        │                                [ wattson_db :5432 ]    [ wattson_mqtt :1883 ]
        │                                 (PostgreSQL 16)          (Mosquitto 2.0)
        │                                 (Hos :5475)              (Hos :1896 / WS :9003)
        │                                                                ▲
        └──── TCP :1896 (MQTT) ──────────────────────────────────────────┘
                                                                  Pengawal ESP32
```

---

## 2. Matriks Perkhidmatan & Penamaan Unik

| Nama Perkhidmatan & Kontena | Imej / Binaan | Port Dalaman | Port Hos (`.env`) | Pengerasan Keselamatan | Volum |
| :--- | :--- | :---: | :---: | :--- | :--- |
| **`wattson_db`** | `postgres:16-alpine` | `5432` | `DB_PORT` (`5475`) | *Healthcheck* `pg_isready`, zon waktu MYT (`TZ` + `PGTZ`) | `wattson_pgdata` |
| **`wattson_mqtt`** | `eclipse-mosquitto:2.0` | `1883`, `9001` | `MQTT_PORT` (`1896`), `MQTT_WS_PORT` (`9003`) | Fail konfigurasi baca-sahaja (`:ro`), zon waktu MYT | `./mosquitto/config/mosquitto.conf:ro` |
| **`wattson_backend`** | `./backend` (`python:3.11-slim`) | `8000` | `APP_PORT` (`8870`) | Pengguna bukan-root `USER appuser`, auto `alembic upgrade head` | — |
| **`wattson_frontend`** | `./frontend` (`nginx:alpine`) | `80` | `FRONTEND_PORT` (`8871`) | Pengepala MIME PWA lengkap, `sw.js` `no-cache` | — |

---

## 3. Piawaian Produksi Dalam `docker-compose.yml`

1. **Tiada Nama Generik:** Semua perkhidmatan, kontena, dan volum menggunakan awalan `wattson_` (`wattson_db`, `wattson_mqtt`, `wattson_backend`, `wattson_frontend`, `wattson_pgdata`) supaya DNS dalaman tidak pernah bertembung di `pwn20wnd-network`.
2. **Penyelarasan Zon Waktu Malaysia (`Asia/Kuala_Lumpur` / GMT+8):**
   * `TZ=Asia/Kuala_Lumpur` ditetapkan pada kesemua 4 kontena.
   * `PGTZ=Asia/Kuala_Lumpur` ditetapkan pada `wattson_db`.
   * Pelayan menggunakan `ZoneInfo("Asia/Kuala_Lumpur")` untuk tamat tempoh OTP, log audit, laporan 30 hari, dan penjadual automatik.
3. **Giliran Log Docker Terkawal:** Setiap perkhidmatan mengehadkan log JSON kepada `10m` setiap fail dengan `max-file: "3"` (maksimum `30 MB` setiap kontena).
4. **Migrasi Pangkalan Data Automatik:** `wattson_backend` melaksanakan `alembic upgrade head` secara automatik setiap kali bermula (`0001_initial_schema` → `0002_admin_room_lock_audit` → `0003_schedules` → `0004_shared_device_members`).

---

## 4. Rujukan Pemboleh Ubah Persekitaran (`.env`)

| Pemboleh Ubah | Contoh / Lalai | Tujuan |
| :--- | :--- | :--- |
| `APP_ENV` | `production` | Mod persekitaran aplikasi |
| `TZ` | `Asia/Kuala_Lumpur` | Zon waktu sistem (MYT GMT+8) |
| `FRONTEND_PORT` / `APP_PORT` | `8871` / `8870` | Port hos untuk Nginx & FastAPI |
| `DB_PORT` | `5475` | Port hos untuk PostgreSQL 16 |
| `MQTT_PORT` / `MQTT_WS_PORT` | `1896` / `9003` | Port hos untuk Mosquitto TCP & WebSocket |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `wattson_user` / *(rahsia)* / `wattson_db` | Kelayakan pangkalan data PostgreSQL |
| `DATABASE_URL` | `postgresql://...@wattson_db:5432/wattson_db` | Rentetan sambungan SQLAlchemy menggunakan hos `wattson_db` |
| `SECRET_KEY` | *(heks 64-aksara)* | Kunci tandatangan JWT HS256 |
| `COOKIE_SECURE` | `true` (HTTPS) / `false` (HTTP tempatan) | Mengaktifkan atribut `Secure` pada kuki sesi `HttpOnly` |
| `ALLOWED_ORIGINS` | `https://wattson.example.com` | Senarai asal (*origins*) dibenarkan untuk CORS & CSRF |
| `SUPER_ADMIN_EMAIL` | `admin@example.com` | E-mel pentadbir utama yang dilindungi |
| `RESEND_API_KEY` / `RESEND_FROM_EMAIL` | `re_...` / `WattsOn <wattson@mail.example.com>` | Kunci API Resend untuk e-mel OTP & pemulihan |
| `MQTT_BROKER_HOST` / `MQTT_BROKER_PORT` | `wattson_mqtt` / `1883` | Sasaran broker MQTT dalaman Docker |
| `MQTT_TOPIC_PREFIX` | `wattson` | Awalan ruang nama topik MQTT |

---

## 5. Arahan Operasi Berguna

```bash
# Semak port hos yang masih kosong sebelum pemasangan
ss -tulpn

# Bina semula backend & frontend sahaja selepas kemas kini kod (tanpa gangguan DB)
docker compose up -d --build wattson_backend wattson_frontend

# Pantau log langsung semua kontena
docker compose logs -f --tail=100

# Semak versi migrasi Alembic semasa
docker exec wattson_backend alembic current
```
