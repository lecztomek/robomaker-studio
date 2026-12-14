// BLE client for the Clementoni RoboMaker PRO controller ("EVRobot2").
// Runs scanning/connecting in its own task; read/write calls are cheap and
// safe to use from the main loop. UNTESTED on real hardware.
#pragma once
#include <Arduino.h>

#include "clementoni_protocol.h"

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

  // Latest sensor notification. False if none received since connecting.
  bool sensors(clementoni::SensorFrame& out) const;

 private:
  friend class RobotLinkCallbacks;
  static void taskEntry(void* self);
  void run();
  bool connectOnce();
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
};
