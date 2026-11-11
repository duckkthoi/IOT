/*
  IoT Community Hub - NodeMCU ESP8266
  Theo phu luc B.5 cua SRS; xem HUONG_DAN.md truoc khi nap.
  Board: NodeMCU 1.0 (ESP-12E Module), ESP8266 core 3.x.
  Libraries: DHT sensor library (Adafruit), Adafruit Unified Sensor,
             PubSubClient (Nick O'Leary), ArduinoJson 7 (Benoit Blanchon).

  CANH BAO: moi LED roi phai co dien tro noi tiep 330 ohm.
  LED 2 dung D6, LED 3 dung D7 theo mach da thu. D3/GPIO0 la chan boot.
  LED 4 dung D8 (GPIO15): chan boot phai LOW luc khoi dong. LED + 330 ohm xuong GND
  (anode -> D8, cathode -> G) keo xuong nen van boot binh thuong. KHONG noi LED len 3V3.
  Anh sang: module quang tro LDR 4 chan A0/D0/GND/VCC (da doi chieu anh).
  LIGHT-01 hien la ADC tho, KHONG PHAI lux. Backend can dung don vi ADC.
*/

#include <Arduino.h>
#include <ESP8266WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <time.h>
#include <math.h>
#include <string.h>

// ===== DIEN THONG TIN CUA MAY TAI DAY =====
const char WIFI_SSID[]     = "Eiu2";
const char WIFI_PASSWORD[] = "uthiduckk";
const char MQTT_HOST[]     = "172.20.10.12"; // IP/hostname, khong co mqtt://
const uint16_t MQTT_PORT   = 1884; // MQTT TCP thuong, dung cho mang lab
const char MQTT_USER[]     = "Pham Minh Duc";   // De rong neu broker khong yeu cau
const char MQTT_PASSWORD[] = "b23dccn185";
// NTP dung de tao timestamp UTC dung SRS. Mang can truy cap NTP.
const char NTP_SERVER_1[]  = "pool.ntp.org";
const char NTP_SERVER_2[]  = "time.google.com";

// ===== SO DO CHAN DUNG NHU MO TA =====
const uint8_t LIGHT_ANALOG_PIN = A0;
const uint8_t LIGHT_DIGITAL_PIN = D0; // GPIO16, chi doc muc 0/1
const uint8_t DHT_PIN  = D1;          // GPIO5
const uint8_t LED1_PIN = D2;          // GPIO4
const uint8_t LED2_PIN = D6;          // GPIO12
const uint8_t LED3_PIN = D7;          // GPIO13 - giu theo mach da thu thanh cong
const uint8_t LED4_PIN = D8;          // GPIO15 - duong D8, am G
const uint8_t LED_PINS[] = {LED1_PIN, LED2_PIN, LED3_PIN, LED4_PIN};
const char* const LED_CODES[] = {"LED-01", "LED-02", "LED-03", "LED-04"};
const int LED_COUNT = sizeof(LED_PINS) / sizeof(LED_PINS[0]);

const char TOPIC_SENSOR[]   = "sensor_data";
const char TOPIC_CONTROL[]  = "device_control";
const char TOPIC_RESPONSE[] = "device_response";
const uint32_t SENSOR_INTERVAL_MS = 2000; // Gui du lieu cam bien moi 2 giay (DHT11 cho phep toi da 1 lan/giay)
const uint32_t WIFI_RETRY_MS = 15000;
const uint32_t MQTT_RETRY_MS = 5000;
const uint16_t PWM_MAX = 1023;
const size_t COMMAND_MAX = 384;

DHT dht(DHT_PIN, DHT11); // "DHT 111" duoc hieu la DHT11
WiFiClient network;
PubSubClient mqtt(network);
uint8_t ledBrightness[LED_COUNT] = {};
bool ledBlinkEnabled[LED_COUNT] = {};
uint8_t ledBlinkBrightness[LED_COUNT];   // gan 100 trong setup()
uint32_t ledBlinkIntervalMs[LED_COUNT];  // gan 1000 trong setup()
uint32_t ledLastBlinkMs[LED_COUNT] = {};
uint32_t lastSensorMs = 0;
uint32_t lastWifiAttemptMs = 0;
uint32_t lastMqttAttemptMs = 0;
uint32_t lastClockNoticeMs = 0;
bool networkConfigured = false;
bool mqttBufferReady = false;
bool wasWifiConnected = false;
char clientId[40];

