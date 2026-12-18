#include "panel_server.h"

#include "diag_log.h"

#include "panel_page.h"

void PanelServer::begin(WebServer& http, ProgramStore* store, VmRunner* vm, RobotLink* robot) {
  store_ = store;
  vm_ = vm;
  robot_ = robot;
  reloadModel();

  // Real routes: they are matched before the captive-portal onNotFound redirect, so
  // http://192.168.4.1/panel works for phones on the robot's own access point.
  http.on("/panel", HTTP_GET, [&http]() {
    http.sendHeader("Content-Encoding", "gzip");
    http.sendHeader("Cache-Control", "no-cache");
    http.send_P(200, "text/html; charset=utf-8", (PGM_P)PANEL_PAGE_GZ, PANEL_PAGE_GZ_LEN);
  });
  http.on("/api/panel", HTTP_GET, [this, &http]() {
    ProgramMeta m = store_->meta();
    std::string body = panelcore::buildPanelApi(m.valid ? m.title.c_str() : "", m.valid ? m.revision : 0,
                                                store_->panelText(), kWsPort);
    http.sendHeader("Cache-Control", "no-store");
    http.send(200, "application/json", body.c_str());
  });

  ws_.onEvent([this](uint8_t num, WStype_t type, uint8_t* payload, size_t length) {
    onEvent(num, type, payload, length);
  });
  ws_.enableHeartbeat(15000, 3000, 2);  // drop dead phones -> their buttons are released
  ws_.begin();
}

bool PanelServer::hasPanel() {
  if (modelVersion_ != store_->version()) reloadModel();
  return !panel_.widgets.empty();
}

void PanelServer::reloadModel() {
  modelVersion_ = store_->version();
  panel_ = panelcore::Panel();
  settings_ = panelcore::Settings();
  std::string p = store_->panelText(), s = store_->settingsText();
  if (!p.empty() && !panelcore::parsePanel(p.data(), p.size(), panel_)) panel_ = panelcore::Panel();
  if (!s.empty()) panelcore::parseSettings(s.data(), s.size(), settings_);
}

std::string PanelServer::stateJson() {
  panelcore::SensorInput in;
  clementoni::SensorFrame f;
  if (robot_->sensors(f)) {
    in.have = true;
    in.ir[0] = (float)f.irIntensity(0);
    in.ir[1] = (float)f.irIntensity(1);
    in.touch = f.touch;
  }
  const char* vm = vm_->loaded() ? vm_->stateName() : "idle";
  return panelcore::buildStateJson(panel_, vm_->panelValues(), settings_, in, vm, robot_->connected());
}

void PanelServer::releaseClient(uint8_t num) {
  for (uint8_t id : buttons_.releaseAll(num)) {
    if (buttons_.heldByOther(num, id)) continue;  // another phone still holds it
    vm_->panelInput(id, 0);
  }
}

void PanelServer::handleInput(uint8_t num, const panelcore::InMessage& m) {
  const panelcore::Widget* w = panel_.find(m.id);
  if (!w || !w->isInput()) {
    dlogf("[panel] input #%u ignored: %s\n", m.id, w ? "not an input" : "no such widget in the loaded panel");
    return;
  }
  float v = m.v;
  if (w->type == panelcore::WType::Button || w->type == panelcore::WType::Toggle) v = v != 0 ? 1.0f : 0.0f;
  if (w->type == panelcore::WType::Button) buttons_.set(num, m.id, v != 0);
  if (w->type == panelcore::WType::Button || w->type == panelcore::WType::Toggle)
    dlogf("[panel] client %u: #%u = %g (program %s)\n", num, m.id, v, vm_->stateName());  // sliders would flood the log
  vm_->panelInput(m.id, v);
}

void PanelServer::onEvent(uint8_t num, WStype_t type, uint8_t* payload, size_t length) {
  if (num < panelcore::ButtonTracker::kClients) lastMsgMs_[num] = millis();
  switch (type) {
    case WStype_CONNECTED: {
      std::string s = stateJson();
      ws_.sendTXT(num, s.c_str(), s.size());
      break;
    }
    case WStype_DISCONNECTED:
      releaseClient(num);
      break;
    case WStype_TEXT: {
      panelcore::InMessage m;
      if (panelcore::parseIn((const char*)payload, length, m)) handleInput(num, m);
      break;
    }
    default:
      break;
  }
}

void PanelServer::loop(uint32_t now) {
  ws_.loop();
  // Safety: release buttons of a client that went silent (no heartbeat).
  for (uint8_t c = 0; c < panelcore::ButtonTracker::kClients; c++) {
    // Signed: lastMsgMs_ is stamped inside ws_.loop(), i.e. after `now` was taken, so the
    // difference can be slightly negative – unsigned it wrapped and released every press at once.
    if (buttons_.holdsAny(c) && (int32_t)(now - lastMsgMs_[c]) > (int32_t)kSilentReleaseMs) {
      dlogf("[panel] client %u silent, releasing its buttons\n", c);
      releaseClient(c);
    }
  }
  if (modelVersion_ != store_->version()) {
    // New deployment: whoever held a button is no longer holding a widget of the new panel.
    for (uint8_t c = 0; c < panelcore::ButtonTracker::kClients; c++) buttons_.releaseAll(c);
    reloadModel();
  }
  if (ws_.connectedClients() == 0) {
    lastState_.clear();
    return;
  }
  if (now - lastPushMs_ < kMinPushIntervalMs) return;  // <= 10 Hz
  lastPushMs_ = now;
  std::string s = stateJson();
  if (s == lastState_) return;
  lastState_ = s;
  ws_.broadcastTXT(s.c_str(), s.size());
}
