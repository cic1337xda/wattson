# 📡 Spesifikasi Protokol MQTT & Mesin Keadaan Perisian Tegar

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](MQTT_SPECIFICATION.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](MQTT_SPECIFICATION_MY.md)**

---

## 1. Parameter Sambungan Broker & Identiti

| Parameter | Nilai / Format | Nota |
| :--- | :--- | :--- |
| **Protokol** | MQTT v3.1.1 atas TCP | Dikonfigurasi melalui portal *captive* `WiFiManager` & disimpan dalam NVS |
| **ID Klien** | `wattson-<MAC_TANPA_TITIK_BERTINDIH>` | Contoh: `wattson-AABBCCDDEEFF` (unik bagi setiap unit) |
| **Awalan Topik** | `wattson` | Boleh dikonfigurasi melalui `MQTT_TOPIC_PREFIX` |
| **Keep-Alive** | `5 saat` | Membolehkan pengesanan *offline* LWT yang pantas oleh broker |
| **Tamat Masa Soket** | `5 saat` | Mengelakkan sistem tergantung semasa sambungan semula |
| **Penimbal Paket** | `1024 bait` | Memuatkan keseluruhan JSON telemetri 6-saluran |

---

## 2. Seni Bina Topik

Setiap pengawal ESP32 membina topik terasing menggunakan alamat MAC Wi-Fi huruf besar (`AA:BB:CC:DD:EE:FF`):

| Arah | Corak Topik | QoS | Retain | Tujuan |
| :--- | :--- | :-: | :-: | :--- |
| **ESP32 → Pelayan** | `wattson/{MAC}/telemetry` | `0` | `false` | Bacaan langsung berkala setiap 1.5s & sejurus selepas suis ditekan |
| **Pelayan → ESP32** | `wattson/{MAC}/cmd` | `1` | `false` | Arahan pensuisan geganti (satu saluran atau semua saluran) |
| **ESP32 → Pelayan (LWT)** | `wattson/{MAC}/status` | `1` | `true` | Status kehadiran *Birth* (`online`) dan *Last Will* (`offline`) |

---

## 3. Skema Muatan JSON

### A. Penerbitan Telemetri (`wattson/{MAC}/telemetry`)
Dihantar setiap `1500 ms` dan secara serta-merta (`forcePublishNow = true`) apabila keadaan geganti berubah:
```json
{
  "voltage": 237.5,
  "loads": [
    { "id": 0, "relay": 0, "current": 0.000, "power": 0.0 },
    { "id": 1, "relay": 1, "current": 0.300, "power": 71.3 },
    { "id": 2, "relay": 0, "current": 0.000, "power": 0.0 },
    { "id": 3, "relay": 0, "current": 0.000, "power": 0.0 },
    { "id": 4, "relay": 1, "current": 0.092, "power": 21.8 },
    { "id": 5, "relay": 1, "current": 0.091, "power": 21.6 }
  ]
}
```

### B. Arahan Suis Saluran Tunggal (`wattson/{MAC}/cmd`)
```json
{
  "cmd": "set",
  "ch": 1,
  "state": 1
}
```
* `ch`: Integer `0..5` (`0=R1-Socket1`, `1=R1-Socket2`, `2=R2-Socket1`, `3=R2-Socket2`, `4=R1-Lamp`, `5=R2-Lamp`)
* `state`: `1` (HIDUP / ON) atau `0` (MATI / OFF)

### C. Arahan Induk Semua Saluran (`wattson/{MAC}/cmd`)
```json
{
  "cmd": "all",
  "state": 0
}
```
* Digunakan oleh Suis Induk papan pemuka dan Pemotongan Automatik Perlindungan Beban Lampau (*Overload Guard*).

### D. Kehadiran & *Last Will* (`wattson/{MAC}/status`)
* Semasa bersambung ke MQTT: ESP32 menghantar `"online"` (`retain=true`).
* Semasa bekalan elektrik terputus atau Wi-Fi hilang: Broker Mosquitto secara automatik menghantar `"offline"` (`retain=true`) selepas tamat tempoh `5 s` *keep-alive*. Bahagian belakang pelayan turut menjalankan *watchdog* ketat `10 s`.

---

## 4. Seni Bina Gelung Tidak Menyekat (`millis()`)

Perisian tegar mengelakkan fungsi `delay()` panjang supaya arahan suis dilaksanakan dalam **< 80 ms**:

1. **`checkBootButtonReset()`**: Memeriksa butang `GPIO 0` (`BOOT`) menggunakan `millis()`; menekan selama 5 saat memadam tetapan Wi-Fi dan membuka semula portal `WattsOn-Setup`.
2. **`handleSerialCommands()`**: Membaca arahan diagnostik USB Serial (`STATUS`, `MAC`, `ON 1`, `OFF ALL`, `RESETWIFI`).
3. **`ensureMqttConnected()`**: Cuba sambung semula secara tidak menyekat setiap 4 saat jika sambungan broker terputus.
4. **`mqttClient.loop()`**: Dijalankan pada setiap kitaran gelung utama **dan** di antara setiap tetingkap pensampelan ADC `60 ms` supaya tindak balas geganti kekal pantas walaupun sedang mengukur gelombang AC 50 Hz.
5. **Langkau Saluran Mati**: Saluran yang gegantinya dalam keadaan `OFF` melangkau bacaan ADC dan terus melapor `0.000 A` / `0.0 VA`.
