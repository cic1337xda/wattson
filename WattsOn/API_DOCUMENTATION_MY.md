# 📘 Dokumentasi REST & WebSocket API

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](API_DOCUMENTATION.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](API_DOCUMENTATION_MY.md)**

---

## 1. Sampul Respons JSON Piawai

Semua titik akhir REST di bawah `/api/v1` memulangkan format JSON yang seragam serta menyertakan pengepala pengesanan `X-Request-ID`:

```json
{
  "success": true,
  "message": "Operasi berjaya diselesaikan",
  "data": {},
  "error": null
}
```

Pengesahan sesi menggunakan kuki JWT `HttpOnly`, `SameSite=Lax` (`wattson_session`). Semua permintaan pengubahsuaian (`POST`, `PUT`, `PATCH`, `DELETE`) mengesahkan pengepala `Origin` / `Referer` terhadap `ALLOWED_ORIGINS`.

---

## 2. Pemeriksaan Kesihatan (*Healthcheck*)

| Kaedah | Titik Akhir | Akses | Penerangan |
| :---: | :--- | :---: | :--- |
| `GET` | `/api/v1/health` | Awam | Menguji PostgreSQL (`SELECT 1`), melapor status sambungan MQTT dan cap waktu MYT |

---

## 3. Pengesahan & Pemulihan Akaun (`/api/v1/auth`)

| Kaedah | Titik Akhir | Had Kadar | Penerangan |
| :---: | :--- | :---: | :--- |
| `POST` | `/api/v1/auth/register` | `10/min` | Mencipta akaun belum disahkan, menyemak kekuatan kata laluan, menghantar OTP 6-digit melalui Resend |
| `POST` | `/api/v1/auth/verify-otp` | `12/min` | Mengesahkan OTP 6-digit (tamat tempoh 10m, maks 5 cubaan), mengaktifkan akaun & menetapkan kuki `HttpOnly` |
| `POST` | `/api/v1/auth/resend-otp` | `5/min` | Menghantar kod OTP pengesahan baharu |
| `POST` | `/api/v1/auth/login` | `15/min` | Mengesahkan log masuk (kunci akaun 15 minit selepas 5 cubaan gagal), menetapkan kuki `HttpOnly` |
| `POST` | `/api/v1/auth/logout` | — | Memadam kuki sesi dan merekod log audit `LOGOUT` |
| `GET` | `/api/v1/auth/me` | Kuki | Memulangkan profil pengguna aktif (`id`, `full_name`, `email`, `is_admin`, `is_super_admin`) |
| `POST` | `/api/v1/auth/forgot-password` | `5/min` | Menghantar kod OTP tetapan semula kata laluan 6-digit melalui Resend |
| `POST` | `/api/v1/auth/reset-password` | `8/min` | Mengesahkan OTP pemulihan, menyemak kekuatan kata laluan baharu, dan mengemas kini cincangan Bcrypt |

---

## 4. Peranti ESP32, Akses Berkongsi & Kawalan Geganti (`/api/v1/devices`)

| Kaedah | Titik Akhir | Akses | Penerangan |
| :---: | :--- | :---: | :--- |
| `GET` | `/api/v1/devices` | Kuki | Menyenaraikan semua ESP32 milik sendiri atau dikongsi bersama pengguna |
| `POST` | `/api/v1/devices` | Kuki | Memadankan ESP32 baharu mengikut alamat MAC atau menyertai ESP32 berkongsi sedia ada |
| `DELETE` | `/api/v1/devices/{device_id}` | Ahli | Memutuskan pautan akaun semasa sahaja (peranti kekal aktif bagi ahli lain; hanya dipadam apabila tiada ahli berbaki) |
| `POST` | `/api/v1/devices/{device_id}/loads/{channel_index}/switch` | Ahli | Menghidup/matikan satu litar (`0..5`) melalui MQTT; menguatkuasakan Kunci Bilik Admin (`HTTP 423 Locked`) |
| `POST` | `/api/v1/devices/{device_id}/rooms/{room_number}/switch` | Ahli | Menghidup/matikan kesemua 3 litar dalam Bilik `1` atau `2` melalui MQTT |
| `POST` | `/api/v1/devices/{device_id}/switch-all` | Ahli | Suis induk ON/OFF bagi semua litar yang tidak dikunci |
| `PATCH` | `/api/v1/devices/{device_id}/overload` | Ahli | Mengemas kini `overload_enabled` dan had keselamatan `overload_limit_va` |
| `POST` | `/api/v1/devices/{device_id}/rooms/{room_number}/lock` | **Admin** | Mematikan kuasa & mengunci/membuka kunci Bilik 1 atau 2 beserta sebab penalti |