bool clockReady() {
  return time(nullptr) >= 1704067200; // Sau 2024-01-01, tranh gio mac dinh 1970
}

void setTimestamp(JsonDocument& doc) {
  const time_t now = time(nullptr);
  if (!clockReady()) {
    doc["timestamp"] = nullptr; // Chi xuat Serial offline; MQTT cho NTP truoc
    return;
  }
  struct tm utc;
  gmtime_r(&now, &utc);
  char stamp[21];
  strftime(stamp, sizeof(stamp), "%Y-%m-%dT%H:%M:%SZ", &utc);
  doc["timestamp"] = stamp;
}

void emitJson(const char* topic, JsonDocument& doc, bool sendMqtt) {
  char output[768];
  if (doc.overflowed() || measureJson(doc) >= sizeof(output)) {
    Serial.println(F("[JSON] Khong du bo nho/buffer, bo qua ban tin."));
    return;
  }
  const size_t length = serializeJson(doc, output, sizeof(output));
  Serial.print(topic);
  Serial.print(F(" -> "));
  Serial.println(output);
  if (sendMqtt && mqtt.connected()) {
    if (!mqtt.publish(topic, reinterpret_cast<const uint8_t*>(output), length, false)) {
      Serial.println(F("[MQTT] Gui that bai; backend chua duoc xac nhan."));
    }
  }
}

int ledIndex(const char* code) {
  if (code == nullptr) return -1;
  for (int i = 0; i < LED_COUNT; ++i) {
    if (strcmp(code, LED_CODES[i]) == 0) return i;
  }
  return -1;
}

void applyLed(int index, uint8_t brightness) {
  ledBrightness[index] = brightness;
  const uint16_t duty = (static_cast<uint32_t>(brightness) * PWM_MAX + 50) / 100;
  analogWrite(LED_PINS[index], duty); // LED am noi GND: HIGH la sang
}

void serviceBlink() {
  const uint32_t now = millis();
  for (int i = 0; i < LED_COUNT; ++i) {
    if (!ledBlinkEnabled[i]) continue;
    const uint32_t elapsed = now - ledLastBlinkMs[i];
    const uint32_t steps = elapsed / ledBlinkIntervalMs[i];
    if (steps == 0) continue;
    // Giu nhip khi vong lap cham; phep tru unsigned chiu duoc millis() tran.
    ledLastBlinkMs[i] += steps * ledBlinkIntervalMs[i];
    if (steps % 2 != 0) {
      applyLed(i, ledBrightness[i] > 0 ? 0 : ledBlinkBrightness[i]);
    }
  }
}

void commandError(const JsonDocument& request, const char* message, bool sendMqtt) {
  Serial.print(F("[LENH LOI] "));
  Serial.println(message);
  // Khong co action_id hop le thi khong the doi chieu voi backend.
  if (!request["action_id"].is<uint64_t>() || request["action_id"].as<uint64_t>() == 0) return;
  JsonDocument reply;
  reply["action_id"] = request["action_id"].as<uint64_t>();
  reply["device_code"] = request["device_code"].as<const char*>();
  reply["status"] = "error"; // Mo rong SRS cho lenh khong hop le
  reply["message"] = message;
  setTimestamp(reply);
  emitJson(TOPIC_RESPONSE, reply, sendMqtt);
}

