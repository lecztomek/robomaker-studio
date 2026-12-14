#include "status_report.h"

#include <ArduinoJson.h>
#include <WiFi.h>

#include "config.h"
#include "device_sync.h"
#include "panel_server.h"
#include "program_store.h"
#include "robot_link.h"
#include "vm_runner.h"
#include "wifi_portal.h"

extern SettingsStore Settings;
extern ProgramStore Programs;
extern RobotLink Robot;
extern VmRunner Vm;
extern DeviceSync Sync;
extern WifiPortal Portal;
extern PanelServer Panel;

String buildStatusJson() {
  JsonDocument doc;
  doc["fw"] = FW_VERSION;
  doc["mac"] = WiFi.macAddress();
  doc["uptime"] = millis() / 1000;

  JsonObject w = doc["wifi"].to<JsonObject>();
  bool c = Portal.staConnected();
  w["connected"] = c;
  w["ssid"] = c ? WiFi.SSID() : Settings.wifiSsid();
  w["ip"] = c ? WiFi.localIP().toString() : String("");
  w["rssi"] = c ? WiFi.RSSI() : 0;
  w["ap"] = Portal.apActive();
  w["apName"] = Portal.apName();

  CloudStatus cs = Sync.status();
  JsonObject cl = doc["cloud"].to<JsonObject>();
  cl["state"] = CloudStatus::stateName(cs.state);
  cl["code"] = cs.pairCode;
  cl["name"] = cs.deviceName;
  cl["error"] = cs.error;
  cl["notice"] = cs.notice;

  ProgramMeta m = Programs.meta();
  JsonObject p = doc["project"].to<JsonObject>();
  p["loaded"] = m.valid;
  p["hasPanel"] = Panel.hasPanel();
  p["id"] = m.projectId;
  p["title"] = m.title;
  p["revision"] = (int64_t)m.revision;
  p["size"] = m.size;
  p["downloadedAt"] = m.downloadedAt;

  JsonObject v = doc["vm"].to<JsonObject>();
  v["state"] = Vm.stateName();
  v["error"] = Vm.errorName();

  doc["robot"]["state"] = RobotLink::stateName(Robot.state());
  Vm.panelToJson(doc["panel"].to<JsonObject>());

  String out;
  serializeJson(doc, out);
  return out;
}
