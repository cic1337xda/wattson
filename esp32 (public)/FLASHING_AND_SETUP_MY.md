# 🚀 Panduan Muat Naik Perisian Tegar, Penetapan Wi-Fi & Pemadanan

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](FLASHING_AND_SETUP.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](FLASHING_AND_SETUP_MY.md)**

---

## 1. Keperluan Arduino IDE

1. Pasang **Arduino IDE 2.x** dan tambah pakej papan **ESP32** oleh *Espressif Systems* melalui **Boards Manager**.
2. Pasang **4 pustaka** berikut melalui **Sketch → Include Library → Manage Libraries**:
   * **WiFiManager** oleh *tzapu*
   * **PubSubClient** oleh *Nick O'Leary*
   * **ArduinoJson** oleh *Benoit Blanchon* (v6 atau v7)
   * **LiquidCrystal I2C** oleh *Frank de Brabander*

### Tetapan Papan Disyorkan
| Tetapan | Nilai |
| :--- | :--- |
| **Board** | `ESP32 Dev Module` |
| **Upload Speed** | `921600` (atau `115200` jika tidak stabil) |
| **Flash Frequency** | `80 MHz` |
| **Serial Monitor Baud** | `115200` (`Both NL & CR`) |

---

## 2. Memuat Naik Perisian Tegar Produksi

1. Buka fail `wattson_esp32_controller/wattson_esp32_controller.ino` dalam Arduino IDE.
2. *(Pilihan)* Kemas kini `DEFAULT_MQTT_HOST` dan `DEFAULT_MQTT_PORT` jika ingin nilai lalai siap diisi, atau biarkan untuk ditetapkan terus dari telefon melalui *Captive Portal*.
3. Sambungkan ESP32 melalui kabel USB (pastikan bekalan utama AC 230V diputuskan sebelum menyambung USB ke komputer riba demi keselamatan).
4. Tekan **Upload**.

---

## 3. Penetapan Wi-Fi & MQTT Kali Pertama (`WiFiManager`)

Tiada nama Wi-Fi (SSID) atau kata laluan dikodkan secara tetap dalam perisian tegar:

1. Hidupkan ESP32. Paparan LCD 20×4 akan memaparkan semakan inisialisasi perkakasan (`Relays 6-Ch: OK`, `Mux CD74HC: OK`, `ZMPT + ZMCT: OK`), lalu membuka *hotspot* **`WattsOn-Setup`** (memaparkan `AP: WattsOn-Setup`, `IP: 192.168.4.1`, dan **`Timeout: 30 seconds`**).
2. Sambung telefon pintar atau komputer riba ke **`WattsOn-Setup`** dalam tempoh 30 saat (jika tamat masa 30s, ESP32 akan *reboot* automatik untuk cuba Wi-Fi tersimpan semula). Portal penetapan akan terbuka secara automatik (atau layari `http://192.168.4.1`).
3. Tekan **Configure WiFi**, pilih rangkaian Wi-Fi 2.4 GHz anda, masukkan kata laluan Wi-Fi, dan isikan:
   * **MQTT Broker Host:** Alamat hos atau IP broker MQTT pelayan WattsOn anda
   * **MQTT Broker Port:** Port MQTT yang dikonfigurasi (lalai `1883` atau `1896`)
4. Tekan **Save**. ESP32 menyimpan konfigurasi MQTT ke dalam memori kekal (`Preferences` NVS) dan menyambung ke rangkaian anda.

### Menetapkan Semula Wi-Fi Pada Masa Hadapan
* **Kaedah Perkakasan:** Tekan dan tahan butang **`BOOT` (`GPIO 0`)** pada papan ESP32 selama **5 saat** — semua geganti akan dimatikan dengan selamat dan portal `WattsOn-Setup` dibuka semula.
* **Kaedah Serial USB:** Taip `RESETWIFI` dalam Serial Monitor (`115200 baud`).

---

## 4. Memautkan ESP32 ke Akaun Papan Pemuka WattsOn

1. Selepas Wi-Fi bersambung, buka Serial Monitor (`115200 baud`) atau taip `MAC`:
   ```text
   PAIR THIS MAC IN WATTSON SETTINGS -> AA:BB:CC:DD:EE:FF
   ```
2. Log masuk ke papan pemuka web WattsOn (`/login`).
3. Buka **Settings → Pair / Join ESP32 Controller**, masukkan nama pengawal serta alamat MAC tersebut, dan tekan **Link Controller to Account**.
4. **Sokongan Perkongsian Berbilang Akaun:** Beberapa penghuni atau staf dalam bilik/pejabat yang sama boleh memautkan alamat MAC ESP32 yang sama untuk berkongsi kawalan 3D, jadual automatik, dan telemetri langsung, sementara akaun lain yang tidak dipautkan kekal terasing.

---

## 5. Arahan Diagnostik USB Serial

| Arahan | Tindakan |
| :--- | :--- |
| `STATUS` atau `MAC` | Papar alamat MAC ESP32, IP, status sambungan broker MQTT & senarai topik |
| `ON <1..6>` / `OFF <1..6>` | Hidup/matikan saluran `#1..#6` secara tempatan & hantar kemas kini MQTT segera |
| `ON ALL` / `OFF ALL` | Hidupkan atau matikan semua 6 geganti |
| `RESETWIFI` | Padam maklumat Wi-Fi tersimpan dan buka semula portal `WattsOn-Setup` |
