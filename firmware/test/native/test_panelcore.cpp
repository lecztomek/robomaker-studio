#define DOCTEST_CONFIG_IMPLEMENT_WITH_MAIN
#include <ArduinoJson.h>

#include <cmath>

#include "doctest.h"
#include "panelcore.h"

using namespace panelcore;

static const char* kPanel = R"({"cols":12,"rows":7,"widgets":[
 {"id":0,"type":"button","label":"A","x":0,"y":0,"w":2,"h":2,"key":"ArrowUp"},
 {"id":1,"type":"toggle","label":"T","x":2,"y":0,"w":3,"h":1},
 {"id":5,"type":"slider","label":"S","x":0,"y":2,"w":4,"h":1,"min":10,"max":80,"value":200},
 {"id":6,"type":"number","label":"N","x":0,"y":3,"w":3,"h":1},
 {"id":7,"type":"lamp","label":"L","x":0,"y":4,"w":2,"h":1,"bind":"ir0.sees"},
 {"id":8,"type":"display","label":"D","x":0,"y":5,"w":3,"h":1,"bind":"ir1.brightness"},
 {"id":9,"type":"lamp","label":"P","x":5,"y":5,"w":2,"h":1,"bind":""},
 {"id":10,"type":"lamp","label":"touch","x":5,"y":4,"w":2,"h":1,"bind":"touch"},
 {"id":5,"type":"button","x":0,"y":0,"w":1,"h":1},
 {"id":11,"type":"weird"},{"id":300,"type":"button"}]})";

static Panel panel() {
  Panel p;
  REQUIRE(parsePanel(kPanel, strlen(kPanel), p));
  return p;
}

TEST_CASE("panel parsing and initial values") {
  Panel p = panel();
  REQUIRE(p.widgets.size() == 8);  // duplicate id, unknown type and id>255 skipped
  CHECK(p.find(5)->type == WType::Slider);  // first definition wins
  CHECK(initialValue(*p.find(0)) == 0);
  CHECK(initialValue(*p.find(1)) == 0);
  CHECK(initialValue(*p.find(5)) == 80);   // clamp(200, 10, 80)
  CHECK(initialValue(*p.find(6)) == 0);    // number default: clamp(0, 0, 100)
  CHECK(initialValue(*p.find(7)) == 0);
  CHECK(p.find(7)->bind == Bind::Ir0Sees);
  CHECK(p.find(9)->bind == Bind::None);
  CHECK(p.find(8)->isInput() == false);
  CHECK(p.find(0)->isInput());
  Panel bad;
  CHECK_FALSE(parsePanel("nope", 4, bad));
  CHECK_FALSE(parsePanel("{}", 2, bad));
}

TEST_CASE("settings parsing") {
  Settings s;
  const char* j = R"({"ir":[{"dark":100,"light":300},{"dark":0,"light":1000}],"untilTimeoutS":9})";
  REQUIRE(parseSettings(j, strlen(j), s));
  CHECK(s.ir[0].dark == 100);
  CHECK(s.ir[1].light == 1000);
  CHECK(s.untilTimeoutS == 9);
  Settings d;
  REQUIRE(parseSettings("{}", 2, d));
  CHECK(d.ir[0].dark == 50);
  CHECK(d.ir[1].light == 600);
  CHECK(d.untilTimeoutS == 5);
  CHECK_FALSE(parseSettings("[1]", 3, d));
  CHECK_FALSE(parseSettings("x", 1, d));
}

TEST_CASE("bound outputs mirror outputValue() of main.ts") {
  Settings s;  // dark 50, light 600 -> threshold 325
  SensorInput in;
  in.ir[0] = 325;
  CHECK(boundValue(Bind::Ir0Sees, s, in) == 0);  // strictly greater
  in.ir[0] = 326;
  CHECK(boundValue(Bind::Ir0Sees, s, in) == 1);
  in.ir[1] = 50;
  CHECK(boundValue(Bind::Ir1Brightness, s, in) == 0);
  in.ir[1] = 600;
  CHECK(boundValue(Bind::Ir1Brightness, s, in) == 100);
  in.ir[1] = 325;
  CHECK(boundValue(Bind::Ir1Brightness, s, in) == 50);  // 275*100/550
  in.ir[1] = 10000;
  CHECK(boundValue(Bind::Ir1Brightness, s, in) == 100);
  in.ir[1] = -20;
  CHECK(boundValue(Bind::Ir1Brightness, s, in) == 0);
  in.ir[1] = 100;  // 50*100/550 = 9.09 -> 9
  CHECK(boundValue(Bind::Ir1Brightness, s, in) == 9);
  in.ir[1] = 111;  // 61*100/550 = 11.09
  CHECK(boundValue(Bind::Ir1Brightness, s, in) == 11);
  s.ir[1] = {200, 200};  // light == dark: divisor falls back to 1
  in.ir[1] = 250;
  CHECK(boundValue(Bind::Ir1Brightness, s, in) == 100);
  CHECK(boundValue(Bind::Touch, s, in) == 0);
  in.touch = true;
  CHECK(boundValue(Bind::Touch, s, in) == 1);
}

