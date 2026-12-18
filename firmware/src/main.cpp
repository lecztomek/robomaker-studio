// RoboMaker robot firmware: WiFi + cloud sync + RoboVM + BLE link to the controller.
#include <Arduino.h>

#include "config.h"
#include "device_sync.h"
#include "diag_server.h"
#include "panel_server.h"
#include "program_store.h"
#include "robot_link.h"
#include "settings_store.h"
#include "status_led.h"
#include "vm_runner.h"
#include "wifi_portal.h"

SettingsStore Settings;
ProgramStore Programs;
RobotLink Robot;
VmRunner Vm;
DeviceSync Sync;
PanelServer Panel;
DiagServer Diag;
WifiPortal Portal;
static StatusLed Led;

static uint32_t bootPressedAt = 0;
static bool bootHandled = false;

static void updateLed() {
  using S = CloudStatus::State;
  CloudStatus cs = Sync.status();
  const uint8_t L = led::kLevel;
  if (Portal.apActive() && !Portal.staConnected()) {
    Led.set(0, 0, L, LedPattern::Blink);  // portal / no WiFi
  } else if (cs.state == S::Unpaired) {
    Led.set(L, L * 2 / 3, 0, LedPattern::Solid);  // yellow: pairing code shown
  } else if (cs.state == S::Error || Vm.hasError()) {
    Led.set(L, 0, 0, LedPattern::Solid);  // red
  } else if (Vm.loaded() && !Robot.connected()) {
    Led.set(L * 2 / 3, 0, L, LedPattern::SlowBlink);  // purple: robot missing
  } else if (cs.state == S::Paired && Vm.running()) {
    Led.set(0, L, 0, LedPattern::Solid);  // green
  } else if (Vm.running()) {
    Led.set(0, L / 3, 0, LedPattern::Solid);  // dim green: running offline
  } else {
    Led.set(0, L / 2, L / 2, LedPattern::Solid);  // cyan: idle
  }
}

static void checkBootButton(uint32_t now) {
  if (digitalRead(kBootPin) == LOW) {
    if (bootPressedAt == 0) bootPressedAt = now;
    if (!bootHandled && now - bootPressedAt >= kForgetWifiHoldMs) {
      bootHandled = true;
      Serial.println("[main] BOOT long press: forget WiFi");
      Portal.forgetWifi();
    }
  } else {
    bootPressedAt = 0;
    bootHandled = false;
  }
}

void setup() {
  setCpuFrequencyMhz(160);  // plenty for the VM and the web server; runs cooler than 240 MHz
  Serial.begin(115200);
  delay(300);
  Serial.printf("\n[main] RoboMaker firmware %s\n", FW_VERSION);
  pinMode(kBootPin, INPUT_PULLUP);
  Led.begin();
  Led.set(led::kLevel, led::kLevel, led::kLevel, LedPattern::Solid);
  Led.update(millis());

  Settings.begin();
  Programs.begin();
  Robot.begin();
  Vm.begin(&Robot, &Programs);  // cached program runs even without WiFi
  Portal.begin(&Settings);
  Panel.begin(Portal.web(), &Programs, &Vm, &Robot);
  Diag.begin(Portal.web(), &Programs, &Vm, &Robot, &Sync, &Portal);
  Sync.begin(&Settings, &Programs);
}

void loop() {
  uint32_t now = millis();
  Portal.loop(now);
  Vm.loop(now);
  Panel.loop(now);
  Diag.loop(now);
  checkBootButton(now);
  updateLed();
  Led.update(now);
  delay(1);
}
