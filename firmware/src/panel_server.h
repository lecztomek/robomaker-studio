// Live control panel served by the robot: GET /panel, GET /api/panel and a WebSocket
// server on port 81 (docs/device-panel.md). Everything runs in the main loop.
#pragma once
#include <Arduino.h>
#include <WebServer.h>
#include <WebSocketsServer.h>

#include "panelcore.h"
#include "program_store.h"
#include "robot_link.h"
#include "vm_runner.h"

class PanelServer {
 public:
  static constexpr uint16_t kWsPort = 81;
  static constexpr uint32_t kMinPushIntervalMs = 100;  // <= 10 state messages per second
  // The page sends {"t":"hb"} every 500 ms. A client holding a button that is silent
  // this long (phone lost WiFi, screen locked) gets its buttons released.
  static constexpr uint32_t kSilentReleaseMs = 1500;

  void begin(WebServer& http, ProgramStore* store, VmRunner* vm, RobotLink* robot);
  void loop(uint32_t nowMs);

  bool hasPanel();  // a panel with at least one widget is deployed

 private:
  void reloadModel();
  void onEvent(uint8_t num, WStype_t type, uint8_t* payload, size_t length);
  void handleInput(uint8_t num, const panelcore::InMessage& m);
  void releaseClient(uint8_t num);
  std::string stateJson();

  ProgramStore* store_ = nullptr;
  VmRunner* vm_ = nullptr;
  RobotLink* robot_ = nullptr;
  WebSocketsServer ws_{kWsPort};

  uint32_t modelVersion_ = 0;
  panelcore::Panel panel_;
  panelcore::Settings settings_;
  panelcore::ButtonTracker buttons_;
  std::string lastState_;
  uint32_t lastPushMs_ = 0;
  uint32_t lastMsgMs_[panelcore::ButtonTracker::kClients] = {};
};