TEST_CASE("state JSON") {
  Panel p = panel();
  Settings s;
  SensorInput in;
  in.have = true;
  in.ir[0] = 400;
  in.ir[1] = 325;
  in.touch = true;
  float values[kMaxWidgets] = {};
  values[0] = 1;
  values[5] = 60;
  values[6] = NAN;
  values[7] = 1;  // bound output ignores the VM value
  values[9] = 3.5f;
  std::string j = buildStateJson(p, values, s, in, "running", true);
  JsonDocument d;
  REQUIRE(!deserializeJson(d, j));
  CHECK(std::string(d["t"].as<const char*>()) == "state");
  CHECK(std::string(d["vm"].as<const char*>()) == "running");
  CHECK(d["robot"].as<bool>() == true);
  JsonObject v = d["values"];
  CHECK(v.size() == 8);
  CHECK(v["0"].as<float>() == 1);
  CHECK(v["1"].as<float>() == 0);
  CHECK(v["5"].as<float>() == 60);
  CHECK(v["6"].as<float>() == 0);   // NaN -> 0
  CHECK(v["7"].as<float>() == 1);   // ir0 400 > 325
  CHECK(v["8"].as<float>() == 50);  // ir1 brightness
  CHECK(v["9"].as<float>() == 3.5f);  // unbound output: program value
  CHECK(v["10"].as<float>() == 1);  // touch
  // Identical input -> identical text (used for change detection).
  CHECK(buildStateJson(p, values, s, in, "running", true) == j);
  in.touch = false;
  CHECK(buildStateJson(p, values, s, in, "running", true) != j);
  Panel empty;
  CHECK(buildStateJson(empty, values, s, in, nullptr, false) == R"({"t":"state","values":{},"vm":"idle","robot":false})");
}

TEST_CASE("panel API body") {
  std::string pj = R"({"cols":12,"rows":7,"widgets":[]})";
  std::string j = buildPanelApi("Mój \"robot\"", 5, pj, 81);
  JsonDocument d;
  REQUIRE(!deserializeJson(d, j));
  CHECK(std::string(d["title"].as<const char*>()) == "Mój \"robot\"");
  CHECK(d["revision"].as<int>() == 5);
  CHECK(d["panel"]["cols"].as<int>() == 12);
  CHECK(d["ws"].as<int>() == 81);
  JsonDocument n;
  REQUIRE(!deserializeJson(n, buildPanelApi("", 0, "", 81)));
  CHECK(n["panel"].isNull());
  REQUIRE(!deserializeJson(n, buildPanelApi("x", 1, "{broken", 81)));
  CHECK(n["panel"].isNull());
}

TEST_CASE("input messages") {
  InMessage m;
  const char* a = R"({"t":"in","id":5,"v":42.5})";
  REQUIRE(parseIn(a, strlen(a), m));
  CHECK(m.id == 5);
  CHECK(m.v == 42.5f);
  const char* b = R"({"t":"in","id":0,"v":1})";
  REQUIRE(parseIn(b, strlen(b), m));
  CHECK(m.v == 1);
  for (const char* bad : {R"({"t":"state"})", R"({"t":"in","id":256,"v":1})", R"({"t":"in","id":-1,"v":1})",
                          R"({"t":"in","id":1})", R"({"t":"in","id":1,"v":"x"})", "garbage"})
    CHECK_FALSE(parseIn(bad, strlen(bad), m));
}

TEST_CASE("button tracker releases what a client holds") {
  ButtonTracker t;
  t.set(0, 3, true);
  t.set(0, 200, true);
  t.set(1, 3, true);
  t.set(1, 4, true);
  CHECK(t.held(0, 3));
  CHECK(t.heldByOther(0, 3));
  CHECK_FALSE(t.heldByOther(0, 200));
  t.set(1, 3, false);
  CHECK_FALSE(t.heldByOther(0, 3));
  auto ids = t.releaseAll(0);
  REQUIRE(ids.size() == 2);
  CHECK(ids[0] == 3);
  CHECK(ids[1] == 200);
  CHECK(t.releaseAll(0).empty());
  CHECK(t.held(1, 4));
  t.set(99, 1, true);  // out of range: ignored
  CHECK(t.releaseAll(99).empty());
}

TEST_CASE("ButtonTracker holdsAny") {
  panelcore::ButtonTracker t;
  CHECK_FALSE(t.holdsAny(1));
  t.set(1, 7, true);
  CHECK(t.holdsAny(1));
  t.releaseAll(1);
  CHECK_FALSE(t.holdsAny(1));
}