void handleCommand(const char* payload, size_t length, bool sendMqtt) {
  if (length == 0 || length > COMMAND_MAX) {
    Serial.println(F("[LENH LOI] Payload rong hoac qua dai."));
    return;
  }
  JsonDocument request;
  const DeserializationError error = deserializeJson(request, payload, length);
  if (error || !request.is<JsonObject>()) {
    Serial.println(F("[LENH LOI] JSON khong hop le."));
    return;
  }
  // const char* dau vao => ArduinoJson so huu ban sao chuoi.
  // Khong giu con tro tro vao buffer MQTT khi publish trong callback.
  if (!request["action_id"].is<uint64_t>() || request["action_id"].as<uint64_t>() == 0) {
    commandError(request, "action_id phai la so nguyen duong", sendMqtt);
    return;
  }
  // Dieu khien tat ca LED bang device_code = "ALL"
const char* targetCode = request["device_code"].as<const char*>();

if (targetCode != nullptr && strcmp(targetCode, "ALL") == 0) {
  const char* action = request["action"].as<const char*>();

  // ALL chi nhan ON hoac OFF.
  if (action == nullptr ||
      (strcmp(action, "ON") != 0 && strcmp(action, "OFF") != 0)) {
    commandError(request, "ALL chi ho tro ON hoac OFF", sendMqtt);
    return;
  }

  if (!request["brightness"].is<int>() ||
      request["brightness"].as<int>() < 0 ||
      request["brightness"].as<int>() > 100) {
    commandError(request, "brightness phai la so nguyen 0..100", sendMqtt);
    return;
  }

  const uint8_t brightness =
      strcmp(action, "OFF") == 0
          ? 0
          : request["brightness"].as<int>();

  // Dung nhap nhay va ap dung cung do sang cho tat ca LED.
  for (int i = 0; i < LED_COUNT; ++i) {
    ledBlinkEnabled[i] = false;
    applyLed(i, brightness);
  }

  // Gui mot phan hoi chung cho lenh ALL.
  JsonDocument reply;
  reply["action_id"] = request["action_id"].as<uint64_t>();
  reply["device_code"] = "ALL";
  reply["status"] = "success";
  reply["current_state"] = brightness > 0 ? "ON" : "OFF";
  reply["brightness"] = brightness;
  reply["mode"] = "MANUAL";

  setTimestamp(reply);
  emitJson(TOPIC_RESPONSE, reply, sendMqtt);

  // Da xu ly ALL, khong chay tiep phan dieu khien tung LED.
  return;
}
  const int index = ledIndex(request["device_code"].as<const char*>());
  const char* action = request["action"].as<const char*>();
  if (index < 0) {
    commandError(request, "device_code phai la LED-01, LED-02, LED-03 hoac LED-04", sendMqtt);
    return;
  }
  if (action == nullptr || (strcmp(action, "ON") != 0 && strcmp(action, "OFF") != 0 &&
                            strcmp(action, "BLINK") != 0)) {
    commandError(request, "action phai la ON, OFF hoac BLINK", sendMqtt);
    return;
  }
  if (!request["brightness"].is<int>() || request["brightness"].as<int>() < 0 ||
      request["brightness"].as<int>() > 100) {
    commandError(request, "brightness phai la so nguyen 0..100", sendMqtt);
    return;
  }
  const int requestedBrightness = request["brightness"].as<int>();
  const bool blink = strcmp(action, "BLINK") == 0;
  uint32_t intervalMs = 1000;
  if (blink) {
    if (requestedBrightness == 0) {
      commandError(request, "BLINK can brightness 1..100", sendMqtt);
      return;
    }
    if (!request["interval_ms"].isUnbound()) {
      if (!request["interval_ms"].is<uint32_t>() ||
          request["interval_ms"].as<uint32_t>() < 100 ||
          request["interval_ms"].as<uint32_t>() > 60000) {
        commandError(request, "interval_ms phai la so nguyen 100..60000", sendMqtt);
        return;
      }
      intervalMs = request["interval_ms"].as<uint32_t>();
    }
  }
  const uint8_t actualBrightness = strcmp(action, "OFF") == 0 ? 0 : requestedBrightness;
  // Chi thay doi trang thai sau khi toan bo lenh da hop le.
  ledBlinkEnabled[index] = blink; // ON/OFF dung che do nhap nhay
  if (blink) {
    ledBlinkBrightness[index] = requestedBrightness;
    ledBlinkIntervalMs[index] = intervalMs;
    ledLastBlinkMs[index] = millis();
  }
  applyLed(index, actualBrightness);

  JsonDocument reply;
  reply["action_id"] = request["action_id"].as<uint64_t>();
  reply["device_code"] = LED_CODES[index];
  reply["status"] = "success";
  reply["current_state"] = actualBrightness > 0 ? "ON" : "OFF";
  reply["brightness"] = ledBrightness[index];
  reply["mode"] = blink ? "BLINK" : "MANUAL";
  if (blink) reply["interval_ms"] = intervalMs;
  setTimestamp(reply);
  emitJson(TOPIC_RESPONSE, reply, sendMqtt);
}

