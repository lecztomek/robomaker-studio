#define DOCTEST_CONFIG_IMPLEMENT_WITH_MAIN
#include <ArduinoJson.h>

#include <fstream>
#include <iterator>
#include <string>
#include <vector>

#include "doctest.h"
#include "firestore_json.h"
#include "robovm.h"

using namespace cloudutil;

static std::string b64(const std::vector<uint8_t>& d) {
  static const char* t = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string o;
  for (size_t i = 0; i < d.size(); i += 3) {
    uint32_t v = d[i] << 16 | (i + 1 < d.size() ? d[i + 1] << 8 : 0) | (i + 2 < d.size() ? d[i + 2] : 0);
    o += t[v >> 18 & 63];
    o += t[v >> 12 & 63];
    o += i + 1 < d.size() ? t[v >> 6 & 63] : '=';
    o += i + 2 < d.size() ? t[v & 63] : '=';
  }
  return o;
}

TEST_CASE("sign up / refresh responses") {
  std::string j = R"({"kind":"identitytoolkit#SignupNewUserResponse","idToken":"ID","refreshToken":"RT","expiresIn":"3600","localId":"UID1"})";
  AuthTokens t;
  REQUIRE(parseSignUp(j.c_str(), j.size(), t));
  CHECK(t.idToken == "ID");
  CHECK(t.refreshToken == "RT");
  CHECK(t.uid == "UID1");
  CHECK(t.expiresInSec == 3600);
  std::string r = R"({"access_token":"x","expires_in":"1800","token_type":"Bearer","refresh_token":"RT2","id_token":"ID2","user_id":"UID1"})";
  REQUIRE(parseRefresh(r.c_str(), r.size(), t));
  CHECK(t.idToken == "ID2");
  CHECK(t.refreshToken == "RT2");
  CHECK(t.expiresInSec == 1800);
  std::string bad = R"({"error":{"message":"X"}})";
  CHECK_FALSE(parseSignUp(bad.c_str(), bad.size(), t));
  CHECK(parseErrorMessage(bad.c_str(), bad.size()) == "X");
}

TEST_CASE("device document") {
  std::string j = R"({"name":"projects/p/databases/(default)/documents/devices/u","fields":{
    "owner":{"stringValue":"own"},"name":{"stringValue":"Robot Ala"},
    "deployRev":{"integerValue":"1734100000123"},
    "pairedAt":{"timestampValue":"2026-01-01T00:00:00Z"}},"createTime":"x","updateTime":"y"})";
  DeviceDoc d;
  REQUIRE(parseDeviceDoc(j.c_str(), j.size(), d));
  CHECK(d.owner == "own");
  CHECK(d.name == "Robot Ala");
  CHECK(d.hasDeployRev);
  CHECK(d.deployRev == 1734100000123LL);
  std::string dbl = R"({"fields":{"owner":{"stringValue":"o"},"deployRev":{"doubleValue":5}}})";
  REQUIRE(parseDeviceDoc(dbl.c_str(), dbl.size(), d));
  CHECK(d.deployRev == 5);
  std::string none = R"({"fields":{"owner":{"stringValue":"o"}}})";
  REQUIRE(parseDeviceDoc(none.c_str(), none.size(), d));
  CHECK_FALSE(d.hasDeployRev);
  CHECK_FALSE(parseDeviceDoc("not json", 8, d));
}

TEST_CASE("deployment document: base64 program decodes and verifies in RoboVM") {
  std::ifstream f(std::string(ROBOVM_VECTORS_DIR) + "/core.rbc", std::ios::binary);
  REQUIRE(f.good());
  std::vector<uint8_t> rbc((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
  std::string j = R"({"fields":{"deployRev":{"integerValue":"1734100000123"},"deployedProject":{"stringValue":"p1"},"deployedTitle":{"stringValue":"Test"},"deployedRevision":{"integerValue":"7"},"panel":{"stringValue":"{\"cols\":12,\"rows\":7,\"widgets\":[]}"},"settings":{"stringValue":"{\"ir\":[]}"},"program":{"stringValue":")" +
                  b64(rbc) + R"("},"other":{"stringValue":"ignored"}}})";
  DeploymentDoc p;
  REQUIRE(parseDeploymentDoc(j.c_str(), j.size(), p) == DeploymentParse::Ok);
  CHECK(p.deployRev == 1734100000123LL);
  CHECK(p.project == "p1");
  CHECK(p.title == "Test");
  CHECK(p.revision == 7);
  CHECK(p.panel == R"({"cols":12,"rows":7,"widgets":[]})");
  CHECK(p.settings == R"({"ir":[]})");
  REQUIRE(p.program == rbc);
  robovm::Program* prog = new robovm::Program;
  const char* err = nullptr;
  CHECK(robovm::loadProgram(p.program.data(), p.program.size(), *prog, &err));
  // Corrupt a byte -> rejected.
  p.program[p.program.size() / 2] ^= 0xFF;
  CHECK_FALSE(robovm::loadProgram(p.program.data(), p.program.size(), *prog, &err));
  delete prog;
}

TEST_CASE("deployment document: empty program / missing panel / bad base64") {
  std::string e = R"({"fields":{"deployedTitle":{"stringValue":"T"},"program":{"stringValue":""}}})";
  DeploymentDoc p;
  REQUIRE(parseDeploymentDoc(e.c_str(), e.size(), p) == DeploymentParse::Ok);
  CHECK(p.program.empty());
  CHECK(p.panel.empty());
  CHECK(p.settings.empty());
  std::string b = R"({"fields":{"program":{"stringValue":"@@@@"}}})";
  CHECK(parseDeploymentDoc(b.c_str(), b.size(), p) == DeploymentParse::BadBase64);
}

TEST_CASE("commit bodies") {
  std::string c = buildPairingCommit("robomaker-studio", "UID", "ABC234");
  JsonDocument d;
  REQUIRE(!deserializeJson(d, c));
  CHECK(std::string(d["writes"][0]["update"]["name"].as<const char*>()) ==
        "projects/robomaker-studio/databases/(default)/documents/pairing/ABC234");
  CHECK(std::string(d["writes"][0]["update"]["fields"]["device"]["stringValue"].as<const char*>()) == "UID");
  CHECK(d["writes"][0]["currentDocument"]["exists"].as<bool>() == false);
  CHECK(std::string(d["writes"][0]["updateTransforms"][0]["setToServerValue"].as<const char*>()) == "REQUEST_TIME");

  std::string h = buildHeartbeatCommit("robomaker-studio", "UID", "0.1.0", 1, "proj1", 9, "192.168.1.23", "RoboMaker-AB12");
  CHECK(h.find("\"localIp\":{\"stringValue\":\"192.168.1.23\"}") != std::string::npos);
  CHECK(h.find("\"apName\"") != std::string::npos);
  JsonDocument e;
  REQUIRE(!deserializeJson(e, h));
  CHECK(std::string(e["writes"][0]["update"]["name"].as<const char*>()) ==
        "projects/robomaker-studio/databases/(default)/documents/devices/UID");
  CHECK(std::string(e["writes"][0]["update"]["fields"]["loadedProject"]["stringValue"].as<const char*>()) == "proj1");
  CHECK(std::string(e["writes"][0]["update"]["fields"]["loadedRevision"]["integerValue"].as<const char*>()) == "9");
  CHECK(e["writes"][0]["updateMask"]["fieldPaths"].size() == 6);
  CHECK(e["writes"][0]["currentDocument"]["exists"].as<bool>() == true);
  CHECK(std::string(e["writes"][0]["updateTransforms"][0]["fieldPath"].as<const char*>()) == "lastSeen");
}
