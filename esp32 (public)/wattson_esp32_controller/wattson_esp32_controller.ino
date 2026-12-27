/*
 * ============================================================================
 *  WattsOn — Public Production ESP32 Smart Switch & 6-Channel Energy Monitor
 * ============================================================================
 *  Features:
 *    - Captive-portal Wi-Fi & MQTT setup via WiFiManager (tzapu)
 *      Setup Access Point: "WattsOn-Setup" (no hardcoded Wi-Fi credentials)
 *    - Persistent MQTT Broker Host & Port stored in ESP32 NVS (Preferences)
 *    - Unique controller identity via ESP32 Wi-Fi MAC Address (AA:BB:CC:DD:EE:FF)
 *    - Hold onboard BOOT button (GPIO 0) for 5 seconds to reset Wi-Fi & portal
 *    - Calibrated AC RMS sensing: 1x ZMPT101B Voltage Reference (GPIO 34) +
 *      6x ZMCT103C Current Sensors via CD74HC4067 16-Ch Analog Mux (GPIO 35)
 *    - Non-blocking MQTT loop with 5s keepAlive & retained LWT online/offline
 *
 *  Required Arduino IDE Libraries:
 *    1. WiFiManager by tzapu
 *    2. PubSubClient by Nick O'Leary
 *    3. ArduinoJson by Benoit Blanchon (v6 or v7)
 * ============================================================================
 */

#include <WiFi.h>
#include <WiFiManager.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <math.h>

// ===================== HARDWARE PINOUT (VERIFIED) =====================
#define BOOT_BTN_PIN      0     // Onboard ESP32 BOOT button (hold 5s -> reset Wi-Fi)

// 16-Channel Analog Multiplexer (CD74HC4067) — S3 & EN tied to GND
#define MUX_S0_PIN        16
#define MUX_S1_PIN        17
#define MUX_S2_PIN        4
#define MUX_SIG_PIN       35    // ADC1_CH7 (2x 10kOhm DC bias divider -> ~1.65V mid)

// Voltage Sensor (ZMPT101B)
#define ZMPT_PIN          34    // ADC1_CH6 (direct connection, bypasses mux)

// Relay Trigger Logic — Set module H/L jumper to H (HIGH Trigger for 3.3V logic)
#define RELAY_ON          HIGH
#define RELAY_OFF         LOW

// ===================== CONFIGURABLE MQTT DEFAULTS =====================
// Override these anytime via the WiFiManager Captive Portal ("WattsOn-Setup")
#define SETUP_AP_NAME     "WattsOn-Setup"
#define DEFAULT_MQTT_HOST "YOUR_MQTT_BROKER_HOST"
#define DEFAULT_MQTT_PORT 1883
#define MQTT_TOPIC_PREFIX "wattson"

// ===================== CALIBRATED SENSOR CONSTANTS =====================
// Baseline 50 Hz AC sampling constants (fine-tune per hardware unit if required)
#define NUM_LOADS         6
#define SAMPLE_WINDOW_MS  60UL      // 3 full 50 Hz AC cycles per channel
#define PUBLISH_INTERVAL  1500UL    // Telemetry publish cadence (ms)

const float V_CAL_FACTOR   = 1.05300f;
const float V_NOISE_FLOOR  = 3.00f; // mV RMS

struct LoadChannel {
  uint8_t     id;
  const char* code;
  uint8_t     muxCh;
  uint8_t     relayPin;
  float       iCal;
  float       iFloor_mV;
  bool        relayOn;
  float       currentA;
  float       powerVA;
};