void onMqttMessage(char* topic, uint8_t* payload, unsigned int length) {
  if (strcmp(topic, TOPIC_CONTROL) == 0) {
    handleCommand(reinterpret_cast<const char*>(payload), length, true);
  }
}

void pollSerial() {
  static char line[COMMAND_MAX + 1];
  static size_t used = 0;
  static bool discard = false;
  // Gioi han moi vong de MQTT va Wi-Fi van duoc xu ly khi Serial gui lien tuc.
  for (uint8_t count = 0; count < 64 && Serial.available(); ++count) {
    const char c = static_cast<char>(Serial.read());
    if (c == '\r') continue;
    if (c == '\n') {
      if (!discard && used > 0) {
        line[used] = '\0';
        handleCommand(line, used, false); // Test cuc bo; khong xac nhan lenh backend
      }
      used = 0;
      discard = false;
    } else if (!discard) {
      if (used < COMMAND_MAX) line[used++] = c;
      else {
        discard = true;
        Serial.println(F("[SERIAL] Lenh qua dai; bo qua den het dong."));
      }
    }
  }
}

void sampleSensors() {
  // Thu vien DHT tra lai so cu neu lan doc truoc chua du 2000 ms; chu ky dung 2 giay de lech 1 ms
  // la bi doc trung so cu -> ep doc moi o lan goi dau, lan goi thu hai dung chung ket qua do.
  const float humidity = dht.readHumidity(true);
  const float temperature = dht.readTemperature();
  const int lightRaw = analogRead(LIGHT_ANALOG_PIN);
  const int lightDigital = digitalRead(LIGHT_DIGITAL_PIN);
  Serial.printf("[CAM BIEN] T=%.1f C, H=%.1f %%, A0=%d, D0=%d\n",
                temperature, humidity, lightRaw, lightDigital);

  JsonDocument doc;
  doc["device_mac"] = WiFi.macAddress();
  JsonArray readings = doc["readings"].to<JsonArray>();
  if (!isnan(temperature) && !isnan(humidity)) {
    JsonObject temp = readings.add<JsonObject>();
    temp["sensor_code"] = "TEMP-01";
    temp["value"] = temperature;
    JsonObject hum = readings.add<JsonObject>();
    hum["sensor_code"] = "HUM-01";
    hum["value"] = humidity;
  } else {
    Serial.println(F("[DHT] Doc loi: bo qua TEMP-01/HUM-01, khong gui gia tri gia."));
  }
  JsonObject light = readings.add<JsonObject>();
  light["sensor_code"] = "LIGHT-01";
  light["value"] = lightRaw;
  light["unit"] = "ADC"; // Mo rong ro don vi. Khong gan ADC thanh lux!
  setTimestamp(doc);
  emitJson(TOPIC_SENSOR, doc, clockReady());
}

