# 🛡️ Seni Bina Keselamatan, *Watchdog* IoT & Enjin Tenaga

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](SECURITY_AND_ARCHITECTURE.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](SECURITY_AND_ARCHITECTURE_MY.md)**

---

## 1. Keselamatan Aplikasi Berlapis (*Defense-in-Depth*)

| Kawalan | Butiran Pelaksanaan |
| :--- | :--- |
| **Storan Sesi Selamat XSS** | Token JWT disimpan secara eksklusif dalam kuki `HttpOnly`, `SameSite=Lax` (dan `Secure` pada HTTPS) bernama `wattson_session` — tidak pernah disimpan dalam `localStorage` atau `sessionStorage`. |
| **Polisi Kata Laluan & Cincangan** | Pengesahan kerumitan di pelayan (8+ aksara, huruf besar, huruf kecil, nombor, simbol khas) sebelum cincangan **Bcrypt**. |
| **2FA / OTP E-mel** | Kod OTP 6-digit kriptografi melalui Resend untuk pengaktifan akaun dan tetapan semula kata laluan; **tamat tempoh 10 minit**, **maksimum 5 cubaan gagal**, guna sekali sahaja. |
| **Had Kadar & Kunci Akaun** | Had kadar `SlowAPI` mengikut IP pada `/register`, `/login`, `/verify-otp`, `/resend-otp`, `/forgot-password`, dan `/reset-password` **serta** **kunci akaun 15 minit** selepas 5 log masuk gagal berturut-turut. |
| **Perlindungan CSRF** | `SecurityAndTraceMiddleware` menyemak pengepala `Origin` dan `Referer` bagi semua permintaan pengubahsuaian `/api/*` (`POST`, `PUT`, `PATCH`, `DELETE`) terhadap `ALLOWED_ORIGINS`. |
| **Pengepala Keselamatan HTTP & Pengesanan** | Setiap respons menyuntik `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, serta UUID unik `X-Request-ID`. |
| **Pencegahan Suntikan SQL** | 100% pertanyaan berparameter melalui SQLAlchemy 2 ORM. |
| **Kawalan Akses RBAC & BOLA/IDOR** | Semua tindakan pentadbir disahkan sepenuhnya di sisi pelayan melalui `require_admin`. Semua titik akhir peranti, telemetri, dan jadual menyemak keahlian melalui `get_owned_device`. |
| **Pengerasan Kontena Bukan-Root** | Imej bahagian belakang dijalankan sebagai `USER appuser` tanpa keistimewaan root. |

---

## 2. Model Perkongsian ESP32 Berbilang Akaun

Beberapa pengguna (contohnya rakan sebilik atau staf dalam pejabat dua bilik yang sama) boleh memautkan alamat MAC ESP32 yang sama melalui jadual **`device_members`** sambil kekal terasing daripada pengawal lain:

1. **Pemautan:** Memasukkan MAC sedia ada dalam **Settings** akan menambah rekod `DeviceMember` secara automatik tanpa ralat konflik.
2. **Penyegerakan Masa Nyata:** `ws_manager.broadcast_to_users(get_device_member_ids(device), ...)` menyiarkan telemetri MQTT, status LWT, Kunci Bilik Admin, pelaksanaan jadual, dan tindakan suis rakan sebilik secara serentak kepada semua pengguna terpaut.
3. **Pemutusan Pautan Selamat:** Menekan *Unpair* hanya membuang keahlian pengguna tersebut. Hak milik dipindahkan secara automatik kepada ahli terawal yang tinggal; peranti hanya dipadam apabila tiada lagi ahli terpaut.
4. **Akauntabiliti Penuh:** Setiap tindakan suis, kunci bilik, dan jadual merekod e-mel pelaku, masa MYT, dan alamat IP dalam **Log Audit Admin**.

---

## 3. *Watchdog* Kehadiran ESP32 & Keselamatan Perkakasan

1. **Pengesahan *Online/Offline* Dwi-Lapisan:**
   * **Lapisan 1 (MQTT LWT):** ESP32 bersambung dengan *keep-alive* `5 s` serta *Last Will* (`offline`, *retained*) pada `wattson/{MAC}/status`.
   * **Lapisan 2 (*Watchdog* 10 Saat Pelayan & Klien):** `MqttBridgeService` memeriksa setiap `3 s` dan menandakan ESP32 sebagai *Offline* (mensifarkan voltan/arus/kuasa dan menyiarkan `device_status`) jika tiada paket telemetri tiba dalam tempoh `10 s`.
2. **Kunci Penalti Tutup Kuasa Bilik (Khusus Admin):**
   * Pentadbir boleh mematikan kuasa serta mengunci **Bilik 1** atau **Bilik 2** beserta sebab penalti.
   * Dikuatkuasakan pada **3 lapisan**: REST API (`HTTP 423 Locked`), Penjadual Automatik MYT (melangkau bilik terkunci bagi arahan `ON`), dan penerima MQTT (menghantar segera arahan tutup sekiranya perkakasan melaporkan saluran terkunci hidup).
3. **Pemotongan Automatik Beban Lampau (*Overload Guard*):**
   * Apabila jumlah kuasa melebihi had `overload_limit_va`, pelayan serta-merta menghantar `{"cmd":"all","state":0}` dan merekod peristiwa `OVERLOAD TRIP`.

---

## 4. Penjadual Automatik MYT & Pengiraan Tenaga

* **Penjadual Waktu Malaysia (`scheduler_service.py`):** Perkhidmatan latar belakang menyemak jadual aktif setiap `15 s` mengikut `ZoneInfo("Asia/Kuala_Lumpur")`, memadankan `HH:MM` dan hari (`0=Isn..6=Ahd`), mengelak pencetusan berganda menerusi `last_triggered_date`, menghantar arahan MQTT, merekod `SwitchEvent` + `AuditLog`, serta menyiarkan `schedule_fired`.
* **Integrasi Tenaga & Tarif Domestik TNB:**
  * Kuasa ketara dikira sebagai $S\ (\text{VA}) = V_{\text{RMS}} \times I_{\text{RMS}}$ dan dipaparkan serentak dalam **`kW`** ($S / 1000$) dan **`VA`**.
  * Tenaga diintegrasikan mengikut selang masa telemetri: $\Delta E\ (\text{kWh}) = \frac{S}{1000} \times \Delta t_{\text{jam}}$.
  * Anggaran bil bulanan mengikut **Tarif Domestik Bertingkat TNB Malaysia**:
    * Tahap 1 (`1–200 kWh`): `RM 0.218 / kWh`
    * Tahap 2 (`201–300 kWh`): `RM 0.334 / kWh`
    * Tahap 3 (`301–600 kWh`): `RM 0.516 / kWh`
    * Tahap 4 (`> 600 kWh`): `RM 0.546 / kWh`

---

## 5. Kembar Digital 3D Interaktif & PWA Boleh Dipasang

* **Bangunan Pencakar Langit 3D Three.js (`office-3d.js`):** Langit siang/malam masa nyata, matahari/bulan/bintang, awan bergerak, latar bandar, peralatan soket 3D boleh tukar, serta lantai/meja bilik boleh diklik untuk memaparkan kad pecahan penggunaan bilik secara langsung.
* **PWA Android & iOS (`manifest.webmanifest` + `sw.js`):** Boleh dipasang terus melalui *prompt* pemasangan natif Chrome pada Android/Desktop dan *Add to Home Screen* pada Safari iOS menggunakan *service worker* berkeutamaan rangkaian (*network-first*) yang tidak menyimpan cache data `/api/` atau `/ws/`.
