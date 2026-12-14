#define DOCTEST_CONFIG_IMPLEMENT_WITH_MAIN
#include "diagcore.h"

#include <ArduinoJson.h>

#include "doctest.h"

using namespace diagcore;

TEST_CASE("hexBytes") {
  uint8_t d[] = {0x01, 0xd6, 0x00, 0x78, 0x00, 0x26};
  CHECK(hexBytes(d, 6) == "01d600780026");
  CHECK(hexBytes(d, 6, 3) == "01d600 780026");
  CHECK(hexBytes(d, 5, 2) == "01d6 0078 00");
  CHECK(hexBytes(d, 0) == "");
}

TEST_CASE("propsString") {
  CHECK(propsString(true, true, false, true, false) == "rwn");
  CHECK(propsString(false, false, true, false, true) == "Wi");
  CHECK(propsString(false, false, false, false, false) == "");
}

TEST_CASE("LogRing keeps the last lines and strips newlines") {
  LogRing r(3);
  r.push("a\n");
  r.push("");
  r.push("\r\n");
  r.push("b");
  r.push("c");
  r.push("d");
  auto l = r.lines();
  REQUIRE(l.size() == 3);
  CHECK(l[0] == "b");
  CHECK(l[2] == "d");
  r.push(std::string(500, 'x').c_str());
  CHECK(r.lines().back().size() == LogRing::kMaxLineLen);
}

static bool motor(const char* j, MotorReq& m, std::string& e) { return parseMotorReq(j, strlen(j), m, e); }

TEST_CASE("parseMotorReq clamps and validates") {
  MotorReq m;
  std::string e;
  CHECK(motor("{\"m\":1,\"power\":50,\"ms\":1000}", m, e));
  CHECK(m.motor == 1);
  CHECK(m.power == 50);
  CHECK(m.ms == 1000);
  CHECK(motor("{\"m\":2,\"power\":-250,\"ms\":99999}", m, e));
  CHECK(m.power == -100);
  CHECK(m.ms == kMaxTestMs);
  CHECK(motor("{\"m\":0,\"power\":10,\"ms\":-5}", m, e));
  CHECK(m.ms == 1);
  CHECK(motor("{\"m\":0,\"power\":10}", m, e));
  CHECK(m.ms == kDefaultTestMs);
  CHECK_FALSE(motor("{\"m\":3,\"power\":10}", m, e));
  CHECK_FALSE(motor("{\"m\":-1,\"power\":10}", m, e));
  CHECK_FALSE(motor("{\"power\":10}", m, e));
  CHECK_FALSE(motor("{\"m\":0}", m, e));
  CHECK_FALSE(motor("nonsense", m, e));
  CHECK_FALSE(motor("[1]", m, e));
}

TEST_CASE("parseSoundReq and parseVmAction") {
  SoundReq s;
  VmAction a;
  std::string e;
  CHECK(parseSoundReq("{\"id\":5}", 8, s, e));
  CHECK(!s.stop);
  CHECK(s.id == 5);
  CHECK(parseSoundReq("{\"stop\":true}", 13, s, e));
  CHECK(s.stop);
  CHECK_FALSE(parseSoundReq("{\"id\":128}", 10, s, e));
  CHECK_FALSE(parseSoundReq("{\"id\":-1}", 9, s, e));
  CHECK_FALSE(parseSoundReq("{}", 2, s, e));
  CHECK(parseVmAction("{\"action\":\"stop\"}", 17, a, e));
  CHECK(a == VmAction::Stop);
  CHECK(parseVmAction("{\"action\":\"start\"}", 18, a, e));
  CHECK(a == VmAction::Start);
  CHECK_FALSE(parseVmAction("{\"action\":\"x\"}", 14, a, e));
  CHECK_FALSE(parseVmAction("", 0, a, e));
}

TEST_CASE("okJson / errorJson") {
  CHECK(okJson() == "{\"ok\":true}");
  CHECK(errorJson("Najpierw zatrzymaj program") == "{\"ok\":false,\"error\":\"Najpierw zatrzymaj program\"}");
  CHECK(errorJson("a\"b") == "{\"ok\":false,\"error\":\"a\\\"b\"}");
}

TEST_CASE("buildDiagJson has the documented shape") {
  Snapshot s;
  s.fw = "0.1.0";
  s.cloud = "paired";
  s.robotState = "connected";
  s.haveSensors = true;
  s.irOn[0] = 470;
  s.irOff[0] = 38;
  s.ageMs = 40;
  s.touch = true;
  s.vm = "running";
  s.programTitle = "Samochód RC";
  s.programRevision = 5;
  s.scan.push_back({"EVRobot2", "aa:bb", -55});
  s.gatt.push_back({"svc", {{"chr", "rwn"}}});
  s.log = {"[ble] connected"};
  JsonDocument d;
  REQUIRE(!deserializeJson(d, buildDiagJson(s)));
  CHECK(d["sensors"]["ir"][0].as<int>() == 432);
  CHECK(d["sensors"]["irOn"][0].as<int>() == 470);
  CHECK(d["sensors"]["touch"].as<int>() == 1);
  CHECK(d["sensors"]["ageMs"].as<int>() == 40);
  CHECK(d["program"]["revision"].as<int>() == 5);
  CHECK(d["calib"]["ir"][1]["light"].as<int>() == 600);
  CHECK(d["gatt"][0]["chars"][0]["props"].as<std::string>() == "rwn");
  CHECK(d["scan"][0]["rssi"].as<int>() == -55);
  CHECK(d["log"][0].as<std::string>() == "[ble] connected");
  CHECK(d["test"].as<bool>() == false);
  s.haveSensors = false;
  JsonDocument d2;
  REQUIRE(!deserializeJson(d2, buildDiagJson(s)));
  CHECK(d2["sensors"]["ageMs"].as<int>() == -1);
  CHECK(d2["sensors"]["ir"][0].as<int>() == 0);
}
