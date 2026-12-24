// Cloud sync state machine (pairing, deployment download, heartbeat).
// Runs in its own FreeRTOS task so the VM/BLE loop never blocks.
#pragma once
#include <Arduino.h>

#include "firebase_client.h"
#include "program_store.h"
#include "settings_store.h"

struct CloudStatus {
  enum class State : uint8_t { Offline, Connecting, Unpaired, Paired, Error };
  State state = State::Offline;
  char pairCode[8] = "";      // "ABC-123": claims the robot, then lets others join
  char deviceName[48] = "";
  char error[120] = "";       // last error (empty = none)
  char notice[120] = "";      // e.g. project with block errors was ignored
  static const char* stateName(State s);
};

class DeviceSync {
 public:
  void begin(SettingsStore* settings, ProgramStore* store);
  CloudStatus status();

 private:
  static void taskEntry(void* self);
  void run();
  void step();
  bool ensureIdentity();
  bool ensureToken();
  bool ensurePairCode();
  void handleUnpaired();
  void handlePaired(const cloudutil::DeviceDoc& d);
  void downloadDeployment(const cloudutil::DeviceDoc& d);
  void heartbeatIfDue();
  void setState(CloudStatus::State s);
  void setError(const char* msg);
  void setNotice(const char* msg);
  void backoff();
  void ok();

  SettingsStore* settings_ = nullptr;
  ProgramStore* store_ = nullptr;
  FirebaseClient fb_;
  SemaphoreHandle_t mutex_ = nullptr;
  CloudStatus status_;

  bool ntpStarted_ = false;
  bool identityLoaded_ = false;
  uint32_t nextActionMs_ = 0;
  uint32_t nextHeartbeatMs_ = 0;
  bool heartbeatDue_ = true;
  String reportedIp_;
  uint8_t failures_ = 0;
  int64_t rejectedDeployRev_ = -1;  // a deployRev that failed verification
};
