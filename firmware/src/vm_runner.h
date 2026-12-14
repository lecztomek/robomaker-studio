// Owns the RoboVM instance and its Host (motors, sensors, sound, panel, log).
#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>

#include "motor_controller.h"
#include "program_store.h"
#include "robot_link.h"
#include "robovm.h"

class VmRunner : public robovm::Host {
 public:
  static constexpr size_t kPanelSlots = 32;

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

 private:
  void reload(uint32_t nowMs);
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
  uint32_t panelSet_ = 0;  // bit mask of widgets the program wrote
  bool wasConnected_ = false;
};
