# 🛡️ Security Architecture, IoT Watchdog & Energy Engine

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](SECURITY_AND_ARCHITECTURE.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](SECURITY_AND_ARCHITECTURE_MY.md)**

---

## 1. Defense-in-Depth Application Security

| Control | Implementation Details |
| :--- | :--- |
| **XSS-Safe Session Storage** | JWT tokens are stored strictly in `HttpOnly`, `SameSite=Lax` (and `Secure` over HTTPS) cookies (`wattson_session`) — never in `localStorage` or `sessionStorage`. |
| **Password Policy & Hashing** | Server-side complexity validation (8+ chars, uppercase, lowercase, digit, special character) before **Bcrypt** hashing. |
| **Email 2FA / OTP** | Cryptographic 6-digit OTP via Resend for account activation and password recovery; **10-minute expiry**, **max 5 failed attempts**, single-use invalidation. |
| **Brute-Force & Rate Limiting** | Per-IP `SlowAPI` rate limits on `/register`, `/login`, `/verify-otp`, `/resend-otp`, `/forgot-password`, and `/reset-password` **plus** a **15-minute account lockout** after 5 consecutive failed logins. |
| **CSRF Protection** | `SecurityAndTraceMiddleware` inspects `Origin` and `Referer` headers on all state-changing `/api/*` requests (`POST`, `PUT`, `PATCH`, `DELETE`) against `ALLOWED_ORIGINS`. |
| **HTTP Security Headers & Tracing** | Every response injects `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and a unique UUID `X-Request-ID`. |
| **SQL Injection Prevention** | 100% parameterized queries via SQLAlchemy 2 ORM (zero raw string concatenation). |
| **Server-Side RBAC & BOLA/IDOR Defense** | Admin actions enforce FastAPI `require_admin` dependency server-side (never trusting UI flags). All device/telemetry/schedule endpoints validate `get_owned_device` membership before returning or mutating records. |
| **Non-Root Container Hardening** | Backend image runs as dedicated `USER appuser` with no root privileges inside the container. |

---

## 2. Shared Multi-Account ESP32 Access Model

Multiple users (such as roommates or colleagues sharing a two-room office) can link the same ESP32 MAC address via the **`device_members`** join table while remaining completely isolated from unrelated controllers:

1. **Linking:** Entering a registered MAC in **Settings** adds a `DeviceMember` record rather than conflicting.
2. **Real-Time Multi-User Sync:** `ws_manager.broadcast_to_users(get_device_member_ids(device), ...)` fans out live MQTT telemetry, LWT status changes, Admin Room Locks, scheduled triggers, and teammate switch actions simultaneously to every linked user.
3. **Safe Unlinking:** Unpairing removes only the requesting user's membership. Ownership automatically transfers to the earliest remaining member; the hardware record is deleted only when zero members remain.
4. **Full Accountability:** Every switch, lock, and schedule action records the exact acting user's email, timestamp (MYT), and IP address in the **Admin Audit Log**.

---

## 3. Strict ESP32 Presence Watchdog & Hardware Safety

1. **Two-Tier Online/Offline Verification:**
   * **Layer 1 (MQTT LWT):** ESP32 connects with `5 s` keep-alive and a retained Last Will (`offline`) on `wattson/{MAC}/status`.
   * **Layer 2 (10-Second Server + Client Watchdog):** `MqttBridgeService` sweeps every `3 s` and marks any ESP32 offline (zeroing live voltage/current/power and broadcasting `device_status`) if no telemetry packet arrives within `10 s`.
2. **Admin Penalty Room Power-Off Lock:**
   * Admins can power off and lock **Room 1** or **Room 2** with a penalty reason.
   * Enforcement happens at **3 layers**: REST API (`HTTP 423 Locked`), Automated MYT Scheduler (skips locked rooms on `ON`), and MQTT telemetry ingress (if hardware ever reports a locked channel ON, the server immediately sends `{"cmd":"set","ch":idx,"state":0}`).
3. **Server & Client Overload Auto-Cutoff:**
   * When total apparent power exceeds the configured `overload_limit_va` threshold, the backend immediately publishes `{"cmd":"all","state":0}` and logs an `OVERLOAD TRIP` event.

---

## 4. Automated MYT Scheduler & Energy Calculation

* **Malaysia Time Scheduler (`scheduler_service.py`):** Background daemon polls active schedules every `15 s` using `ZoneInfo("Asia/Kuala_Lumpur")`, matches `HH:MM` and weekday (`0=Mon..6=Sun`), prevents duplicate firing via `last_triggered_date`, dispatches MQTT commands, logs `SwitchEvent` + `AuditLog`, and broadcasts `schedule_fired`.
* **Live Energy Integration & TNB Domestic Tariff:**
  * Apparent power is computed as $S\ (\text{VA}) = V_{\text{RMS}} \times I_{\text{RMS}}$ and displayed in both **`kW`** ($S / 1000$) and **`VA`**.
  * Energy is integrated over elapsed telemetry intervals: $\Delta E\ (\text{kWh}) = \frac{S}{1000} \times \Delta t_{\text{hours}}$.
  * Monthly bill estimation follows the **Malaysia TNB Domestic Tiered Tariff**:
    * Tier 1 (`1–200 kWh`): `RM 0.218 / kWh`
    * Tier 2 (`201–300 kWh`): `RM 0.334 / kWh`
    * Tier 3 (`301–600 kWh`): `RM 0.516 / kWh`
    * Tier 4 (`> 600 kWh`): `RM 0.546 / kWh`

---

## 5. Interactive 3D Digital Twin & Installable PWA

* **Three.js Cutaway Skyscraper (`office-3d.js`):** Real-time day/night sky dome, sun/moon/stars, drifting clouds, surrounding city skyline, swappable 3D socket appliances, and clickable room floors/desks that highlight the active room and switch the Right HUD Inspector into Room Usage Breakdown mode.
* **Android & iOS PWA (`manifest.webmanifest` + `sw.js`):** Installable directly via Chrome's native `beforeinstallprompt` on Android/Desktop and Safari's *Add to Home Screen* on iOS, using a network-first service worker that never caches authenticated `/api/` or `/ws/` traffic.