---

## 5. Telemetri, Log Suis & Penggunaan 30 Hari (`/api/v1/devices/{device_id}`)

| Kaedah | Titik Akhir | Parameter | Penerangan |
| :---: | :--- | :--- | :--- |
| `GET` | `/api/v1/devices/{device_id}/telemetry` | `limit` (1–500) | Sejarah sampel langsung voltan, arus, dan kuasa |
| `GET` | `/api/v1/devices/{device_id}/events` | `limit` (1–2000) | Sejarah peristiwa suis & keselamatan dalam waktu MYT (menyokong penomboran halaman & eksport CSV) |
| `GET` | `/api/v1/devices/{device_id}/usage/monthly` | `days` (7–90, lalai 30) | Pecahan `kWh` 30 hari mengikut bilik & soket, peratusan bahagian, puncak `VA`, data harian, serta bil bertingkat TNB Malaysia (`RM`) |

---

## 6. Jadual Automatik MYT (`/api/v1/devices/{device_id}/schedules`)

| Kaedah | Titik Akhir | Akses | Penerangan |
| :---: | :--- | :---: | :--- |
| `GET` | `/api/v1/devices/{device_id}/schedules` | Ahli | Menyenaraikan semua jadual ON/OFF automatik mengikut susunan `time_myt` |
| `POST` | `/api/v1/devices/{device_id}/schedules` | Ahli | Mencipta jadual berulang MYT (`target_type`: `all` \| `room` \| `channel`) |
| `PATCH` | `/api/v1/devices/{device_id}/schedules/{schedule_id}/toggle` | Ahli | Mengaktifkan atau menjeda jadual (`{"enabled": true}`) |
| `DELETE` | `/api/v1/devices/{device_id}/schedules/{schedule_id}` | Ahli | Memadam jadual secara kekal |

---

## 7. Panel Kawalan Admin (`/api/v1/admin` — Khusus Pentadbir Pelayan)

| Kaedah | Titik Akhir | Penerangan |
| :---: | :--- | :--- |
| `GET` | `/api/v1/admin/overview` | Statistik KPI sistem (`total_users`, `total_admins`, `total_devices`, `locked_rooms`, `total_audit_logs`) |
| `GET` | `/api/v1/admin/users` | Senarai semua pengguna, lencana pentadbir, waktu log masuk terakhir MYT & peranti terpaut |
| `POST` | `/api/v1/admin/users/add-admin` | Menaik taraf e-mel sedia ada menjadi Admin atau mencipta akaun Admin baharu terus |
| `POST` | `/api/v1/admin/users/{user_id}/role` | Memberi atau menarik balik peranan Admin (melindungi `SUPER_ADMIN_EMAIL`) |
| `GET` | `/api/v1/admin/devices` | Senarai semua ESP32 merentas sistem termasuk `shared_users_count` & status kunci bilik |
| `POST` | `/api/v1/admin/devices/{device_id}/rooms/{room_number}/lock` | Kawalan penalti tutup kuasa & kunci/buka Bilik 1 atau Bilik 2 |
| `POST` | `/api/v1/admin/devices/{device_id}/seed-30days` | Menjana semula data sejarah tenaga 30 hari & log suis |
| `GET` | `/api/v1/admin/audit-logs` | Log audit penuh (`action`, `limit`) bagi setiap log masuk, pensuisan, kunci bilik & perubahan peranan |

---

## 8. Strim WebSocket Masa Nyata (`/ws/telemetry`)

Disahkan melalui kuki `HttpOnly` `wattson_session` dan menyiarkan acara JSON secara langsung kepada **semua akaun yang dipautkan ke ESP32 yang sama**:

| Jenis Acara (`type`) | Pencetus |
| :--- | :--- |
| `telemetry` | Bacaan MQTT ESP32 setiap 1.5s atau penyegerakan suis segera daripada mana-mana akaun berkongsi |
| `device_status` | MQTT LWT (`online`/`offline`) atau tamat masa *watchdog* denyut 10 saat |
| `room_lock` | Pentadbir mengunci atau membuka kunci Bilik 1 / Bilik 2 |
| `schedule_fired` | Penjadual latar belakang MYT melaksanakan peraturan automatik ON/OFF |