// Channel mapping: 2 Rooms x (2 Sockets + 1 Ceiling Lamp)
LoadChannel loads[NUM_LOADS] = {
  { 0, "R1-Socket1", 0, 26, 0.00410f, 2.04f, false, 0.0f, 0.0f }, // Relay 5 (IN5)
  { 1, "R1-Socket2", 1, 25, 0.00409f, 2.51f, false, 0.0f, 0.0f }, // Relay 8 (IN8)
  { 2, "R2-Socket1", 2, 18, 0.00408f, 2.42f, false, 0.0f, 0.0f }, // Relay 3 (IN3)
  { 3, "R2-Socket2", 3, 27, 0.00411f, 2.39f, false, 0.0f, 0.0f }, // Relay 4 (IN4)
  { 4, "R1-Lamp",    4, 23, 0.00138f, 2.52f, false, 0.0f, 0.0f }, // Relay 1 (IN1)
  { 5, "R2-Lamp",    5, 19, 0.00139f, 1.90f, false, 0.0f, 0.0f }  // Relay 2 (IN2)
};

// ===================== GLOBAL NETWORK & RUNTIME STATE =====================
Preferences  prefs;
WiFiClient   wifiClient;
PubSubClient mqttClient(wifiClient);

char     mqttHost[64]  = DEFAULT_MQTT_HOST;
uint16_t mqttPort      = DEFAULT_MQTT_PORT;
bool     shouldSaveCfg = false;

String deviceMac;
String topicTelemetry;
String topicCmd;
String topicStatus;

float         lastVoltageV      = 0.0f;
unsigned long lastPublishMs     = 0;
unsigned long lastMqttRetryMs   = 0;
unsigned long bootBtnPressedMs  = 0;
bool          forcePublishNow   = false;

// ===================== RELAY & MUX HELPERS =====================
void setRelayHardware(uint8_t idx, bool stateOn) {
  if (idx >= NUM_LOADS) return;
  loads[idx].relayOn = stateOn;
  digitalWrite(loads[idx].relayPin, stateOn ? RELAY_ON : RELAY_OFF);
  if (!stateOn) {
    loads[idx].currentA = 0.0f;
    loads[idx].powerVA  = 0.0f;
  }
}

void setAllRelays(bool stateOn) {
  for (uint8_t i = 0; i < NUM_LOADS; i++) {
    setRelayHardware(i, stateOn);
  }
}

void selectMuxChannel(uint8_t ch) {
  digitalWrite(MUX_S0_PIN, (ch & 0x01) ? HIGH : LOW);
  digitalWrite(MUX_S1_PIN, (ch & 0x02) ? HIGH : LOW);
  digitalWrite(MUX_S2_PIN, (ch & 0x04) ? HIGH : LOW);
  delayMicroseconds(80);
  // Discard 2 ADC settlement reads after channel switch
  analogReadMilliVolts(MUX_SIG_PIN);
  analogReadMilliVolts(MUX_SIG_PIN);
}

// Measures AC RMS voltage (mV) over SAMPLE_WINDOW_MS with automatic DC-offset removal
float measureAcRmsMilliVolts(uint8_t pin) {
  uint32_t startMs = millis();
  double   sum     = 0.0;
  double   sumSq   = 0.0;
  uint32_t count   = 0;

  while (millis() - startMs < SAMPLE_WINDOW_MS) {
    float mv = (float)analogReadMilliVolts(pin);
    sum   += mv;
    sumSq += (double)mv * (double)mv;
    count++;
  }
  if (count < 10) return 0.0f;

  double mean     = sum / (double)count;
  double variance = (sumSq / (double)count) - (mean * mean);
  if (variance < 0.0) variance = 0.0;
  return (float)sqrt(variance);
}

void sampleAllSensors() {
  // 1. Measure Grid AC Voltage Reference (ZMPT101B)
  float vRms_mV = measureAcRmsMilliVolts(ZMPT_PIN);
  if (vRms_mV <= V_NOISE_FLOOR) {
    lastVoltageV = 0.0f;
  } else {
    lastVoltageV = vRms_mV * V_CAL_FACTOR;
  }

  // Keep MQTT responsive between ADC sampling windows
  mqttClient.loop();

  // 2. Measure 6 Current Channels via CD74HC4067 Multiplexer
  for (uint8_t i = 0; i < NUM_LOADS; i++) {
    if (!loads[i].relayOn) {
      loads[i].currentA = 0.0f;
      loads[i].powerVA  = 0.0f;
      continue;
    }

    selectMuxChannel(loads[i].muxCh);
    float iRms_mV = measureAcRmsMilliVolts(MUX_SIG_PIN);

    if (iRms_mV <= loads[i].iFloor_mV) {
      loads[i].currentA = 0.0f;
      loads[i].powerVA  = 0.0f;
    } else {
      float amps = iRms_mV * loads[i].iCal;
      loads[i].currentA = amps;
      loads[i].powerVA  = amps * lastVoltageV;
    }

    mqttClient.loop();
  }
}

