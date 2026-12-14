#include "firestore_json.h"

#include <ArduinoJson.h>

#include <cstdlib>

#include "b64decode.h"

namespace cloudutil {

namespace {

std::string str(JsonVariantConst v) {
  const char* s = v.as<const char*>();
  return s ? s : "";
}

// Firestore value: {"stringValue": ...}
std::string fieldString(JsonVariantConst fields, const char* key) {
  return str(fields[key]["stringValue"]);
}

// integerValue is a decimal string in REST; accept numbers and doubleValue too.
bool fieldInt(JsonVariantConst fields, const char* key, int64_t& out) {
  JsonVariantConst f = fields[key];
  if (f.isNull()) return false;
  JsonVariantConst iv = f["integerValue"];
  if (iv.is<const char*>()) {
    out = strtoll(iv.as<const char*>(), nullptr, 10);
    return true;
  }
  if (iv.is<int64_t>()) {
    out = iv.as<int64_t>();
    return true;
  }
  JsonVariantConst dv = f["doubleValue"];
  if (dv.is<double>()) {
    out = (int64_t)dv.as<double>();
    return true;
  }
  return false;
}

bool parseTokens(const char* json, size_t len, AuthTokens& out, const char* idK, const char* rtK,
                 const char* uidK, const char* expK) {
  JsonDocument doc;
  if (deserializeJson(doc, json, len)) return false;
  std::string id = str(doc[idK]), rt = str(doc[rtK]);
  if (id.empty()) return false;
  out.idToken = id;
  if (!rt.empty()) out.refreshToken = rt;
  std::string uid = str(doc[uidK]);
  if (!uid.empty()) out.uid = uid;
  out.expiresInSec = (uint32_t)strtoul(str(doc[expK]).c_str(), nullptr, 10);
  if (out.expiresInSec == 0) out.expiresInSec = 3600;
  return true;
}

}  // namespace

bool parseSignUp(const char* json, size_t len, AuthTokens& out) {
  AuthTokens t;
  if (!parseTokens(json, len, t, "idToken", "refreshToken", "localId", "expiresIn")) return false;
  if (t.refreshToken.empty() || t.uid.empty()) return false;
  out = t;
  return true;
}

bool parseRefresh(const char* json, size_t len, AuthTokens& out) {
  return parseTokens(json, len, out, "id_token", "refresh_token", "user_id", "expires_in");
}

bool parseDeviceDoc(const char* json, size_t len, DeviceDoc& out) {
  JsonDocument filter;
  filter["fields"] = true;
  JsonDocument doc;
  if (deserializeJson(doc, json, len, DeserializationOption::Filter(filter))) return false;
  JsonVariantConst f = doc["fields"];
  if (f.isNull()) return false;
  out = DeviceDoc();
  out.owner = fieldString(f, "owner");
  out.name = fieldString(f, "name");
  out.hasDeployRev = fieldInt(f, "deployRev", out.deployRev);
  return true;
}

DeploymentParse parseDeploymentDoc(const char* json, size_t len, DeploymentDoc& out) {
  JsonDocument filter;
  for (const char* k : {"deployRev", "deployedProject", "deployedTitle", "deployedRevision", "program",
                        "panel", "settings"})
    filter["fields"][k] = true;
  JsonDocument doc;
  if (deserializeJson(doc, json, len, DeserializationOption::Filter(filter))) return DeploymentParse::BadJson;
  JsonVariantConst f = doc["fields"];
  if (f.isNull()) return DeploymentParse::BadJson;
  out = DeploymentDoc();
  out.project = fieldString(f, "deployedProject");
  out.title = fieldString(f, "deployedTitle");
  out.panel = fieldString(f, "panel");
  out.settings = fieldString(f, "settings");
  fieldInt(f, "deployRev", out.deployRev);
  fieldInt(f, "deployedRevision", out.revision);
  const char* b64 = f["program"]["stringValue"].as<const char*>();
  if (b64 && *b64) {
    size_t n = strlen(b64);
    out.program.resize(n / 4 * 3 + 3);
    int32_t d = base64Decode(b64, n, out.program.data(), out.program.size());
    if (d < 0) {
      out.program.clear();
      return DeploymentParse::BadBase64;
    }
    out.program.resize((size_t)d);
  }
  return DeploymentParse::Ok;
}

std::string parseErrorMessage(const char* json, size_t len) {
  JsonDocument doc;
  if (deserializeJson(doc, json, len)) return "";
  std::string m = str(doc["error"]["message"]);
  if (m.empty()) m = str(doc["error"]["status"]);
  return m;
}

static std::string docName(const char* projectId, const char* path) {
  return std::string("projects/") + projectId + "/databases/(default)/documents/" + path;
}

std::string buildPairingCommit(const char* projectId, const char* uid, const char* code) {
  JsonDocument doc;
  JsonObject w = doc["writes"].add<JsonObject>();
  JsonObject u = w["update"].to<JsonObject>();
  u["name"] = docName(projectId, (std::string("pairing/") + code).c_str());
  u["fields"]["device"]["stringValue"] = uid;
  w["currentDocument"]["exists"] = false;
  JsonObject t = w["updateTransforms"].add<JsonObject>();
  t["fieldPath"] = "createdAt";
  t["setToServerValue"] = "REQUEST_TIME";
  std::string out;
  serializeJson(doc, out);
  return out;
}

std::string buildHeartbeatCommit(const char* projectId, const char* uid, const char* fw,
                                 int vmVersion, const char* loadedProject, int64_t loadedRevision,
                                 const char* localIp, const char* apName) {
  JsonDocument doc;
  JsonObject w = doc["writes"].add<JsonObject>();
  JsonObject u = w["update"].to<JsonObject>();
  u["name"] = docName(projectId, (std::string("devices/") + uid).c_str());
  JsonObject f = u["fields"].to<JsonObject>();
  f["fw"]["stringValue"] = fw;
  f["vmVersion"]["integerValue"] = std::to_string(vmVersion);
  f["loadedProject"]["stringValue"] = loadedProject ? loadedProject : "";
  f["loadedRevision"]["integerValue"] = std::to_string((long long)loadedRevision);
  f["localIp"]["stringValue"] = localIp ? localIp : "";  // for the panel link / QR on the web
  f["apName"]["stringValue"] = apName ? apName : "";
  JsonArray mask = w["updateMask"]["fieldPaths"].to<JsonArray>();
  mask.add("fw");
  mask.add("vmVersion");
  mask.add("loadedProject");
  mask.add("loadedRevision");
  mask.add("localIp");
  mask.add("apName");
  w["currentDocument"]["exists"] = true;
  JsonObject t = w["updateTransforms"].add<JsonObject>();
  t["fieldPath"] = "lastSeen";
  t["setToServerValue"] = "REQUEST_TIME";
  std::string out;
  serializeJson(doc, out);
  return out;
}

}  // namespace cloudutil
