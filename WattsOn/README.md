# 🖥️ WattsOn — Cloud Server, Docker Stack & Interactive 3D Dashboard

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](README_MY.md)**

---

## 🎯 Subsystem Overview

This directory contains the complete containerized **WattsOn** server platform: a modular **FastAPI** backend, **PostgreSQL 16** time-series/relational store with **Alembic** migrations, **Eclipse Mosquitto 2.0** MQTT broker, and a **Three.js + Chart.js + Installable PWA** Liquid Glass frontend served by **Nginx**.

### Technology Stack

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Frontend & PWA** | Vanilla JS, Three.js, Chart.js, Nginx, Service Worker | Interactive 3D two-room office twin, room click inspection, `kW`/`kWh`/`VA` analytics, Android & iOS PWA |
| **Backend API** | FastAPI (Python 3.11), Uvicorn, SQLAlchemy 2, Alembic | REST API, WebSocket live telemetry hub, MYT scheduler, MQTT bridge, Admin RBAC |
| **Database** | PostgreSQL 16 (Alpine) | Users, OTPs, shared ESP32 memberships, 30-day room usage, switch logs, schedules, audit trail |
| **IoT Messaging** | Eclipse Mosquitto 2.0 | Low-latency MQTT broker with retained LWT online/offline tracking |
| **Email Service** | Resend REST API | Transactional 6-digit registration OTP and password recovery emails |

---

## 🚀 Quick Deployment Commands

```bash
# 1. Ensure shared Docker network exists
docker network inspect pwn20wnd-network >/dev/null 2>&1 || docker network create pwn20wnd-network

# 2. Configure environment variables
cp .env.example .env
# Edit .env with strong database passwords, JWT SECRET_KEY, RESEND_API_KEY, and SUPER_ADMIN_EMAIL

# 3. Build and start all 4 WattsOn containers
docker compose up -d --build

# 4. Verify backend health & database connectivity
curl -s http://localhost:8870/api/v1/health
```

---

## 📦 Active Containers

| Service / Container | Internal Port | Default Host Port | Purpose |
| :--- | :---: | :---: | :--- |
| `wattson_frontend` | `80` | `8871` | Static 3D Dashboard, PWA assets, reverse proxy to `/api/` & `/ws/` |
| `wattson_backend` | `8000` | `8870` | FastAPI application (runs as non-root `appuser` + auto-runs Alembic migrations) |
| `wattson_db` | `5432` | `5475` | PostgreSQL 16 (`Asia/Kuala_Lumpur` / GMT+8) |
| `wattson_mqtt` | `1883` / `9001` | `1896` / `9003` | Eclipse Mosquitto 2.0 broker for ESP32 controllers |

---

## 📚 Scoped Server Documentation

| Document | Scope |
| :--- | :--- |
| **[API_DOCUMENTATION.md](API_DOCUMENTATION.md)** ([BM](API_DOCUMENTATION_MY.md)) | Full REST & WebSocket API specification with request/response envelopes |
| **[DOCKER_AND_SERVICES.md](DOCKER_AND_SERVICES.md)** ([BM](DOCKER_AND_SERVICES_MY.md)) | Container topology, non-generic naming, ports, log rotation, MYT timezone & `.env` matrix |
| **[SECURITY_AND_ARCHITECTURE.md](SECURITY_AND_ARCHITECTURE.md)** ([BM](SECURITY_AND_ARCHITECTURE_MY.md)) | Cryptographic auth, CSRF/headers, RBAC Admin Panel, shared ESP32 isolation, LWT watchdog & scheduler |
