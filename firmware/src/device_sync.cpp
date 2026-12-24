#include "device_sync.h"

#include "diag_log.h"

#include <WiFi.h>
#include <time.h>

#include "config.h"
#include "wifi_portal.h"

extern WifiPortal Portal;
#include "pair_code.h"
#include "panelcore.h"

namespace {
bool timeSynced() { return time(nullptr) > 1700000000; }
bool reached(uint32_t now, uint32_t t) { return (int32_t)(now - t) >= 0; }
}  // namespace

const char* CloudStatus::stateName(State s) {
  switch (s) {
    case State::Offline: return "offline";
    case State::Connecting: return "connecting";
    case State::Unpaired: return "unpaired";
    case State::Paired: return "paired";
    case State::Error: return "error";
  }
  return "?";
}

void DeviceSync::begin(SettingsStore* settings, ProgramStore* store) {
  settings_ = settings;
  store_ = store;
  mutex_ = xSemaphoreCreateMutex();
  xTaskCreatePinnedToCore(taskEntry, "device_sync", 16384, this, 1, nullptr, 0);
}

CloudStatus DeviceSync::status() {
  xSemaphoreTake(mutex_, portMAX_DELAY);
  CloudStatus s = status_;
  xSemaphoreGive(mutex_);
  return s;
}

void DeviceSync::setState(CloudStatus::State s) {
  xSemaphoreTake(mutex_, portMAX_DELAY);
  status_.state = s;
  if (s != CloudStatus::State::Unpaired) status_.pairCode[0] = 0;
  xSemaphoreGive(mutex_);
}

void DeviceSync::setError(const char* msg) {
  dlogf("[cloud] error: %s\n", msg);
  xSemaphoreTake(mutex_, portMAX_DELAY);
  strlcpy(status_.error, msg, sizeof status_.error);
  xSemaphoreGive(mutex_);
}

void DeviceSync::setNotice(const char* msg) {
  dlogf("[cloud] %s\n", msg);
  xSemaphoreTake(mutex_, portMAX_DELAY);
  strlcpy(status_.notice, msg, sizeof status_.notice);
  xSemaphoreGive(mutex_);
}

void DeviceSync::backoff() {
  if (failures_ < 6) failures_++;
  uint32_t delayMs = 5000UL << (failures_ - 1);
  if (delayMs > 120000) delayMs = 120000;
  nextActionMs_ = millis() + delayMs;
}

void DeviceSync::ok() {
  failures_ = 0;
  xSemaphoreTake(mutex_, portMAX_DELAY);
  status_.error[0] = 0;
  xSemaphoreGive(mutex_);
}

void DeviceSync::taskEntry(void* self) { static_cast<DeviceSync*>(self)->run(); }

void DeviceSync::run() {
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(250));
    if (WiFi.status() != WL_CONNECTED) {
      setState(CloudStatus::State::Offline);
      continue;
    }
    if (!ntpStarted_) {
      configTime(0, 0, "pool.ntp.org", "time.google.com");
      ntpStarted_ = true;
    }
    if (!timeSynced()) {
      setState(CloudStatus::State::Connecting);  // TLS needs a valid clock
      continue;
    }
    if (!reached(millis(), nextActionMs_)) continue;
    step();
  }
}

bool DeviceSync::ensureIdentity() {
  if (!identityLoaded_) {
    String uid = settings_->uid(), rt = settings_->refreshToken();
    if (uid.length() && rt.length()) {
      fb_.setIdentity(uid.c_str(), rt.c_str());
      identityLoaded_ = true;
      dlogf("[cloud] device id %s\n", uid.c_str());
    }
  }
  if (identityLoaded_) return true;
  std::string uid, rt;
  auto r = fb_.signUp(uid, rt);
  if (r != FirebaseClient::Result::Ok) {
    setError(fb_.lastError().c_str());
    setState(CloudStatus::State::Error);
    backoff();
    return false;
  }
  settings_->setIdentity(uid.c_str(), rt.c_str());
  identityLoaded_ = true;
  dlogf("[cloud] signed up, device id %s\n", uid.c_str());
  return true;
}