// ===================== MQTT CALLBACK & PUBLISH =====================
void mqttCallback(char* topic, byte* payload, unsigned int length) {
  StaticJsonDocument<256> doc;
  DeserializationError err = deserializeJson(doc, payload, length);
  if (err) {
    Serial.printf("[MQTT] JSON parse error: %s\n", err.c_str());
    return;
  }

  const char* cmd = doc["cmd"] | "";
  if (strcmp(cmd, "set") == 0) {
    int ch    = doc["ch"] | -1;
    int state = doc["state"] | 0;
    if (ch >= 0 && ch < NUM_LOADS) {
      setRelayHardware((uint8_t)ch, state == 1);
      Serial.printf("[MQTT CMD] Channel #%d (%s) -> %s\n", ch + 1, loads[ch].code, state ? "ON" : "OFF");
      forcePublishNow = true;
    }
  } else if (strcmp(cmd, "all") == 0) {
    int state = doc["state"] | 0;
    setAllRelays(state == 1);
    Serial.printf("[MQTT CMD] ALL CHANNELS -> %s\n", state ? "ON" : "OFF");
    forcePublishNow = true;
  }
}

void publishTelemetry() {
  if (!mqttClient.connected()) return;

  StaticJsonDocument<768> doc;
  doc["voltage"] = roundf(lastVoltageV * 10.0f) / 10.0f;
  JsonArray arr = doc.createNestedArray("loads");

  for (uint8_t i = 0; i < NUM_LOADS; i++) {
    JsonObject obj = arr.createNestedObject();
    obj["id"]      = loads[i].id;
    obj["relay"]   = loads[i].relayOn ? 1 : 0;
    obj["current"] = roundf(loads[i].currentA * 1000.0f) / 1000.0f;
    obj["power"]   = roundf(loads[i].powerVA * 10.0f) / 10.0f;
  }

  char outBuf[768];
  size_t len = serializeJson(doc, outBuf, sizeof(outBuf));
  bool ok = mqttClient.publish(topicTelemetry.c_str(), (const uint8_t*)outBuf, len, false);

  if (ok) {
    Serial.printf("[TX] V=%.1fV | ", lastVoltageV);
    for (uint8_t i = 0; i < NUM_LOADS; i++) {
      Serial.printf("%s:%s(%.2fA) ", loads[i].code, loads[i].relayOn ? "ON" : "OFF", loads[i].currentA);
    }
    Serial.println();
  }
}

void ensureMqttConnected() {
  if (mqttClient.connected()) return;
  unsigned long now = millis();
  if (now - lastMqttRetryMs < 4000UL) return;
  lastMqttRetryMs = now;

  String clientId = "wattson-" + deviceMac;
  clientId.replace(":", "");

  Serial.printf("[MQTT] Connecting to %s:%u as %s...\n", mqttHost, mqttPort, clientId.c_str());
  bool connected = mqttClient.connect(
    clientId.c_str(),
    topicStatus.c_str(), // Last Will Topic (LWT)
    1,                   // Will QoS
    true,                // Will Retain
    "offline"            // Will Payload
  );

  if (connected) {
    Serial.println("[MQTT] Connected!");
    mqttClient.publish(topicStatus.c_str(), "online", true);
    mqttClient.subscribe(topicCmd.c_str(), 1);
    Serial.printf("[MQTT] Subscribed to: %s\n", topicCmd.c_str());
    forcePublishNow = true;
  } else {
    Serial.printf("[MQTT] Failed (rc=%d), retrying in 4s...\n", mqttClient.state());
  }
}

// ===================== WIFIMANAGER (tzapu) & NVS STORAGE =====================
void saveConfigCallback() {
  shouldSaveCfg = true;
}

