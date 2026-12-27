# 📘 REST & WebSocket API Documentation

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](API_DOCUMENTATION.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](API_DOCUMENTATION_MY.md)**

---

## 1. Standard JSON Response Envelope

All REST endpoints under `/api/v1` return a consistent response schema and attach an `X-Request-ID` tracing header:

```json
{
  "success": true,
  "message": "Operation completed successfully",
  "data": {},
  "error": null
}
```

Authentication uses an `HttpOnly`, `SameSite=Lax` JWT session cookie (`wattson_session`). All state-changing methods (`POST`, `PUT`, `PATCH`, `DELETE`) verify `Origin` / `Referer` headers against `ALLOWED_ORIGINS`.

---

## 2. Healthcheck

| Method | Endpoint | Auth | Description |
| :---: | :--- | :---: | :--- |
| `GET` | `/api/v1/health` | Public | Pings PostgreSQL (`SELECT 1`), reports MQTT bridge status and MYT timestamp |

```json
{
  "success": true,
  "message": "WattsOn backend healthy",
  "data": {
    "database": "connected",
    "mqtt": "connected",
    "timezone": "Asia/Kuala_Lumpur",
    "timestamp": "2026-12-27T13:30:00+08:00"
  },
  "error": null
}
```

---

## 3. Authentication & Account Recovery (`/api/v1/auth`)

| Method | Endpoint | Rate Limit | Description |
| :---: | :--- | :---: | :--- |
| `POST` | `/api/v1/auth/register` | `10/min` | Creates unverified account, validates password strength, sends 6-digit OTP via Resend |
| `POST` | `/api/v1/auth/verify-otp` | `12/min` | Confirms 6-digit OTP (10m expiry, max 5 tries), activates account, sets `HttpOnly` cookie |
| `POST` | `/api/v1/auth/resend-otp` | `5/min` | Dispatches a fresh 6-digit verification OTP |
| `POST` | `/api/v1/auth/login` | `15/min` | Authenticates user (locks 15 min after 5 failed attempts), sets `HttpOnly` cookie |
| `POST` | `/api/v1/auth/logout` | — | Clears session cookie and logs `LOGOUT` audit event |
| `GET` | `/api/v1/auth/me` | Cookie | Returns authenticated user profile (`id`, `full_name`, `email`, `is_admin`, `is_super_admin`) |
| `POST` | `/api/v1/auth/forgot-password` | `5/min` | Sends 6-digit password reset OTP via Resend |
| `POST` | `/api/v1/auth/reset-password` | `8/min` | Verifies reset OTP, validates new password strength, updates Bcrypt hash |

---

## 4. ESP32 Devices, Shared Access & Relay Control (`/api/v1/devices`)

| Method | Endpoint | Auth | Description |
| :---: | :--- | :---: | :--- |
| `GET` | `/api/v1/devices` | Cookie | Lists all ESP32 controllers owned by or shared with the authenticated user |
| `POST` | `/api/v1/devices` | Cookie | Pairs a new ESP32 by MAC or links the user as a shared member if the MAC already exists |
| `DELETE` | `/api/v1/devices/{device_id}` | Member | Unlinks the current user from the ESP32 (preserves device for remaining shared members; deletes only when last member unlinks) |
| `POST` | `/api/v1/devices/{device_id}/loads/{channel_index}/switch` | Member | Switches a single circuit (`0..5`) ON/OFF via MQTT; enforces Admin Room Lock (`HTTP 423 Locked`) |
| `POST` | `/api/v1/devices/{device_id}/rooms/{room_number}/switch` | Member | Switches all 3 circuits in Room `1` or `2` ON/OFF via MQTT; respects Admin Room Lock |
| `POST` | `/api/v1/devices/{device_id}/switch-all` | Member | Master ON/OFF for all unlocked circuits |
| `PATCH` | `/api/v1/devices/{device_id}/overload` | Member | Updates `overload_enabled` and `overload_limit_va` safety threshold |
| `POST` | `/api/v1/devices/{device_id}/rooms/{room_number}/lock` | **Admin** | Powers off & locks/unlocks Room 1 or 2 with penalty reason |

