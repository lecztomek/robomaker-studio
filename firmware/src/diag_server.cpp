#include "diag_server.h"

#include <WiFi.h>

#include "config.h"
#include "diag_log.h"
#include "diag_page.h"
#include "diagcore.h"
#include "panelcore.h"

using namespace diagcore;

static const char* kNeedStop = "Najpierw zatrzymaj program";
static const char* kNoRobot = "Robot nie jest połączony";

void DiagServer::begin(WebServer& http, ProgramStore* store, VmRunner* vm, RobotLink* robot, DeviceSync* sync,
                       WifiPortal* portal) {
  store_ = store;
  vm_ = vm;
  robot_ = robot;
  sync_ = sync;
  portal_ = portal;

  // Real routes: matched before the captive-portal onNotFound redirect.
  http.on("/diag", HTTP_GET, [&http]() {
    http.sendHeader("Content-Encoding", "gzip");
    http.sendHeader("Cache-Control", "no-cache");
    http.send_P(200, "text/html; charset=utf-8", (PGM_P)DIAG_PAGE_GZ, DIAG_PAGE_GZ_LEN);
  });
  http.on("/api/diag", HTTP_GET, [this, &http]() {
    http.sendHeader("Cache-Control", "no-store");
    http.send(200, "application/json", diagJson().c_str());
  });
  auto post = [this, &http](const char* path, std::string (DiagServer::*fn)(const std::string&)) {
    http.on(path, HTTP_POST, [this, &http, fn]() {
      std::string r = (this->*fn)(std::string(http.arg("plain").c_str()));
      http.sendHeader("Cache-Control", "no-store");
      http.send(200, "application/json", r.c_str());
    });
  };
  post("/api/diag/vm", &DiagServer::handleVm);
  post("/api/diag/motor", &DiagServer::handleMotor);
  post("/api/diag/sound", &DiagServer::handleSound);
  http.on("/api/diag/stop", HTTP_POST, [this, &http]() {
    http.send(200, "application/json", handleStopAll().c_str());
  });
  http.on("/api/diag/scan", HTTP_POST, [this, &http]() {
    robot_->requestScan();
    http.send(200, "application/json", okJson().c_str());
  });
  http.on("/api/diag/reconnect", HTTP_POST, [this, &http]() {
    robot_->requestReconnect();
    http.send(200, "application/json", okJson().c_str());
  });
}

bool DiagServer::testRunning(uint32_t nowMs) const {
  for (size_t i = 0; i < clementoni::kMotorCount; i++) {
    if (motors_.isRunning(i, nowMs)) return true;
  }
  return false;
}

void DiagServer::flushTest(uint32_t nowMs) {
  clementoni::MotorPacket p;
  if (motors_.poll(nowMs, p)) robot_->writeMotors(p);
}

void DiagServer::loop(uint32_t nowMs) {
  if (!testActive_) return;
  if (vm_->running() || !robot_->connected()) motors_.stopAll();  // the program took over / link lost
  flushTest(nowMs);  // also writes the final brake packet when a run expires
  if (!testRunning(nowMs)) testActive_ = false;
}

std::string DiagServer::handleVm(const std::string& body) {
  VmAction a;
  std::string err;
  if (!parseVmAction(body.data(), body.size(), a, err)) return errorJson(err.c_str());
  if (a == VmAction::Stop) {
    motors_.stopAll();
    vm_->stopProgram();
    dlog("[diag] program stopped");
  } else {
    motors_.stopAll();
    flushTest(millis());
    testActive_ = false;
    vm_->startProgram(millis());
    dlog("[diag] program started");
  }
  return okJson();
}

