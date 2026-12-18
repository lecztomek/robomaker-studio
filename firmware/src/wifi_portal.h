// WiFi management: STA with fallback to an open "RoboMaker-XXXX" access point
// with captive portal, plus the local web page (served in both modes).
#pragma once
#include <Arduino.h>
#include <DNSServer.h>
#include <WebServer.h>

#include "settings_store.h"

class WifiPortal {
 public:
  void begin(SettingsStore* settings);
  void loop(uint32_t nowMs);

  bool staConnected() const;
  bool apActive() const { return apUp_; }
  const String& apName() const { return apName_; }
  void forgetWifi();
  WebServer& web() { return server_; }

 private:
  void startSta();
  void startAp();
  void stopAp();
  void setupRoutes();
  void handleScan();
  void handleSave();

  SettingsStore* settings_ = nullptr;
  WebServer server_{80};
  DNSServer dns_;
  String apName_;
  bool apUp_ = false;
  bool mdnsUp_ = false;
  bool hasCreds_ = false;
  uint32_t disconnectedSince_ = 0;
  uint32_t apOffAt_ = 0;
  uint32_t lastStatusLog_ = 0;
  uint32_t lastStaTry_ = 0;
};
