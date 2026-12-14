// BLE client for the Clementoni RoboMaker PRO controller ("EVRobot2").
// Runs scanning/connecting in its own task; read/write calls are cheap and
// safe to use from the main loop. UNTESTED on real hardware.
#pragma once
#include <Arduino.h>

#include <atomic>
#include <string>
#include <vector>

#include "clementoni_protocol.h"
#include "diagcore.h"

class RobotLink {
 public:
  enum class State : uint8_t { Idle, Scanning, Connecting, Connected };

  void begin();

  State state() const { return state_; }
  bool connected() const { return state_ == State::Connected; }
  static const char* stateName(State s);

  // Both return false when not connected or the write failed.
  bool writeMotors(const clementoni::MotorPacket& packet);
  bool writeSound(uint8_t value);

  // ---- Diagnostics (docs/device-diag.md); all thread-safe ----
  struct Info {
    State state = State::Idle;
    bool disconnected = false;  // the link dropped (vs. never connected)
    std::string name, addr;
    int rssi = 0;
  };
  struct Raw {
    bool haveSensors = false;
    uint8_t sensors[16] = {};
    size_t sensorsLen = 0;
    uint32_t sensorsAtMs = 0;  // millis() of the last sensor packet
    uint32_t packets = 0;      // sensor packets since connect
    bool haveMotors = false;
    clementoni::MotorPacket motors{};
  };
  Info info() const;
  Raw raw() const;
  std::vector<diagcore::ScanEntry> scanResults() const;
  std::vector<diagcore::GattService> gattDump() const;
  // Asynchronous (done in the robot_link task): a ~5 s scan that drops the connection,
  // and a drop + re-establish of the connection.
  void requestScan() { scanReq_ = true; }
  void requestReconnect() { reconnectReq_ = true; }

  // Latest sensor notification. False if none received since connecting.
  bool sensors(clementoni::SensorFrame& out) const;

 private:
  friend class RobotLinkCallbacks;
  static void taskEntry(void* self);
  void run();
  bool connectOnce();
  void dropConnection();
  void explicitScan();
  void sleepUnlessRequested(uint32_t ms);
  void storeScan(const std::vector<diagcore::ScanEntry>& v);
  void onNotify(const uint8_t* data, size_t len);

  volatile State state_ = State::Idle;
  void* client_ = nullptr;     // NimBLEClient*
  void* motorsChr_ = nullptr;  // NimBLERemoteCharacteristic*
  void* soundChr_ = nullptr;
  void* sensorsChr_ = nullptr;
  volatile bool disconnected_ = false;

  mutable portMUX_TYPE mux_ = portMUX_INITIALIZER_UNLOCKED;
  clementoni::SensorFrame frame_;
  bool haveFrame_ = false;

  // Diagnostics data, guarded by dmutex_ (a FreeRTOS mutex; touched by the BLE host task,
  // the robot_link task and the main loop).
  SemaphoreHandle_t dmutex_ = nullptr;
  Raw raw_;
  std::string name_, addr_;
  int rssi_ = 0;
  std::vector<diagcore::ScanEntry> scan_;
  std::vector<diagcore::GattService> gatt_;
  std::atomic<bool> scanReq_{false}, reconnectReq_{false};
};
