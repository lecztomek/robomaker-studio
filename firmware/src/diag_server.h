// Robot test page: GET /diag, GET /api/diag and the POST actions (docs/device-diag.md).
// Handlers run in the main loop (WebServer), like the VM.
#pragma once
#include <Arduino.h>
#include <WebServer.h>

#include "device_sync.h"
#include "motor_controller.h"
#include "program_store.h"
#include "robot_link.h"
#include "vm_runner.h"
#include "wifi_portal.h"

class DiagServer {
 public:
  void begin(WebServer& http, ProgramStore* store, VmRunner* vm, RobotLink* robot, DeviceSync* sync,
             WifiPortal* portal);
  // Keeps the motor-test lease alive and writes the packets. Call every loop.
  void loop(uint32_t nowMs);

 private:
  std::string diagJson();
  std::string handleVm(const std::string& body);
  std::string handleMotor(const std::string& body);
  std::string handleStopAll();
  std::string handleSound(const std::string& body);
  bool testRunning(uint32_t nowMs) const;
  void flushTest(uint32_t nowMs);

  ProgramStore* store_ = nullptr;
  VmRunner* vm_ = nullptr;
  RobotLink* robot_ = nullptr;
  DeviceSync* sync_ = nullptr;
  WifiPortal* portal_ = nullptr;
  clementoni::MotorController motors_;  // test motors, normal lease
  bool testActive_ = false;
};