void loadSavedMqttConfig() {
  prefs.begin("wattson", true);
  String savedHost = prefs.getString("mqtt_host", DEFAULT_MQTT_HOST);
  uint16_t savedPort = prefs.getUShort("mqtt_port", DEFAULT_MQTT_PORT);
  prefs.end();

  savedHost.toCharArray(mqttHost, sizeof(mqttHost));
  mqttPort = savedPort;
}

void saveMqttConfig(const char* host, uint16_t port) {
  prefs.begin("wattson", false);
  prefs.putString("mqtt_host", host);
  prefs.putUShort("mqtt_port", port);
  prefs.end();
}

void setupWiFiPortal() {
  loadSavedMqttConfig();

  WiFiManager wm;
  wm.setSaveConfigCallback(saveConfigCallback);
  wm.setConfigPortalTimeout(180); // Auto-reboot if portal idle for 3 mins
  wm.setConnectTimeout(20);
  wm.setTitle("WattsOn Controller Setup");

  char portBuf[8];
  snprintf(portBuf, sizeof(portBuf), "%u", mqttPort);

  WiFiManagerParameter customMqttHost("mqtt_host", "MQTT Broker Host", mqttHost, sizeof(mqttHost) - 1);
  WiFiManagerParameter customMqttPort("mqtt_port", "MQTT Broker Port", portBuf, sizeof(portBuf) - 1);
  wm.addParameter(&customMqttHost);
  wm.addParameter(&customMqttPort);

  Serial.printf("[WIFI] Connecting or opening captive portal AP: %s\n", SETUP_AP_NAME);
  if (!wm.autoConnect(SETUP_AP_NAME)) {
    Serial.println("[WIFI] Portal timeout — rebooting ESP32...");
    delay(1000);
    ESP.restart();
  }

  if (shouldSaveCfg) {
    const char* newHost = customMqttHost.getValue();
    uint16_t    newPort = (uint16_t)atoi(customMqttPort.getValue());
    if (strlen(newHost) > 3) {
      strncpy(mqttHost, newHost, sizeof(mqttHost) - 1);
      mqttHost[sizeof(mqttHost) - 1] = '\0';
    }
    if (newPort > 0) {
      mqttPort = newPort;
    }
    saveMqttConfig(mqttHost, mqttPort);
    Serial.printf("[CFG] Saved MQTT config -> %s:%u\n", mqttHost, mqttPort);
  }
}

void resetWiFiAndReboot() {
  Serial.printf("\n[WIFI] Resetting saved Wi-Fi credentials -> opening %s portal...\n", SETUP_AP_NAME);
  setAllRelays(false);
  WiFiManager wm;
  wm.resetSettings();
  delay(800);
  ESP.restart();
}

void checkBootButtonReset() {
  if (digitalRead(BOOT_BTN_PIN) == LOW) {
    if (bootBtnPressedMs == 0) {
      bootBtnPressedMs = millis();
    } else if (millis() - bootBtnPressedMs >= 5000UL) {
      resetWiFiAndReboot();
    }
  } else {
    bootBtnPressedMs = 0;
  }
}

// ===================== SERIAL BENCH COMMANDS =====================
void handleSerialCommands() {
  if (!Serial.available()) return;
  String line = Serial.readStringUntil('\n');
  line.trim();
  line.toUpperCase();
  if (line.isEmpty()) return;

  if (line == "MAC" || line == "STATUS") {
    Serial.println("------------------------------------------------------------");
    Serial.printf("  ESP32 MAC Address : %s\n", deviceMac.c_str());
    Serial.printf("  Wi-Fi IP          : %s\n", WiFi.localIP().toString().c_str());
    Serial.printf("  MQTT Broker       : %s:%u (%s)\n", mqttHost, mqttPort, mqttClient.connected() ? "CONNECTED" : "OFFLINE");
    Serial.printf("  Telemetry Topic   : %s\n", topicTelemetry.c_str());
    Serial.printf("  Command Topic     : %s\n", topicCmd.c_str());
    Serial.println("------------------------------------------------------------");
  } else if (line == "RESETWIFI") {
    resetWiFiAndReboot();
  } else if (line == "ON ALL") {
    setAllRelays(true);
    forcePublishNow = true;
  } else if (line == "OFF ALL") {
    setAllRelays(false);
    forcePublishNow = true;
  } else if (line.startsWith("ON ")) {
    int ch = line.substring(3).toInt();
    if (ch >= 1 && ch <= NUM_LOADS) {
      setRelayHardware((uint8_t)(ch - 1), true);
      forcePublishNow = true;
    }
  } else if (line.startsWith("OFF ")) {
    int ch = line.substring(4).toInt();
    if (ch >= 1 && ch <= NUM_LOADS) {
      setRelayHardware((uint8_t)(ch - 1), false);
      forcePublishNow = true;
    }
  }
}

