#include "panelcore.h"

#include <ArduinoJson.h>

#include <cmath>
#include <cstdio>
#include <cstring>

namespace panelcore {

namespace {

bool parseType(const char* s, WType& t) {
  if (!s) return false;
  static const struct {
    const char* n;
    WType t;
  } k[] = {{"button", WType::Button}, {"toggle", WType::Toggle}, {"slider", WType::Slider},
           {"number", WType::Number}, {"lamp", WType::Lamp},     {"display", WType::Display}};
  for (auto& e : k)
    if (!strcmp(s, e.n)) {
      t = e.t;
      return true;
    }
  return false;
}

Bind parseBind(const char* s) {
  if (!s) return Bind::None;
  static const struct {
    const char* n;
    Bind b;
  } k[] = {{"ir0.sees", Bind::Ir0Sees},
           {"ir1.sees", Bind::Ir1Sees},
           {"touch", Bind::Touch},
           {"ir0.brightness", Bind::Ir0Brightness},
           {"ir1.brightness", Bind::Ir1Brightness}};
  for (auto& e : k)
    if (!strcmp(s, e.n)) return e.b;
  return Bind::None;
}

float num(JsonVariantConst v, float def) { return v.is<float>() ? v.as<float>() : def; }

float clampf(float v, float lo, float hi) { return std::fmax(lo, std::fmin(hi, v)); }

float finite(float v) { return std::isfinite(v) ? v : 0.0f; }

void appendNum(std::string& out, float v) {
  char b[24];
  snprintf(b, sizeof b, "%.6g", (double)finite(v));
  out += b;
}

}  // namespace

const Widget* Panel::find(uint8_t id) const {
  for (const auto& w : widgets)
    if (w.id == id) return &w;
  return nullptr;
}

bool parsePanel(const char* json, size_t len, Panel& out) {
  JsonDocument doc;
  if (deserializeJson(doc, json, len)) return false;
  JsonArrayConst arr = doc["widgets"].as<JsonArrayConst>();
  if (arr.isNull()) return false;
  out.widgets.clear();
  std::bitset<kMaxWidgets> seen;
  for (JsonObjectConst o : arr) {
    Widget w;
    if (!parseType(o["type"].as<const char*>(), w.type)) continue;
    int id = o["id"] | -1;
    if (id < 0 || id >= (int)kMaxWidgets || seen[id]) continue;
    seen[id] = true;
    w.id = (uint8_t)id;
    w.bind = parseBind(o["bind"].as<const char*>());
    w.min = num(o["min"], 0);
    w.max = num(o["max"], 100);
    w.value = num(o["value"], 0);
    out.widgets.push_back(w);
  }
  return true;
}

float initialValue(const Widget& w) {
  if (w.type == WType::Slider || w.type == WType::Number)
    return std::fmax(w.min, std::fmin(w.max, w.value));  // Math.max(min, Math.min(max, value))
  return 0;
}

bool parseSettings(const char* json, size_t len, Settings& out) {
  JsonDocument doc;
  if (deserializeJson(doc, json, len) || !doc.is<JsonObject>()) return false;
  Settings s;
  JsonArrayConst ir = doc["ir"].as<JsonArrayConst>();
  for (size_t i = 0; i < 2 && i < ir.size(); i++) {
    s.ir[i].dark = num(ir[i]["dark"], s.ir[i].dark);
    s.ir[i].light = num(ir[i]["light"], s.ir[i].light);
  }
  s.untilTimeoutS = num(doc["untilTimeoutS"], s.untilTimeoutS);
  out = s;
  return true;
}

float boundValue(Bind b, const Settings& s, const SensorInput& in) {
  switch (b) {
    case Bind::Ir0Sees:
    case Bind::Ir1Sees: {
      int i = b == Bind::Ir0Sees ? 0 : 1;
      return in.ir[i] > (s.ir[i].dark + s.ir[i].light) / 2 ? 1.0f : 0.0f;
    }
    case Bind::Ir0Brightness:
    case Bind::Ir1Brightness: {
      int i = b == Bind::Ir0Brightness ? 0 : 1;
      float span = s.ir[i].light - s.ir[i].dark;
      if (span == 0) span = 1;  // JS: (light - dark || 1)
      return std::floor(clampf((in.ir[i] - s.ir[i].dark) * 100.0f / span, 0, 100) + 0.5f);
    }
    case Bind::Touch:
      return in.touch ? 1.0f : 0.0f;
    case Bind::None:
      break;
  }
  return 0;
}

std::string buildStateJson(const Panel& p, const float* values, const Settings& s, const SensorInput& in,
                           const char* vm, bool robot) {
  std::string out = "{\"t\":\"state\",\"values\":{";
  bool first = true;
  for (const auto& w : p.widgets) {
    if (!first) out += ',';
    first = false;
    out += '"';
    out += std::to_string((int)w.id);
    out += "\":";
    bool bound = !w.isInput() && w.bind != Bind::None;
    appendNum(out, bound ? boundValue(w.bind, s, in) : values[w.id]);
  }
  out += "},\"vm\":\"";
  out += vm ? vm : "idle";
  out += "\",\"robot\":";
  out += robot ? "true" : "false";
  out += '}';
  return out;
}

std::string buildPanelApi(const std::string& title, int64_t revision, const std::string& panelJson, int ws) {
  JsonDocument doc;
  doc["title"] = title;
  doc["revision"] = revision;
  JsonDocument probe;
  if (!panelJson.empty() && !deserializeJson(probe, panelJson))
    doc["panel"] = serialized(panelJson.c_str(), panelJson.size());
  else
    doc["panel"] = nullptr;
  doc["ws"] = ws;
  std::string out;
  serializeJson(doc, out);
  return out;
}

bool parseIn(const char* json, size_t len, InMessage& out) {
  JsonDocument doc;
  if (deserializeJson(doc, json, len)) return false;
  const char* t = doc["t"].as<const char*>();
  if (!t || strcmp(t, "in")) return false;
  int id = doc["id"] | -1;
  if (id < 0 || id >= (int)kMaxWidgets || !doc["v"].is<float>()) return false;
  out.id = (uint8_t)id;
  out.v = finite(doc["v"].as<float>());
  return true;
}

void ButtonTracker::set(size_t client, uint8_t id, bool held) {
  if (client < kClients) held_[client][id] = held;
}

bool ButtonTracker::held(size_t client, uint8_t id) const { return client < kClients && held_[client][id]; }

bool ButtonTracker::holdsAny(size_t client) const { return client < kClients && held_[client].any(); }

std::vector<uint8_t> ButtonTracker::releaseAll(size_t client) {
  std::vector<uint8_t> ids;
  if (client >= kClients) return ids;
  for (size_t i = 0; i < kMaxWidgets; i++)
    if (held_[client][i]) ids.push_back((uint8_t)i);
  held_[client].reset();
  return ids;
}

bool ButtonTracker::heldByOther(size_t client, uint8_t id) const {
  for (size_t c = 0; c < kClients; c++)
    if (c != client && held_[c][id]) return true;
  return false;
}

}  // namespace panelcore
