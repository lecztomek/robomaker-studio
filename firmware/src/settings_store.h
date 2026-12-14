// Persistent settings in NVS (Preferences). Thread-safe.
#pragma once
#include <Arduino.h>
#include <Preferences.h>

class SettingsStore {
 public:
  void begin();

  // WiFi
  bool hasWifi();
  String wifiSsid();
  String wifiPass();
  void setWifi(const String& ssid, const String& pass);
  void clearWifi();

  // Firebase anonymous identity
  String uid();
  String refreshToken();
  void setIdentity(const String& uid, const String& refreshToken);
  void setRefreshToken(const String& refreshToken);
  void clearIdentity();

  // Cached active project (what the program in LittleFS belongs to)
  String activeProject();
  int64_t activeRev();
  void setActive(const String& project, int64_t rev);

  // Pairing code and the epoch time it was created
  String pairCode();
  uint32_t pairCodeEpoch();
  void setPairCode(const String& code, uint32_t epoch);
  void clearPairCode();

  // Device label (last known name from the cloud)
  String label();
  void setLabel(const String& label);

 private:
  Preferences prefs_;
  SemaphoreHandle_t mutex_ = nullptr;
};
