# 🐳 Docker Topology, Services & Environment Configuration

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](DOCKER_AND_SERVICES.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](DOCKER_AND_SERVICES_MY.md)**

---

## 1. Multi-Container Network Architecture

All WattsOn containers run on the shared external Docker bridge network **`pwn20wnd-network`** with unique, project-scoped service, container, and volume names (`wattson_*`) to guarantee zero DNS or volume collisions when co-hosted alongside other stacks.

```text
  Internet / LAN
        │
        ▼
  Cloudflare + Nginx Proxy Manager (SSL/TLS, WAF, Domain Routing)
        │
        ├──── HTTPS ────► [ wattson_frontend :80  (Host :8871) ]
        │                      ├── Static 3D App & PWA (/manifest.webmanifest, /sw.js)
        │                      ├── Proxy /api/* ──► [ wattson_backend :8000 (Host :8870) ]
        │                      └── Proxy /ws/*  ──► [ wattson_backend :8000 (WebSocket) ]
        │                                                 │              │
        │                                       SQLAlchemy ORM      Paho MQTT
        │                                                 ▼              ▼
        │                                [ wattson_db :5432 ]    [ wattson_mqtt :1883 ]
        │                                 (PostgreSQL 16)          (Mosquitto 2.0)
        │                                 (Host :5475)             (Host :1896 / WS :9003)
        │                                                                ▲
        └──── TCP :1896 (MQTT) ──────────────────────────────────────────┘
                                                                  ESP32 Controllers
```

---

## 2. Service & Non-Generic Naming Matrix

| Service & Container Name | Image / Build | Internal Port | Host Port (`.env`) | Non-Root / Hardening | Volume |
| :--- | :--- | :---: | :---: | :--- | :--- |
| **`wattson_db`** | `postgres:16-alpine` | `5432` | `DB_PORT` (`5475`) | Healthcheck `pg_isready`, `TZ` + `PGTZ` MYT | `wattson_pgdata` |
| **`wattson_mqtt`** | `eclipse-mosquitto:2.0` | `1883`, `9001` | `MQTT_PORT` (`1896`), `MQTT_WS_PORT` (`9003`) | Read-only config mount (`:ro`), MYT timezone | `./mosquitto/config/mosquitto.conf:ro` |
| **`wattson_backend`** | `./backend` (`python:3.11-slim`) | `8000` | `APP_PORT` (`8870`) | Dedicated non-root `USER appuser`, auto `alembic upgrade head` | — |
| **`wattson_frontend`** | `./frontend` (`nginx:alpine`) | `80` | `FRONTEND_PORT` (`8871`) | Clean SPA/PWA MIME headers, `sw.js` `no-cache` | — |

---

## 3. Production Standards Enforced in `docker-compose.yml`

1. **Zero Generic Naming:** Every service, container, and named volume uses the `wattson_` prefix (`wattson_db`, `wattson_mqtt`, `wattson_backend`, `wattson_frontend`, `wattson_pgdata`) so internal DNS resolution never collides on `pwn20wnd-network`.
2. **Malaysia Timezone Synchronization (`Asia/Kuala_Lumpur` / GMT+8):**
   * `TZ=Asia/Kuala_Lumpur` configured across all 4 containers.
   * `PGTZ=Asia/Kuala_Lumpur` set on `wattson_db`.
   * Backend uses `ZoneInfo("Asia/Kuala_Lumpur")` for OTP expiry, audit logs, 30-day usage aggregation, and automated schedules.
3. **Bounded Docker Log Rotation:** Every service caps JSON logs at `10m` per file with `max-file: "3"` (`30 MB` max per container) to prevent unbounded disk growth.
4. **Automated Database Migrations:** `wattson_backend` runs `alembic upgrade head` automatically before starting Uvicorn (`0001_initial_schema` → `0002_admin_room_lock_audit` → `0003_schedules` → `0004_shared_device_members`).

---

## 4. Environment Variable Reference (`.env`)

| Variable | Example / Default | Purpose |
| :--- | :--- | :--- |
| `APP_ENV` | `production` | Runtime environment flag |
| `TZ` | `Asia/Kuala_Lumpur` | System timezone (MYT GMT+8) |
| `FRONTEND_PORT` / `APP_PORT` | `8871` / `8870` | Host bindings for Nginx frontend & FastAPI backend |
| `DB_PORT` | `5475` | Host binding for PostgreSQL 16 |
| `MQTT_PORT` / `MQTT_WS_PORT` | `1896` / `9003` | Host bindings for Mosquitto TCP & WebSocket listeners |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `wattson_user` / *(secret)* / `wattson_db` | PostgreSQL credentials |
| `DATABASE_URL` | `postgresql://...@wattson_db:5432/wattson_db` | SQLAlchemy connection string using `wattson_db` service hostname |
| `SECRET_KEY` | *(64-char hex)* | HS256 JWT signing secret |
| `COOKIE_SECURE` | `true` (HTTPS) / `false` (HTTP dev) | Sets `Secure` attribute on `HttpOnly` session cookie |
| `ALLOWED_ORIGINS` | `https://wattson.example.com` | Comma-separated CORS & CSRF allowed origins |
| `SUPER_ADMIN_EMAIL` | `admin@example.com` | Protected primary administrator email |
| `RESEND_API_KEY` / `RESEND_FROM_EMAIL` | `re_...` / `WattsOn <wattson@mail.example.com>` | Resend API credentials for OTP & recovery emails |
| `MQTT_BROKER_HOST` / `MQTT_BROKER_PORT` | `wattson_mqtt` / `1883` | Internal Docker MQTT connection target |
| `MQTT_TOPIC_PREFIX` | `wattson` | Base MQTT topic namespace |

---

## 5. Useful Operational Commands

```bash
# Check free host ports before deployment
ss -tulpn

# Rebuild only backend & frontend after code updates (zero database downtime)
docker compose up -d --build wattson_backend wattson_frontend

# Inspect live logs for all containers
docker compose logs -f --tail=100

# Verify Alembic migration head
docker exec wattson_backend alembic current
```