void serviceConnections() {
  if (!networkConfigured) return;
  const uint32_t now = millis();
  if (WiFi.status() != WL_CONNECTED) {
    if (wasWifiConnected) {
      network.stop();
      wasWifiConnected = false;
      Serial.println(F("[WiFi] Mat ket noi; LED giu trang thai hien tai."));
    }
    if (now - lastWifiAttemptMs >= WIFI_RETRY_MS) {
      lastWifiAttemptMs = now;
      WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
      Serial.println(F("[WiFi] Dang thu ket noi lai..."));
    }
    return;
  }
  if (!wasWifiConnected) {
    wasWifiConnected = true;
    Serial.print(F("[WiFi] Da ket noi. IP: "));
    Serial.println(WiFi.localIP());
    configTime(0, 0, NTP_SERVER_1, NTP_SERVER_2); // UTC, KHONG cong 7 gio vao Z
    lastMqttAttemptMs = now - MQTT_RETRY_MS;
  }
  if (!clockReady()) {
    if (now - lastClockNoticeMs >= 10000) {
      lastClockNoticeMs = now;
      Serial.println(F("[NTP] Cho dong bo gio; kiem tra Internet/UDP 123. Serial van dung duoc."));
    }
    return;
  }
  if (!mqttBufferReady || MQTT_HOST[0] == '\0' ||
      strcmp(MQTT_HOST, "DIEN_IP_MQTT_BROKER") == 0) return;
  if (mqtt.connected() || now - lastMqttAttemptMs < MQTT_RETRY_MS) return;
  Serial.print(F("[MQTT] Dang ket noi toi "));
  Serial.print(MQTT_HOST);
  Serial.print(':');
  Serial.println(MQTT_PORT);
  const bool connected = MQTT_USER[0] != '\0'
    ? mqtt.connect(clientId, MQTT_USER, MQTT_PASSWORD)
    : mqtt.connect(clientId);
  lastMqttAttemptMs = millis(); // Tinh khoang nghi tu sau lan thu vua xong
  if (connected) {
    if (!mqtt.subscribe(TOPIC_CONTROL, 1)) {
      Serial.println(F("[MQTT] Khong gui duoc yeu cau subscribe."));
      mqtt.disconnect();
      return;
    }
    Serial.println(F("[MQTT] Da ket noi va gui yeu cau subscribe device_control."));
  } else {
    Serial.printf("[MQTT] Ket noi loi, ma=%d. Se thu lai.\n", mqtt.state());
  }
}

void setup() {
  Serial.begin(115200);
  Serial.println();
  Serial.println(F("IoT Community Hub - ALL_V2"));
  analogWriteRange(PWM_MAX);
  analogWriteFreq(1000);
  for (int i = 0; i < LED_COUNT; ++i) {
    ledBlinkBrightness[i] = 100;
    ledBlinkIntervalMs[i] = 1000;
    digitalWrite(LED_PINS[i], LOW);
    pinMode(LED_PINS[i], OUTPUT);
    applyLed(i, 0);
  }
  pinMode(LIGHT_DIGITAL_PIN, INPUT);
  dht.begin();
  snprintf(clientId, sizeof(clientId), "IoTHub-%06lX", static_cast<unsigned long>(ESP.getChipId()));
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setCallback(onMqttMessage);
  mqttBufferReady = mqtt.setBufferSize(1024);
  if (!mqttBufferReady) Serial.println(F("[MQTT] Khong du RAM; chi chay Serial."));
  mqtt.setKeepAlive(30);
  mqtt.setSocketTimeout(2);
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  networkConfigured = WIFI_SSID[0] != '\0' && strcmp(WIFI_SSID, "DIEN_TEN_WIFI") != 0;
  if (networkConfigured) {
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    lastWifiAttemptMs = millis();
  } else {
    Serial.println(F("[CAU HINH] Chua dien WiFi. Doc cam bien va thu LED bang Serial."));
  }
  Serial.println(F("Serial: 115200 baud, Newline; gui JSON nhu device_control de thu LED."));
  lastSensorMs = millis(); // Lan doc dau sau 2 giay de DHT on dinh sau cap nguon
}

void loop() {
  pollSerial();
  serviceBlink();
  if (millis() - lastSensorMs >= SENSOR_INTERVAL_MS) {
    lastSensorMs = millis();
    sampleSensors();
  }
  serviceConnections();
  if (WiFi.status() == WL_CONNECTED && mqtt.connected()) mqtt.loop();
  delay(1); // Nhuong CPU cho Wi-Fi/watchdog
}
