#include "diagcore.h"

#include <ArduinoJson.h>

namespace diagcore {

std::string hexBytes(const uint8_t* data, size_t len, size_t group) {
  static const char* kHex = "0123456789abcdef";
  std::string s;
  for (size_t i = 0; i < len; i++) {
    if (group && i && i % group == 0) s += ' ';
    s += kHex[data[i] >> 4];
    s += kHex[data[i] & 15];
  }
  return s;
}

std::string propsString(bool r, bool w, bool W, bool n, bool i) {
  std::string s;
  if (r) s += 'r';
  if (w) s += 'w';
  if (W) s += 'W';
  if (n) s += 'n';
  if (i) s += 'i';
  return s;
}

void LogRing::push(const char* line) {
  if (!line) return;
  std::string s(line);
  while (!s.empty() && (s.back() == '\n' || s.back() == '\r')) s.pop_back();
  if (s.empty()) return;
  if (s.size() > kMaxLineLen) s.resize(kMaxLineLen);
  if (cap_ == 0) return;
  if (lines_.size() >= cap_) lines_.pop_front();
  lines_.push_back(std::move(s));
}

static bool parseObject(const char* json, size_t len, JsonDocument& doc, std::string& err) {
  // An empty body counts as {}.
  if (!json || len == 0) json = "{}", len = 2;
  if (deserializeJson(doc, json, len) || !doc.is<JsonObject>()) {
    err = "Nieprawidłowe żądanie";
    return false;
  }
  return true;
}

bool parseMotorReq(const char* json, size_t len, MotorReq& out, std::string& err) {
  JsonDocument doc;
  if (!parseObject(json, len, doc, err)) return false;
  if (!doc["m"].is<int>() || !doc["power"].is<float>()) {
    err = "Brak numeru silnika lub mocy";
    return false;
  }
  int m = doc["m"].as<int>();
  if (m < 0 || m > 2) {
    err = "Nieprawidłowy silnik (0-2)";
    return false;
  }
  float p = doc["power"].as<float>();
  out.motor = m;
  out.power = (int)(p < -100 ? -100 : (p > 100 ? 100 : p));
  int ms = doc["ms"].is<int>() ? doc["ms"].as<int>() : kDefaultTestMs;
  out.ms = ms < 1 ? 1 : (ms > kMaxTestMs ? kMaxTestMs : ms);
  return true;
}

bool parseSoundReq(const char* json, size_t len, SoundReq& out, std::string& err) {
  JsonDocument doc;
  if (!parseObject(json, len, doc, err)) return false;
  if (doc["stop"].is<bool>() && doc["stop"].as<bool>()) {
    out.stop = true;
    return true;
  }
  if (!doc["id"].is<int>()) {
    err = "Brak numeru dźwięku";
    return false;
  }
  int id = doc["id"].as<int>();
  if (id < 0 || id > 127) {
    err = "Nieprawidłowy numer dźwięku (0-127)";
    return false;
  }
  out.stop = false;
  out.id = id;
  return true;
}

bool parseVmAction(const char* json, size_t len, VmAction& out, std::string& err) {
  JsonDocument doc;
  if (!parseObject(json, len, doc, err)) return false;
  std::string a = doc["action"].is<const char*>() ? doc["action"].as<const char*>() : "";
  if (a == "stop") out = VmAction::Stop;
  else if (a == "start") out = VmAction::Start;
  else {
    err = "Nieznana akcja";
    return false;
  }
  return true;
}

std::string okJson() { return "{\"ok\":true}"; }

std::string errorJson(const char* message) {
  JsonDocument doc;
  doc["ok"] = false;
  doc["error"] = message ? message : "";
  std::string out;
  serializeJson(doc, out);
  return out;
}

std::string buildDiagJson(const Snapshot& s) {
  JsonDocument doc;
  doc["fw"] = s.fw;
  doc["uptimeMs"] = s.uptimeMs;
  JsonObject w = doc["wifi"].to<JsonObject>();
  w["ssid"] = s.wifiSsid;
  w["ip"] = s.wifiIp;
  w["rssi"] = s.wifiRssi;
  w["ap"] = s.wifiAp;
  w["apActive"] = s.apActive;
  doc["cloud"] = s.cloud;
  JsonObject r = doc["robot"].to<JsonObject>();
  r["state"] = s.robotState;
  r["name"] = s.robotName;
  r["addr"] = s.robotAddr;
  r["rssi"] = s.robotRssi;
  JsonObject se = doc["sensors"].to<JsonObject>();
  JsonArray ir = se["ir"].to<JsonArray>(), on = se["irOn"].to<JsonArray>(), off = se["irOff"].to<JsonArray>();
  for (int i = 0; i < 2; i++) {
    ir.add(s.haveSensors ? s.irOn[i] - s.irOff[i] : 0);
    on.add(s.irOn[i]);
    off.add(s.irOff[i]);
  }
  se["touch"] = s.touch ? 1 : 0;
  se["ageMs"] = s.haveSensors ? s.ageMs : -1;
  se["packets"] = s.packets;
  JsonObject raw = doc["raw"].to<JsonObject>();
  raw["sensors"] = s.rawSensors;
  raw["motors"] = s.rawMotors;
  doc["vm"] = s.vm;
  JsonObject p = doc["program"].to<JsonObject>();
  p["title"] = s.programTitle;
  p["revision"] = s.programRevision;
  JsonArray cir = doc["calib"]["ir"].to<JsonArray>();
  for (int i = 0; i < 2; i++) {
    JsonObject c = cir.add<JsonObject>();
    c["dark"] = s.calibDark[i];
    c["light"] = s.calibLight[i];
  }
  doc["test"] = s.test;
  JsonArray scan = doc["scan"].to<JsonArray>();
  for (const auto& e : s.scan) {
    JsonObject o = scan.add<JsonObject>();
    o["name"] = e.name;
    o["addr"] = e.addr;
    o["rssi"] = e.rssi;
  }
  JsonArray gatt = doc["gatt"].to<JsonArray>();
  for (const auto& sv : s.gatt) {
    JsonObject o = gatt.add<JsonObject>();
    o["service"] = sv.uuid;
    JsonArray cs = o["chars"].to<JsonArray>();
    for (const auto& c : sv.chars) {
      JsonObject co = cs.add<JsonObject>();
      co["uuid"] = c.uuid;
      co["props"] = c.props;
    }
  }
  JsonArray log = doc["log"].to<JsonArray>();
  for (const auto& l : s.log) log.add(l);
  std::string out;
  serializeJson(doc, out);
  return out;
}

}  // namespace diagcore