bool DeviceSync::ensureToken() {
  if (fb_.tokenFresh()) return true;
  std::string newRt;
  auto r = fb_.refreshToken(newRt);
  if (r == FirebaseClient::Result::Ok) {
    if (!newRt.empty()) settings_->setRefreshToken(newRt.c_str());
    return true;
  }
  if (r == FirebaseClient::Result::AuthRevoked) {
    setError("Token odrzucony - tworze nowa tozsamosc");
    settings_->clearIdentity();
    identityLoaded_ = false;
    fb_.setIdentity("", "");
    nextActionMs_ = millis() + 1000;
    return false;
  }
  setError(fb_.lastError().c_str());
  setState(CloudStatus::State::Error);
  backoff();
  return false;
}

void DeviceSync::step() {
  if (status().state == CloudStatus::State::Offline) setState(CloudStatus::State::Connecting);
  if (!ensureIdentity()) return;
  if (!ensureToken()) return;

  cloudutil::DeviceDoc dev;
  auto r = fb_.getDevice(dev);
  if (r == FirebaseClient::Result::NotFound) {
    handleUnpaired();
    return;
  }
  if (r == FirebaseClient::Result::Denied) fb_.invalidate();  // maybe an expired token
  if (r != FirebaseClient::Result::Ok) {
    setError(fb_.lastError().c_str());
    setState(CloudStatus::State::Error);
    backoff();
    return;
  }
  ok();
  handlePaired(dev);
}

// Keeps a code younger than kPairCodeMaxAgeSec in pairing/{code}: before pairing it claims the
// robot, afterwards it lets more people join (docs/device-cloud.md). False on a cloud error.
bool DeviceSync::ensurePairCode() {
  String code = settings_->pairCode();
  uint32_t created = settings_->pairCodeEpoch();
  uint32_t nowEpoch = (uint32_t)time(nullptr);
  bool valid = cloudutil::isValidPairCode(code.c_str()) && nowEpoch >= created &&
               nowEpoch - created < kPairCodeMaxAgeSec;
  if (!valid) {
    if (cloudutil::isValidPairCode(code.c_str())) fb_.deletePairing(code.c_str());  // expired: tidy up
    code = "";
    for (int attempt = 0; attempt < 5 && code.length() == 0; attempt++) {
      uint32_t rnd[cloudutil::kPairCodeLen];
      for (auto& v : rnd) v = esp_random();
      char c[8];
      cloudutil::makePairCode(rnd, c);
      auto r = fb_.createPairing(c);
      if (r == FirebaseClient::Result::Ok) {
        code = c;
        settings_->setPairCode(code, nowEpoch);
        dlogf("[cloud] new pairing code %s\n", c);
      } else if (r != FirebaseClient::Result::Conflict) {
        if (r == FirebaseClient::Result::Denied) fb_.invalidate();
        setError(fb_.lastError().c_str());
        setState(CloudStatus::State::Error);
        backoff();
        return false;
      }
    }
    if (code.length() == 0) {
      setError("Nie udalo sie utworzyc kodu parowania");
      backoff();
      return false;
    }
  }
  char shown[8];
  cloudutil::formatPairCode(code.c_str(), shown);
  xSemaphoreTake(mutex_, portMAX_DELAY);
  strlcpy(status_.pairCode, shown, sizeof status_.pairCode);
  xSemaphoreGive(mutex_);
  return true;
}

void DeviceSync::handleUnpaired() {
  ok();
  if (!ensurePairCode()) return;
  xSemaphoreTake(mutex_, portMAX_DELAY);
  status_.state = CloudStatus::State::Unpaired;
  status_.deviceName[0] = 0;
  String shown = status_.pairCode;
  xSemaphoreGive(mutex_);
  static uint32_t lastPrint = 0;
  if (millis() - lastPrint > 30000 || lastPrint == 0) {
    lastPrint = millis();
    dlogf("[cloud] pairing code: %s\n", shown.c_str());
  }
  heartbeatDue_ = true;
  nextActionMs_ = millis() + kPollUnpairedMs;
}