### Example: Switch Single Load Request
```json
{ "state": true }
```

### Example: Pair / Join Shared Controller Request
```json
{
  "name": "WattsOn Office DB",
  "mac_address": "AA:BB:CC:DD:EE:FF"
}
```

---

## 5. Telemetry, Switch Logs & 30-Day Room Usage (`/api/v1/devices/{device_id}`)

| Method | Endpoint | Query Params | Description |
| :---: | :--- | :--- | :--- |
| `GET` | `/api/v1/devices/{device_id}/telemetry` | `limit` (1–500) | Recent live voltage, current, and power telemetry samples |
| `GET` | `/api/v1/devices/{device_id}/events` | `limit` (1–2000) | Timestamped MYT switch & safety trip history (paginated & CSV-exportable in UI) |
| `GET` | `/api/v1/devices/{device_id}/usage/monthly` | `days` (7–90, default 30) | Per-room & per-socket 30-day `kWh` totals, share percentages, peak `VA`, daily breakdown, and Malaysia tiered TNB bill (`RM`) |

---

## 6. Automated MYT Schedules (`/api/v1/devices/{device_id}/schedules`)

| Method | Endpoint | Auth | Description |
| :---: | :--- | :---: | :--- |
| `GET` | `/api/v1/devices/{device_id}/schedules` | Member | Lists all automated ON/OFF schedules ordered by `time_myt` |
| `POST` | `/api/v1/devices/{device_id}/schedules` | Member | Creates a recurring MYT schedule (`target_type`: `all` \| `room` \| `channel`) |
| `PATCH` | `/api/v1/devices/{device_id}/schedules/{schedule_id}/toggle` | Member | Enables or pauses a schedule (`{"enabled": true}`) |
| `DELETE` | `/api/v1/devices/{device_id}/schedules/{schedule_id}` | Member | Permanently deletes a schedule |

### Example: Create Schedule Request
```json
{
  "name": "Morning Office Startup",
  "target_type": "room",
  "target_index": 1,
  "action": "ON",
  "time_myt": "08:30",
  "days_of_week": [0, 1, 2, 3, 4]
}
```

---

## 7. Admin Control Panel (`/api/v1/admin` — Server-Side Admin Only)

| Method | Endpoint | Description |
| :---: | :--- | :--- |
| `GET` | `/api/v1/admin/overview` | System KPIs (`total_users`, `total_admins`, `total_devices`, `locked_rooms`, `total_audit_logs`) |
| `GET` | `/api/v1/admin/users` | Lists all accounts, admin badges, last login MYT timestamps, and linked controllers |
| `POST` | `/api/v1/admin/users/add-admin` | Promotes an existing email to Admin or creates a new verified Admin account directly |
| `POST` | `/api/v1/admin/users/{user_id}/role` | Grants or revokes Admin privileges (protects `SUPER_ADMIN_EMAIL` from demotion) |
| `GET` | `/api/v1/admin/devices` | Lists all paired ESP32 devices across the platform with `shared_users_count` & lock states |
| `POST` | `/api/v1/admin/devices/{device_id}/rooms/{room_number}/lock` | Admin penalty cutoff & lock/unlock for Room 1 or Room 2 |
| `POST` | `/api/v1/admin/devices/{device_id}/seed-30days` | Regenerates realistic 30-day room/socket energy history & switch events |
| `GET` | `/api/v1/admin/audit-logs` | Filterable (`action`, `limit`) chronological audit log of all logins, switches, locks & role changes |

---

## 8. Real-Time WebSocket Stream (`/ws/telemetry`)

Authenticates via the `wattson_session` `HttpOnly` cookie and pushes live JSON events to **all user accounts linked to the active ESP32**:

| Event `type` | Trigger |
| :--- | :--- |
| `telemetry` | Live 1.5s ESP32 MQTT reading or instant relay switch sync from any shared account |
| `device_status` | MQTT LWT (`online`/`offline`) or 10-second heartbeat watchdog timeout |
| `room_lock` | Administrator locked or unlocked Room 1 / Room 2 |
| `schedule_fired` | Background MYT scheduler executed an automated ON/OFF rule |
