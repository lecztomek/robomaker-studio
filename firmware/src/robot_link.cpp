#include "robot_link.h"

#include "diag_log.h"

#include <NimBLEDevice.h>

using clementoni::kDeviceName;

class RobotLinkCallbacks : public NimBLEClientCallbacks {
 public:
  explicit RobotLinkCallbacks(RobotLink* l) : link_(l) {}
  void onConnect(NimBLEClient*) override { dlog("[ble] connected"); }
  void onConnectFail(NimBLEClient*, int reason) override { dlogf("[ble] connect failed (%d)\n", reason); }
  void onDisconnect(NimBLEClient*, int reason) override {
    dlogf("[ble] disconnected (reason %d)\n", reason);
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

namespace {
struct Lock {
  explicit Lock(SemaphoreHandle_t m) : m_(m) { xSemaphoreTake(m_, portMAX_DELAY); }
  ~Lock() { xSemaphoreGive(m_); }
  SemaphoreHandle_t m_;
};
}  // namespace

void RobotLink::begin() {
  dmutex_ = xSemaphoreCreateMutex();
  NimBLEDevice::init("robomaker");
  gCallbacks = new RobotLinkCallbacks(this);
  xTaskCreate(taskEntry, "robot_link", 6144, this, 1, nullptr);
}

void RobotLink::taskEntry(void* self) { static_cast<RobotLink*>(self)->run(); }

void RobotLink::run() {
  int misses = 0;  // connect attempts in a row that did not find the robot
  for (;;) {
    if (scanReq_.exchange(false)) {
      dropConnection();
      explicitScan();
      continue;
    }
    if (reconnectReq_.exchange(false)) {
      dlog("[ble] reconnect requested");
      dropConnection();
      misses = 0;
    }
    if (state_ == State::Connected) {
      int rssi = client_ ? static_cast<NimBLEClient*>(client_)->getRssi() : 0;
      {
        Lock l(dmutex_);
        rssi_ = rssi;
      }
      sleepUnlessRequested(2000);  // signal strength for the test page; no need to ask more often
      continue;
    }
    if (connectOnce()) {
      misses = 0;
    } else {
      // Robot not around: back off 3 s → 10 s → 30 s, so the radio is mostly idle.
      misses = misses < 10 ? misses + 1 : misses;
      sleepUnlessRequested(misses < 3 ? 3000 : misses < 6 ? 10000 : 30000);
    }
  }
}

void RobotLink::sleepUnlessRequested(uint32_t ms) {
  for (uint32_t t = 0; t < ms && !scanReq_ && !reconnectReq_; t += 100) vTaskDelay(pdMS_TO_TICKS(100));
}

void RobotLink::dropConnection() {
  if (client_ && state_ == State::Connected) {
    static_cast<NimBLEClient*>(client_)->disconnect();
    for (int i = 0; i < 40 && state_ == State::Connected; i++) vTaskDelay(pdMS_TO_TICKS(50));
  }
  if (state_ == State::Connected) state_ = State::Idle;
}

void RobotLink::storeScan(const std::vector<diagcore::ScanEntry>& v) {
  Lock l(dmutex_);
  scan_ = v;
}

static std::vector<diagcore::ScanEntry> toEntries(NimBLEScanResults& r) {
  std::vector<diagcore::ScanEntry> v;
  for (int i = 0; i < r.getCount() && i < 20; i++) {
    const NimBLEAdvertisedDevice* d = r.getDevice(i);
    v.push_back({d->getName(), d->getAddress().toString(), d->getRSSI()});
  }
  return v;
}

void RobotLink::explicitScan() {
  dlog("[ble] scan requested");
  state_ = State::Scanning;
  NimBLEScan* scan = NimBLEDevice::getScan();
  scan->setActiveScan(true);
  scan->setInterval(100);
  scan->setWindow(30);  // radio listens 30 % of the time: still catches the robot, much less heat
  NimBLEScanResults results = scan->getResults(5000, false);
  storeScan(toEntries(results));
  dlogf("[ble] scan done, %d devices", (int)results.getCount());
  state_ = State::Idle;
}

bool RobotLink::connectOnce() {
  // Clean up a previous client.
  if (client_) {
    NimBLEDevice::deleteClient(static_cast<NimBLEClient*>(client_));
    client_ = motorsChr_ = soundChr_ = sensorsChr_ = nullptr;
  }

  state_ = State::Scanning;
  NimBLEScan* scan = NimBLEDevice::getScan();
  scan->setActiveScan(true);
  scan->setInterval(100);
  scan->setWindow(30);  // radio listens 30 % of the time: still catches the robot, much less heat
  NimBLEScanResults results = scan->getResults(5000, false);  // blocking, 5 s
  storeScan(toEntries(results));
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
  dlogf("[ble] found %s %s\n", kDeviceName, found->getAddress().toString().c_str());
  {
    Lock l(dmutex_);
    name_ = found->getName();
    addr_ = found->getAddress().toString();
    rssi_ = found->getRSSI();
    gatt_.clear();
  }

  state_ = State::Connecting;
  NimBLEClient* c = NimBLEDevice::createClient();
  // 30–50 ms connection interval (units of 1.25 ms): fast enough for driving, and the radio
  // sleeps most of the time instead of waking every 7.5 ms.
  c->setConnectionParams(24, 40, 0, 400);
  client_ = c;
  c->setClientCallbacks(gCallbacks, false);
  c->setConnectTimeout(10000);
  if (!c->connect(found)) {
    dlog("[ble] connect() failed");
    state_ = State::Idle;
    return false;
  }

  // The service UUID is unknown: look for the characteristics across all services.
  NimBLERemoteCharacteristic *motors = nullptr, *sensors = nullptr, *sound = nullptr;
  std::vector<diagcore::GattService> dump;
  for (NimBLERemoteService* s : c->getServices(true)) {
    dlogf("[ble] service %s\n", s->getUUID().toString().c_str());
    diagcore::GattService gs;
    gs.uuid = s->getUUID().toString();
    for (NimBLERemoteCharacteristic* ch : s->getCharacteristics(true)) {
      gs.chars.push_back({ch->getUUID().toString(), diagcore::propsString(ch->canRead(), ch->canWrite(), ch->canWriteNoResponse(),
                                                                           ch->canNotify(), ch->canIndicate())});
    }
    dump.push_back(std::move(gs));
    if (!motors) motors = s->getCharacteristic(NimBLEUUID(clementoni::kMotorsCharUuid));
    if (!sensors) sensors = s->getCharacteristic(NimBLEUUID(clementoni::kSensorsCharUuid));
    if (!sound) sound = s->getCharacteristic(NimBLEUUID(clementoni::kSoundCharUuid));
  }
  {
    Lock l(dmutex_);
    gatt_ = std::move(dump);
  }
  dlogf("[ble] chars: motors=%d sensors=%d sound=%d\n", motors != nullptr, sensors != nullptr, sound != nullptr);
  if (!motors || !sensors) {
    c->disconnect();
    state_ = State::Idle;
    return false;
  }
  motorsChr_ = motors;
  sensorsChr_ = sensors;
  soundChr_ = sound;

  haveFrame_ = false;
  {
    Lock l(dmutex_);
    raw_.haveSensors = false;
    raw_.packets = 0;
  }
  bool sub = sensors->subscribe(true, [this](NimBLERemoteCharacteristic*, uint8_t* d, size_t n, bool) { onNotify(d, n); });
  dlogf("[ble] subscribe %s\n", sub ? "ok" : "FAILED");
  if (!sub) {
    c->disconnect();
    state_ = State::Idle;
    return false;
  }
  disconnected_ = false;
  state_ = State::Connected;
  return true;
}

void RobotLink::onNotify(const uint8_t* data, size_t len) {
  if (dmutex_) {
    Lock l(dmutex_);
    raw_.sensorsLen = len < sizeof raw_.sensors ? len : sizeof raw_.sensors;
    memcpy(raw_.sensors, data, raw_.sensorsLen);
    raw_.sensorsAtMs = millis();
    raw_.haveSensors = true;
    raw_.packets++;
  }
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
  {
    Lock l(dmutex_);
    raw_.motors = p;
    raw_.haveMotors = true;
  }
  return c->writeValue(p.data(), p.size(), !c->canWriteNoResponse());
}

bool RobotLink::writeSound(uint8_t v) {
  if (!connected() || !soundChr_) return false;
  auto* c = static_cast<NimBLERemoteCharacteristic*>(soundChr_);
  return c->writeValue(&v, 1, !c->canWriteNoResponse());
}

RobotLink::Info RobotLink::info() const {
  Info i;
  i.state = state_;
  i.disconnected = disconnected_;
  Lock l(dmutex_);
  i.name = name_;
  i.addr = addr_;
  i.rssi = rssi_;
  return i;
}

RobotLink::Raw RobotLink::raw() const {
  Lock l(dmutex_);
  return raw_;
}

std::vector<diagcore::ScanEntry> RobotLink::scanResults() const {
  Lock l(dmutex_);
  return scan_;
}

std::vector<diagcore::GattService> RobotLink::gattDump() const {
  Lock l(dmutex_);
  return gatt_;
}
