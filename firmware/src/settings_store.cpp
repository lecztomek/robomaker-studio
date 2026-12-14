#include "settings_store.h"

namespace {
struct Lock {
  explicit Lock(SemaphoreHandle_t m) : m_(m) { xSemaphoreTake(m_, portMAX_DELAY); }
  ~Lock() { xSemaphoreGive(m_); }
  SemaphoreHandle_t m_;
};
}  // namespace

void SettingsStore::begin() {
  mutex_ = xSemaphoreCreateMutex();
  prefs_.begin("robomaker", false);
}

bool SettingsStore::hasWifi() { return wifiSsid().length() > 0; }
String SettingsStore::wifiSsid() { Lock l(mutex_); return prefs_.getString("ssid", ""); }
String SettingsStore::wifiPass() { Lock l(mutex_); return prefs_.getString("pass", ""); }
void SettingsStore::setWifi(const String& ssid, const String& pass) {
  Lock l(mutex_);
  prefs_.putString("ssid", ssid);
  prefs_.putString("pass", pass);
}
void SettingsStore::clearWifi() {
  Lock l(mutex_);
  prefs_.remove("ssid");
  prefs_.remove("pass");
}

String SettingsStore::uid() { Lock l(mutex_); return prefs_.getString("uid", ""); }
String SettingsStore::refreshToken() { Lock l(mutex_); return prefs_.getString("rt", ""); }
void SettingsStore::setIdentity(const String& uid, const String& rt) {
  Lock l(mutex_);
  prefs_.putString("uid", uid);
  prefs_.putString("rt", rt);
}
void SettingsStore::setRefreshToken(const String& rt) { Lock l(mutex_); prefs_.putString("rt", rt); }
void SettingsStore::clearIdentity() {
  Lock l(mutex_);
  prefs_.remove("uid");
  prefs_.remove("rt");
  prefs_.remove("pcode");
  prefs_.remove("pcode_t");
}

String SettingsStore::activeProject() { Lock l(mutex_); return prefs_.getString("ap", ""); }
int64_t SettingsStore::activeRev() { Lock l(mutex_); return prefs_.getLong64("ar", 0); }
void SettingsStore::setActive(const String& project, int64_t rev) {
  Lock l(mutex_);
  prefs_.putString("ap", project);
  prefs_.putLong64("ar", rev);
}

String SettingsStore::pairCode() { Lock l(mutex_); return prefs_.getString("pcode", ""); }
uint32_t SettingsStore::pairCodeEpoch() { Lock l(mutex_); return prefs_.getUInt("pcode_t", 0); }
void SettingsStore::setPairCode(const String& code, uint32_t epoch) {
  Lock l(mutex_);
  prefs_.putString("pcode", code);
  prefs_.putUInt("pcode_t", epoch);
}
void SettingsStore::clearPairCode() {
  Lock l(mutex_);
  prefs_.remove("pcode");
  prefs_.remove("pcode_t");
}

String SettingsStore::label() { Lock l(mutex_); return prefs_.getString("label", ""); }
void SettingsStore::setLabel(const String& label) { Lock l(mutex_); prefs_.putString("label", label); }