// ===================== SETUP & LOOP =====================
void setup() {
  // 1. SAFETY FIRST: Force all 6 HIGH-trigger relays OFF immediately on boot
  for (uint8_t i = 0; i < NUM_LOADS; i++) {
    pinMode(loads[i].relayPin, OUTPUT);
    digitalWrite(loads[i].relayPin, RELAY_OFF);
  }

  pinMode(BOOT_BTN_PIN, INPUT_PULLUP);
  pinMode(MUX_S0_PIN, OUTPUT);
  pinMode(MUX_S1_PIN, OUTPUT);
  pinMode(MUX_S2_PIN, OUTPUT);
  digitalWrite(MUX_S0_PIN, LOW);
  digitalWrite(MUX_S1_PIN, LOW);
  digitalWrite(MUX_S2_PIN, LOW);

  analogReadResolution(12);
  analogSetPinAttenuation(ZMPT_PIN, ADC_11db);
  analogSetPinAttenuation(MUX_SIG_PIN, ADC_11db);

  Serial.begin(115200);
  delay(400);

  Serial.println("\n============================================================");
  Serial.println("   WattsOn — ESP32 Smart Building Energy Controller");
  Serial.println("============================================================");

  // 2. Connect Wi-Fi & MQTT via tzapu WiFiManager Captive Portal
  WiFi.mode(WIFI_STA);
  setupWiFiPortal();

  // 3. Build Per-Device Unique MQTT Topics using ESP32 MAC Address
  deviceMac = WiFi.macAddress();
  deviceMac.toUpperCase();
  topicTelemetry = String(MQTT_TOPIC_PREFIX) + "/" + deviceMac + "/telemetry";
  topicCmd       = String(MQTT_TOPIC_PREFIX) + "/" + deviceMac + "/cmd";
  topicStatus    = String(MQTT_TOPIC_PREFIX) + "/" + deviceMac + "/status";

  Serial.println("============================================================");
  Serial.printf("  PAIR THIS MAC IN WATTSON SETTINGS -> %s\n", deviceMac.c_str());
  Serial.printf("  Wi-Fi Connected | IP: %s\n", WiFi.localIP().toString().c_str());
  Serial.printf("  MQTT Server     | %s:%u\n", mqttHost, mqttPort);
  Serial.println("  Hold BOOT (GPIO 0) for 5s anytime to reset Wi-Fi portal.");
  Serial.println("============================================================");

  // 4. Configure MQTT Client (1024B buffer + 5s keepAlive for strict LWT detection)
  mqttClient.setServer(mqttHost, mqttPort);
  mqttClient.setBufferSize(1024);
  mqttClient.setKeepAlive(5);
  mqttClient.setSocketTimeout(5);
  mqttClient.setCallback(mqttCallback);
}

void loop() {
  checkBootButtonReset();
  handleSerialCommands();

  if (WiFi.status() == WL_CONNECTED) {
    ensureMqttConnected();
    mqttClient.loop();
  }

  unsigned long now = millis();
  if (forcePublishNow || (now - lastPublishMs >= PUBLISH_INTERVAL)) {
    forcePublishNow = false;
    lastPublishMs = now;
    sampleAllSensors();
    publishTelemetry();
  }
}