std::string DiagServer::handleMotor(const std::string& body) {
  MotorReq r;
  std::string err;
  if (!parseMotorReq(body.data(), body.size(), r, err)) return errorJson(err.c_str());
  if (vm_->running()) return errorJson(kNeedStop);
  if (!robot_->connected()) return errorJson(kNoRobot);
  uint32_t now = millis();
  if (r.power == 0) {
    motors_.stop(r.motor);
  } else {
    auto dir = r.power > 0 ? clementoni::Direction::Forward : clementoni::Direction::Backward;
    motors_.run(r.motor, dir, (r.power < 0 ? -r.power : r.power) / 100.0f, now, (uint32_t)r.ms);
  }
  testActive_ = true;
  flushTest(now);
  dlogf("[diag] motor %d power %d for %d ms", r.motor, r.power, r.ms);
  return okJson();
}

std::string DiagServer::handleStopAll() {
  motors_.stopAll();
  vm_->stopMotors();
  clementoni::MotorPacket p;
  if (!motors_.poll(millis(), p)) p = clementoni::encodeMotors({});  // explicit brake
  robot_->writeMotors(p);
  testActive_ = false;
  dlog("[diag] stop all motors");
  return okJson();
}

std::string DiagServer::handleSound(const std::string& body) {
  SoundReq r;
  std::string err;
  if (!parseSoundReq(body.data(), body.size(), r, err)) return errorJson(err.c_str());
  if (vm_->running()) return errorJson(kNeedStop);
  if (!robot_->connected()) return errorJson(kNoRobot);
  uint8_t v = r.stop ? clementoni::kSoundStop : clementoni::encodeSound(r.id, false);
  if (!robot_->writeSound(v)) return errorJson("Robot nie obsługuje dźwięku lub zapis się nie powiódł");
  dlogf("[diag] sound %s", r.stop ? "stop" : "play");
  return okJson();
}

std::string DiagServer::diagJson() {
  uint32_t now = millis();
  Snapshot s;
  s.fw = FW_VERSION;
  s.uptimeMs = now;
  bool sta = portal_->staConnected();
  s.wifiSsid = sta ? WiFi.SSID().c_str() : "";
  s.wifiIp = sta ? WiFi.localIP().toString().c_str() : "";
  s.wifiRssi = sta ? WiFi.RSSI() : 0;
  s.wifiAp = portal_->apName().c_str();
  s.apActive = portal_->apActive();
  s.cloud = CloudStatus::stateName(sync_->status().state);

  RobotLink::Info ri = robot_->info();
  s.robotState = (ri.state == RobotLink::State::Idle && ri.disconnected) ? "disconnected" : RobotLink::stateName(ri.state);
  s.robotName = ri.name;
  s.robotAddr = ri.addr;
  s.robotRssi = ri.rssi;

  RobotLink::Raw raw = robot_->raw();
  clementoni::SensorFrame f;
  s.haveSensors = robot_->connected() && robot_->sensors(f);
  if (s.haveSensors) {
    for (int i = 0; i < 2; i++) {
      s.irOn[i] = f.irOn[i];
      s.irOff[i] = f.irOff[i];
    }
    s.touch = f.touch;
    s.ageMs = (int32_t)(now - raw.sensorsAtMs);
  }
  s.packets = raw.packets;
  if (raw.haveSensors) s.rawSensors = hexBytes(raw.sensors, raw.sensorsLen, 1);
  if (raw.haveMotors) s.rawMotors = hexBytes(raw.motors.data(), raw.motors.size(), 3);

  std::string vm = vm_->loaded() ? vm_->stateName() : "idle";
  s.vm = vm;
  ProgramMeta m = store_->meta();
  if (m.valid) {
    s.programTitle = m.title.c_str();
    s.programRevision = m.revision;
  }
  panelcore::Settings cal;
  std::string st = store_->settingsText();
  if (!st.empty()) panelcore::parseSettings(st.data(), st.size(), cal);
  for (int i = 0; i < 2; i++) {
    s.calibDark[i] = cal.ir[i].dark;
    s.calibLight[i] = cal.ir[i].light;
  }
  s.test = testActive_;
  s.scan = robot_->scanResults();
  s.gatt = robot_->gattDump();
  s.log = dlogLines();
  return buildDiagJson(s);
}
