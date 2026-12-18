#include "vm_runner.h"
#include "config.h"

#include "diag_log.h"

#include "panelcore.h"

using robovm::Native;

void VmRunner::begin(RobotLink* link, ProgramStore* store) {
  link_ = link;
  store_ = store;
  reload(millis());  // cached program runs even when offline
}

void VmRunner::unload() {
  if (vm_) {
    vm_->stop();  // -> onStop() -> motors stop
    delete vm_;
    vm_ = nullptr;
  }
  motors_.stopAll();
  flushMotors(millis());
  delete program_;
  program_ = nullptr;
  free(buf_);
  buf_ = nullptr;
}

void VmRunner::reload(uint32_t nowMs, bool waitForRobot) {
  unload();
  waitRobot_ = false;
  panelSet_.reset();
  for (auto& v : panel_) v = 0;
  {
    // Panel values start from each widget's initial value on every (re)start.
    std::string pj = store_->panelText();
    panelcore::Panel pn;
    if (!pj.empty() && panelcore::parsePanel(pj.data(), pj.size(), pn)) {
      for (const auto& w : pn.widgets) {
        panel_[w.id] = panelcore::initialValue(w);
        panelSet_[w.id] = true;
      }
    }
  }
  size_t len = 0;
  buf_ = store_->read(len);
  if (!buf_) {
    dlog("[vm] no program");
    return;
  }
  program_ = new robovm::Program();
  const char* err = nullptr;
  if (!ProgramStore::decode(buf_, len, *program_, &err)) {
    dlogf("[vm] stored program rejected: %s\n", err ? err : "?");
    delete program_;
    program_ = nullptr;
    free(buf_);
    buf_ = nullptr;
    return;
  }
  vm_ = new robovm::VM(*program_, *this, esp_random());
  if (waitForRobot && !link_->connected()) {
    waitRobot_ = true;
    dlogf("[vm] loaded (%u bytes), starts when the robot connects\n", (unsigned)len);
    return;
  }
  vm_->start(nowMs);
  dlogf("[vm] started (%u bytes)\n", (unsigned)len);
}

void VmRunner::flushMotors(uint32_t nowMs) {
  clementoni::MotorPacket p;
  if (motors_.poll(nowMs, p)) link_->writeMotors(p);
}

void VmRunner::loop(uint32_t nowMs) {
  nowMs_ = nowMs;
  if (store_->consumeChanged()) {
    dlog("[vm] program changed, reloading");
    reload(nowMs);
  }
  bool connected = link_->connected();
  if (waitRobot_ && vm_ && connected) {
    waitRobot_ = false;
    vm_->start(nowMs);
    dlog("[vm] robot connected, program started");
  }
  if (wasConnected_ && !connected) {
    motors_.stopAll();  // nothing moves on its own when the link comes back; the program keeps running
    dlog("[vm] robot disconnected, motors stopped");
  }
  wasConnected_ = connected;
  // 100 Hz is plenty for a toy robot; ticking every loop pass (~1 kHz) only burns CPU on
  // programs whose loops have no wait.
  if (vm_ && !waitRobot_ && nowMs - lastTickMs_ >= kVmTickMs) {
    lastTickMs_ = nowMs;
    vm_->tick(nowMs);
  }
  flushMotors(nowMs);
}

float VmRunner::call(Native id, const float* a, uint8_t argc) {
  (void)argc;
  switch (id) {
    case Native::MotorRun:
    case Native::MotorRunFor: {
      int m = (int)a[0];
      if (m < 0 || m >= (int)clementoni::kMotorCount) return 0;
      float p = a[1] < -100 ? -100 : (a[1] > 100 ? 100 : a[1]);
      if (p == 0) {
        motors_.stop(m);
        return 0;
      }
      clementoni::Direction d = p > 0 ? clementoni::Direction::Forward : clementoni::Direction::Backward;
      float mag = (p < 0 ? -p : p) / 100.0f;
      if (id == Native::MotorRun) {
        motors_.run(m, d, mag, nowMs_);
      } else if (a[2] >= 1) {
        motors_.run(m, d, mag, nowMs_, (uint32_t)a[2]);
      } else {
        motors_.stop(m);
      }
      return 0;
    }
    case Native::MotorStop:
      motors_.stop((size_t)a[0]);
      return 0;
    case Native::MotorStopAll:
      motors_.stopAll();
      return 0;
    case Native::IrIntensity:
    case Native::IrRaw:
    case Native::IrAmbient: {
      int s = (int)a[0];
      clementoni::SensorFrame f;
      if (s < 0 || s >= (int)clementoni::kIrSensorCount || !link_->sensors(f)) return 0;
      if (id == Native::IrIntensity) return (float)f.irIntensity(s);
      return (float)(id == Native::IrRaw ? f.irOn[s] : f.irOff[s]);
    }
    case Native::TouchPressed: {
      clementoni::SensorFrame f;
      return (link_->sensors(f) && f.touch) ? 1.0f : 0.0f;
    }
    case Native::SoundPlay:
      link_->writeSound(clementoni::encodeSound((int)a[1], a[2] != 0));
      return 0;
    case Native::SoundStop:
      link_->writeSound(clementoni::kSoundStop);
      return 0;
    case Native::PanelSet: {
      int w = (int)a[0];
      if (w >= 0 && w < (int)kPanelSlots) {
        panel_[w] = a[1];
        panelSet_[w] = true;
      }
      return 0;
    }
    case Native::PanelGet: {
      int w = (int)a[0];
      return (w >= 0 && w < (int)kPanelSlots) ? panel_[w] : 0.0f;
    }
    case Native::LogValue:
      dlogf("[vm] %g\n", a[0]);
      return 0;
    case Native::LogText: {
      int i = (int)a[0];
      if (program_ && i >= 0 && i < program_->nStrings) {
        const robovm::StringRef& s = program_->strings[i];
        dlogf("[vm] %.*s\n", (int)s.len, (const char*)s.data);
      }
      return 0;
    }
    default:
      return 0;
  }
}

void VmRunner::onStop() {
  motors_.stopAll();
  flushMotors(nowMs_);
}

const char* VmRunner::stateName() const {
  if (vm_ && waitRobot_) return "waiting";
  return vm_ ? robovm::stateName(vm_->state()) : "none";
}
const char* VmRunner::errorName() const { return vm_ ? robovm::errorName(vm_->error()) : "-"; }

void VmRunner::panelToJson(JsonObject out) const {
  for (size_t i = 0; i < kPanelSlots; i++) {
    if (panelSet_[i]) out[String(i)] = panel_[i];
  }
}

void VmRunner::panelInput(uint8_t id, float value) {
  panel_[id] = value;
  panelSet_[id] = true;
  if (vm_ && !waitRobot_) vm_->emit(robovm::Event::Panel, id, value);
}

void VmRunner::stopProgram() {
  if (waitRobot_ && vm_) vm_->start(millis());  // never ticked: no block runs, it only becomes "stopped"
  waitRobot_ = false;
  if (vm_) vm_->stop();  // -> onStop() -> motors stop
}

void VmRunner::stopMotors() {
  motors_.stopAll();
  flushMotors(millis());
}
