#include "robot_link.h"

#include <NimBLEDevice.h>

using clementoni::kDeviceName;

class RobotLinkCallbacks : public NimBLEClientCallbacks {
 public:
  explicit RobotLinkCallbacks(RobotLink* l) : link_(l) {}
  void onConnect(NimBLEClient*) override { Serial.println("[ble] connected"); }
  void onConnectFail(NimBLEClient*, int reason) override { Serial.printf("[ble] connect failed (%d)\n", reason); }
  void onDisconnect(NimBLEClient*, int reason) override {
    Serial.printf("[ble] disconnected (reason %d)\n", reason);
    link_->disconnected_ = true;
    link_->state_ = RobotLink::State::Idle;
  }

 private:
  RobotLink* link_;
};

static RobotLinkCallbacks* gCallbacks = nullptr;

const char* RobotLink::stateName(State s) {
  switch (s) {
    case State::Idle: return "idle";
    case State::Scanning: return "scanning";
    case State::Connecting: return "connecting";
    case State::Connected: return "connected";
  }
  return "?";
}

void RobotLink::begin() {
  NimBLEDevice::init("robomaker");
  gCallbacks = new RobotLinkCallbacks(this);
  xTaskCreate(taskEntry, "robot_link", 6144, this, 1, nullptr);
}

void RobotLink::taskEntry(void* self) { static_cast<RobotLink*>(self)->run(); }

void RobotLink::run() {
  for (;;) {
    if (state_ == State::Connected) {
      vTaskDelay(pdMS_TO_TICKS(500));
      continue;
    }
    if (!connectOnce()) vTaskDelay(pdMS_TO_TICKS(3000));
  }
}

bool RobotLink::connectOnce() {
  // Clean up a previous client.
  if (client_) {
    NimBLEDevice::deleteClient(static_cast<NimBLEClient*>(client_));
    client_ = motorsChr_ = soundChr_ = sensorsChr_ = nullptr;
  }
  disconnected_ = false;

  state_ = State::Scanning;
  NimBLEScan* scan = NimBLEDevice::getScan();
  scan->setActiveScan(true);
  scan->setInterval(100);
  scan->setWindow(99);
  NimBLEScanResults results = scan->getResults(5000, false);  // blocking, 5 s
  const NimBLEAdvertisedDevice* found = nullptr;
  for (int i = 0; i < results.getCount(); i++) {
    const NimBLEAdvertisedDevice* d = results.getDevice(i);
    if (d->getName() == kDeviceName) {
      found = d;
      break;
    }
  }
  if (!found) {
    state_ = State::Idle;
    return false;
  }
  Serial.printf("[ble] found %s %s\n", kDeviceName, found->getAddress().toString().c_str());

  state_ = State::Connecting;
  NimBLEClient* c = NimBLEDevice::createClient();
  client_ = c;
  c->setClientCallbacks(gCallbacks, false);
  c->setConnectTimeout(10000);
  if (!c->connect(found)) {
    Serial.println("[ble] connect() failed");
    state_ = State::Idle;
    return false;
  }

  // The service UUID is unknown: look for the characteristics across all services.
  NimBLERemoteCharacteristic *motors = nullptr, *sensors = nullptr, *sound = nullptr;
  for (NimBLERemoteService* s : c->getServices(true)) {
    Serial.printf("[ble] service %s\n", s->getUUID().toString().c_str());
    if (!motors) motors = s->getCharacteristic(NimBLEUUID(clementoni::kMotorsCharUuid));
    if (!sensors) sensors = s->getCharacteristic(NimBLEUUID(clementoni::kSensorsCharUuid));
    if (!sound) sound = s->getCharacteristic(NimBLEUUID(clementoni::kSoundCharUuid));
  }
  Serial.printf("[ble] chars: motors=%d sensors=%d sound=%d\n", motors != nullptr, sensors != nullptr, sound != nullptr);
  if (!motors || !sensors) {
    c->disconnect();
    state_ = State::Idle;
    return false;
  }
  motorsChr_ = motors;
  sensorsChr_ = sensors;
  soundChr_ = sound;

  haveFrame_ = false;
  bool sub = sensors->subscribe(true, [this](NimBLERemoteCharacteristic*, uint8_t* d, size_t n, bool) { onNotify(d, n); });
  Serial.printf("[ble] subscribe %s\n", sub ? "ok" : "FAILED");
  if (!sub) {
    c->disconnect();
    state_ = State::Idle;
    return false;
  }
  state_ = State::Connected;
  return true;
}

void RobotLink::onNotify(const uint8_t* data, size_t len) {
  clementoni::SensorFrame f;
  if (!clementoni::decodeSensors(data, len, f)) return;
  portENTER_CRITICAL(&mux_);
  frame_ = f;
  haveFrame_ = true;
  portEXIT_CRITICAL(&mux_);
}

bool RobotLink::sensors(clementoni::SensorFrame& out) const {
  portENTER_CRITICAL(&mux_);
  out = frame_;
  bool have = haveFrame_;
  portEXIT_CRITICAL(&mux_);
  return have;
}

bool RobotLink::writeMotors(const clementoni::MotorPacket& p) {
  if (!connected() || !motorsChr_) return false;
  auto* c = static_cast<NimBLERemoteCharacteristic*>(motorsChr_);
  return c->writeValue(p.data(), p.size(), !c->canWriteNoResponse());
}

bool RobotLink::writeSound(uint8_t v) {
  if (!connected() || !soundChr_) return false;
  auto* c = static_cast<NimBLERemoteCharacteristic*>(soundChr_);
  return c->writeValue(&v, 1, !c->canWriteNoResponse());
}
