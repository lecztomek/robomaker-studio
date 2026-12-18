// Owns the RoboVM instance and its Host (motors, sensors, sound, panel, log).
#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>

#include <bitset>

#include "motor_controller.h"
#include "program_store.h"
#include "robot_link.h"
#include "robovm.h"

class VmRunner : public robovm::Host {
 public:
  static constexpr size_t kPanelSlots = 256;  // widget ids 0..255

  void begin(RobotLink* link, ProgramStore* store);
  // Call from the main loop as often as possible.
  void loop(uint32_t nowMs);

  // robovm::Host
  float call(robovm::Native id, const float* args, uint8_t argc) override;
  void onStop() override;

  bool loaded() const { return vm_ != nullptr; }
  const char* stateName() const;
  const char* errorName() const;
  bool hasError() const { return vm_ && vm_->state() == robovm::State::Error; }
  bool running() const { return vm_ && vm_->state() == robovm::State::Running; }
  void panelToJson(JsonObject out) const;

  // Diagnostics page: stop the program (state "stopped") / restart it from the beginning.
  void stopProgram();
  void startProgram(uint32_t nowMs) { reload(nowMs, false); }
  void stopMotors();  // stops the program's motors and writes the packet at once

  // Live panel (docs/device-panel.md). Input from a phone: stores the value and fires the
  // VM event panel(id, value), like the simulator's panelInput().
  void panelInput(uint8_t id, float value);
  float panelValue(uint8_t id) const { return panel_[id]; }
  const float* panelValues() const { return panel_; }

 private:
  void reload(uint32_t nowMs, bool waitForRobot = true);
  void unload();
  void flushMotors(uint32_t nowMs);

  RobotLink* link_ = nullptr;
  ProgramStore* store_ = nullptr;
  clementoni::MotorController motors_;
  uint8_t* buf_ = nullptr;
  robovm::Program* program_ = nullptr;
  robovm::VM* vm_ = nullptr;
  uint32_t nowMs_ = 0;
  uint32_t lastSensorLogMs_ = 0;
  float panel_[kPanelSlots] = {};
  std::bitset<kPanelSlots> panelSet_;  // widgets with a value (initial, input or program)
  bool wasConnected_ = false;
  uint32_t lastTickMs_ = 0;
  // A (re)loaded program waits for the robot's first connection, so "when start" moves
  // the robot instead of running into the void. A later reconnect does not restart it.
  bool waitRobot_ = false;
};