void DeviceSync::handlePaired(const cloudutil::DeviceDoc& d) {
  // Paired robots keep a fresh code too, so more people can join (shown on the status page and panel).
  ensurePairCode();  // a failure only postpones the code; deployments must keep working
  xSemaphoreTake(mutex_, portMAX_DELAY);
  status_.state = CloudStatus::State::Paired;
  strlcpy(status_.deviceName, d.name.c_str(), sizeof status_.deviceName);
  xSemaphoreGive(mutex_);
  if (settings_->label() != d.name.c_str()) settings_->setLabel(d.name.c_str());

  ProgramMeta m = store_->meta();
  bool differs = d.hasDeployRev && (!m.valid || m.rev != d.deployRev);
  bool rejected = d.hasDeployRev && d.deployRev == rejectedDeployRev_;
  if (differs && !rejected) downloadDeployment(d);

  heartbeatIfDue();
  if (failures_ == 0) nextActionMs_ = millis() + kPollPairedMs;
}

void DeviceSync::downloadDeployment(const cloudutil::DeviceDoc& d) {
  dlogf("[cloud] downloading deployment %lld\n", (long long)d.deployRev);
  cloudutil::DeploymentDoc p;
  auto r = fb_.getDeployment(p);
  if (r != FirebaseClient::Result::Ok) {
    if (r == FirebaseClient::Result::Denied) fb_.invalidate();
    setError(fb_.lastError().c_str());
    backoff();
    return;
  }
  // The deployment may have changed between the poll and the download: trust the fetched one.
  rejectedDeployRev_ = d.deployRev;  // until proven good, do not hammer the same deployRev
  if (p.deployRev != 0) rejectedDeployRev_ = p.deployRev;
  if (p.program.empty()) {
    setNotice("Wgrany projekt nie zawiera programu - zachowano poprzedni");
    return;
  }
  robovm::Program* prog = new robovm::Program();
  const char* err = nullptr;
  bool valid = ProgramStore::decode(p.program.data(), p.program.size(), *prog, &err);
  delete prog;
  if (!valid) {
    char msg[120];
    snprintf(msg, sizeof msg, "Program odrzucony przez weryfikator: %s", err ? err : "?");
    setNotice(msg);
    return;
  }
  std::string notice;
  if (!p.panel.empty()) {
    panelcore::Panel pn;
    if (!panelcore::parsePanel(p.panel.data(), p.panel.size(), pn)) {
      p.panel.clear();
      notice = "Panel ma nieprawidlowy format - pominieto";
    }
  }
  if (!p.settings.empty()) {
    panelcore::Settings st;
    if (!panelcore::parseSettings(p.settings.data(), p.settings.size(), st)) p.settings.clear();
  }
  ProgramMeta m;
  m.projectId = p.project.c_str();
  m.rev = p.deployRev ? p.deployRev : d.deployRev;
  m.revision = p.revision;
  m.title = p.title.c_str();
  m.size = p.program.size();
  m.downloadedAt = timeSynced() ? (uint32_t)time(nullptr) : 0;
  if (!store_->save(p.program.data(), p.program.size(), m, p.panel, p.settings)) {
    setError("Zapis programu do pamieci nie powiodl sie");
    backoff();
    return;
  }
  rejectedDeployRev_ = -1;
  setNotice(notice.c_str());
  dlogf("[cloud] deployment stored: \"%s\" v%lld, %u bytes program, %u bytes panel\n", m.title.c_str(),
                (long long)m.revision, (unsigned)m.size, (unsigned)p.panel.size());
  heartbeatDue_ = true;  // report loadedProject/loadedRevision right away
}

void DeviceSync::heartbeatIfDue() {
  // Report a new local IP at once: the web shows the panel link / QR with it.
  String ip = WiFi.localIP().toString();
  if (ip != reportedIp_) heartbeatDue_ = true;
  if (!heartbeatDue_ && !reached(millis(), nextHeartbeatMs_)) return;
  ProgramMeta m = store_->meta();
  auto r = fb_.heartbeat(FW_VERSION, VM_VERSION, m.valid ? m.projectId.c_str() : "", m.valid ? m.revision : 0,
                         ip.c_str(), Portal.apName().c_str());
  if (r == FirebaseClient::Result::Ok) reportedIp_ = ip;
  if (r == FirebaseClient::Result::Ok) {
    heartbeatDue_ = false;
    nextHeartbeatMs_ = millis() + kHeartbeatMs;
  } else {
    if (r == FirebaseClient::Result::Denied) fb_.invalidate();
    dlogf("[cloud] heartbeat failed: %s\n", fb_.lastError().c_str());
    nextHeartbeatMs_ = millis() + 30000;
    heartbeatDue_ = false;
  }
}
