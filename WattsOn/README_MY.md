# 🖥️ WattsOn — Pelayan Awan, Tindanan Docker & Papan Pemuka 3D Interaktif

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](README_MY.md)**

---

## 🎯 Gambaran Keseluruhan Subsistem

Direktori ini mengandungi keseluruhan platform pelayan berkontena **WattsOn**: bahagian belakang modular **FastAPI**, pangkalan data **PostgreSQL 16** dengan migrasi **Alembic**, broker MQTT **Eclipse Mosquitto 2.0**, dan papan pemuka web **Three.js + Chart.js + PWA** bergaya *Liquid Glass* yang dihidangkan oleh **Nginx**.

### Tindanan Teknologi

| Lapisan | Teknologi | Peranan |
| :--- | :--- | :--- |
| **Antaramuka & PWA** | Vanilla JS, Three.js, Chart.js, Nginx, Service Worker | Model pejabat 3D dua bilik interaktif, pemeriksaan klik bilik, analitik `kW`/`kWh`/`VA`, PWA Android & iOS |
| **API Pelayan** | FastAPI (Python 3.11), Uvicorn, SQLAlchemy 2, Alembic | REST API, hab WebSocket masa nyata, penjadual MYT, jambatan MQTT, RBAC Admin |
| **Pangkalan Data** | PostgreSQL 16 (Alpine) | Pengguna, OTP, perkongsian ESP32, penggunaan bilik 30 hari, log suis, jadual automatik, jejak audit |
| **Pemesejan IoT** | Eclipse Mosquitto 2.0 | Broker MQTT latensi rendah dengan pengesanan LWT *online/offline* |
| **Perkhidmatan E-mel** | Resend REST API | Penghantaran kod OTP 6-digit untuk pendaftaran dan tetapan semula kata laluan |

---

## 🚀 Arahan Pemasangan Pantas

```bash
# 1. Pastikan rangkaian Docker berkongsi wujud
docker network inspect pwn20wnd-network >/dev/null 2>&1 || docker network create pwn20wnd-network

# 2. Sediakan pemboleh ubah persekitaran
cp .env.example .env
# Sunting .env dengan kata laluan pangkalan data, SECRET_KEY, RESEND_API_KEY, dan SUPER_ADMIN_EMAIL

# 3. Bina dan jalankan kesemua 4 kontena WattsOn
docker compose up -d --build

# 4. Sahkan kesihatan pelayan & sambungan pangkalan data
curl -s http://localhost:8870/api/v1/health
```

---

## 📦 Senarai Kontena Aktif

| Perkhidmatan / Kontena | Port Dalaman | Port Hos Lalai | Tujuan |
| :--- | :---: | :---: | :--- |
| `wattson_frontend` | `80` | `8871` | Papan Pemuka 3D, aset PWA, proksi terbalik ke `/api/` & `/ws/` |
| `wattson_backend` | `8000` | `8870` | Aplikasi FastAPI (pengguna bukan-root `appuser` + auto-migrasi Alembic) |
| `wattson_db` | `5432` | `5475` | PostgreSQL 16 (`Asia/Kuala_Lumpur` / GMT+8) |
| `wattson_mqtt` | `1883` / `9001` | `1896` / `9003` | Broker Eclipse Mosquitto 2.0 untuk pengawal ESP32 |

---

## 📚 Dokumentasi Skop Pelayan

| Dokumen | Skop |
| :--- | :--- |
| **[API_DOCUMENTATION_MY.md](API_DOCUMENTATION_MY.md)** ([EN](API_DOCUMENTATION.md)) | Rujukan penuh REST & WebSocket API bersama contoh sampul JSON |
| **[DOCKER_AND_SERVICES_MY.md](DOCKER_AND_SERVICES_MY.md)** ([EN](DOCKER_AND_SERVICES.md)) | Topologi kontena, penamaan unik, pemetaan port, giliran log, zon waktu MYT & jadual `.env` |
| **[SECURITY_AND_ARCHITECTURE_MY.md](SECURITY_AND_ARCHITECTURE_MY.md)** ([EN](SECURITY_AND_ARCHITECTURE.md)) | Pengesahan kriptografi, CSRF/pengepala keselamatan, Panel Admin RBAC, perkongsian ESP32, *watchdog* LWT & penjadual |
