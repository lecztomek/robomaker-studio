#define DOCTEST_CONFIG_IMPLEMENT_WITH_MAIN
#include "doctest.h"

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <map>
#include <sstream>
#include <string>
#include <vector>

#include "robovm.h"

using namespace robovm;

#ifndef ROBOVM_VECTORS_DIR
#error "ROBOVM_VECTORS_DIR must be defined"
#endif

namespace {

std::string f32hex(double v) {
  float f = (float)v;
  uint32_t u;
  memcpy(&u, &f, 4);
  char buf[16];
  snprintf(buf, sizeof buf, "%08x", u);
  return buf;
}

struct Action {
  double at;
  std::string kind;
  std::vector<double> args;
};

struct Scenario {
  double seed = 1, step = 1, until = 0;
  std::vector<Action> actions;
};

Scenario parseScenario(const std::string& text) {
  Scenario s;
  std::istringstream in(text);
  std::string raw;
  while (std::getline(in, raw)) {
    size_t h = raw.find('#');
    if (h != std::string::npos) raw.erase(h);
    std::istringstream ls(raw);
    std::vector<std::string> w;
    std::string x;
    while (ls >> x) w.push_back(x);
    if (w.empty()) continue;
    if (w[0] == "program") continue;
    if (w[0] == "seed") s.seed = strtod(w[1].c_str(), nullptr);
    else if (w[0] == "step") s.step = strtod(w[1].c_str(), nullptr);
    else if (w[0] == "until") s.until = strtod(w[1].c_str(), nullptr);
    else if (w[0] == "at") {
      Action a{strtod(w[1].c_str(), nullptr), w[2], {}};
      for (size_t i = 3; i < w.size(); i++) a.args.push_back(strtod(w[i].c_str(), nullptr));
      s.actions.push_back(a);
    } else FAIL("bad scenario line: " << raw);
  }
  return s;
}

struct TraceHost : Host {
  double t = 0;
  double irOn[8] = {}, irOff[8] = {};
  double touch[4] = {};
  std::map<long, float> panel;
  std::string out;

  static bool idx(double i, int n, int& r) {
    if (!(i >= 0 && i < n)) return false;
    r = (int)i;
    return true;
  }

  float call(Native id, const float* args, uint8_t argc) override {
    double i = argc > 0 ? std::floor((double)args[0]) : 0;
    double r = 0;
    int k;
    switch (id) {
      case Native::IrIntensity: r = idx(i, 8, k) ? irOn[k] - irOff[k] : 0; break;
      case Native::IrRaw: r = idx(i, 8, k) ? irOn[k] : 0; break;
      case Native::IrAmbient: r = idx(i, 8, k) ? irOff[k] : 0; break;
      case Native::TouchPressed: r = idx(i, 4, k) ? touch[k] : 0; break;
      case Native::PanelGet: {
        auto it = panel.find((long)i);
        r = it == panel.end() ? 0 : it->second;
        break;
      }
      case Native::PanelSet: panel[(long)i] = args[1]; break;
      default: break;
    }
    char tb[32];
    snprintf(tb, sizeof tb, "%.0f", t);
    out += tb;
    out += ' ';
    out += kNativeName[(uint8_t)id];
    for (int a = 0; a < argc; a++) out += " " + f32hex(args[a]);
    out += " = " + f32hex(r) + "\n";
    return (float)r;
  }

  void onStop() override {
    char tb[32];
    snprintf(tb, sizeof tb, "%.0f", t);
    out += std::string(tb) + " stop\n";
  }
};

bool readFile(const std::string& path, std::vector<uint8_t>& out) {
  std::ifstream f(path, std::ios::binary);
  if (!f) return false;
  out.assign(std::istreambuf_iterator<char>(f), std::istreambuf_iterator<char>());
  return true;
}

std::string runScenario(const Program& p, const Scenario& s) {
  TraceHost host;
  VM vm(p, host, (uint32_t)s.seed);
  vm.start(0);
  vm.tick(0);
  for (double t = s.step; t <= s.until; t += s.step) {
    host.t = t;
    for (const Action& a : s.actions) {
      if (a.at != t) continue;
      if (a.kind == "ir") {
        host.irOn[(int)a.args[0]] = a.args[1];
        host.irOff[(int)a.args[0]] = a.args[2];
      } else if (a.kind == "touch") {
        host.touch[(int)a.args[0]] = a.args[1];
      } else if (a.kind == "panel") {
        host.panel[(long)a.args[0]] = (float)a.args[1];
        vm.emit(Event::Panel, (uint8_t)a.args[0], (float)a.args[1]);
      }
    }
    vm.tick((uint32_t)t);
  }
  std::string r = host.out;
  r += std::string("state ") + stateName(vm.state()) + " " + errorName(vm.error()) + "\n";
  r += "globals";
  for (int i = 0; i < vm.globalCount(); i++) r += " " + f32hex(vm.globals()[i]);
  r += "\n";
  return r;
}

// Minimal assembler for unit tests: builds a valid .rbc image in memory.
std::vector<uint8_t> buildRbc(uint16_t globals, std::vector<uint8_t> code, std::vector<uint8_t> extraLists = {}) {
  std::vector<uint8_t> b = {'R', 'B', 'V', 'M', kVersion, 0, (uint8_t)globals, (uint8_t)(globals >> 8)};
  b.push_back((uint8_t)(extraLists.size() / 2));  // lists
  b.push_back(1);                                  // functions
  b.push_back(1);                                  // handlers
  b.push_back(0);                                  // strings
  b.push_back((uint8_t)code.size());
  b.push_back((uint8_t)(code.size() >> 8));
  b.push_back(0);
  b.push_back(0);
  b.insert(b.end(), extraLists.begin(), extraLists.end());
  b.insert(b.end(), {0, 0, 0, 0});  // function: address 0, nargs 0, nlocals 0
  b.insert(b.end(), {0, 0, 0});     // handler: start -> func 0
  b.insert(b.end(), code.begin(), code.end());
  uint32_t c = crc32(b.data(), b.size());
  for (int i = 0; i < 4; i++) b.push_back((uint8_t)(c >> (8 * i)));
  return b;
}

struct NullHost : Host {
  int stops = 0;
  float call(Native, const float*, uint8_t) override { return 0; }
  void onStop() override { stops++; }
};

}  // namespace

TEST_CASE("crc32 check value") {
  const char* s = "123456789";
  CHECK(crc32((const uint8_t*)s, 9) == 0xcbf43926u);
}

TEST_CASE("loadProgram rejects corrupt images") {
  auto b = buildRbc(1, {(uint8_t)Op::HALT});
  Program p;
  const char* err = nullptr;
  CHECK(loadProgram(b.data(), b.size(), p, &err));
  b[b.size() - 5] ^= 1;
  CHECK_FALSE(loadProgram(b.data(), b.size(), p, &err));
  CHECK(std::string(err) == "bad checksum");
  CHECK_FALSE(loadProgram(b.data(), 5, p, &err));
}

TEST_CASE("arithmetic, division by zero and modulo sign") {
  // g0 = 7 mod -3 ; g1 = 1 / 0 ; g2 = -7 mod 3
  std::vector<uint8_t> code = {
      (uint8_t)Op::PUSH_I8, 7,  (uint8_t)Op::PUSH_I8, 0xfd, (uint8_t)Op::MOD, (uint8_t)Op::STORE_G, 0,
      (uint8_t)Op::PUSH_I8, 1,  (uint8_t)Op::PUSH_I8, 0,    (uint8_t)Op::DIV, (uint8_t)Op::STORE_G, 1,
      (uint8_t)Op::PUSH_I8, 0xf9, (uint8_t)Op::PUSH_I8, 3,  (uint8_t)Op::MOD, (uint8_t)Op::STORE_G, 2,
      (uint8_t)Op::HALT};
  auto b = buildRbc(3, code);
  Program p;
  const char* err;
  REQUIRE(loadProgram(b.data(), b.size(), p, &err));
  NullHost h;
  VM vm(p, h);
  vm.start(0);
  vm.tick(0);
  CHECK(vm.state() == State::Running);
  CHECK(vm.activeThreads() == 0);
  CHECK(vm.globals()[0] == -2.0f);
  CHECK(vm.globals()[1] == 0.0f);
  CHECK(vm.globals()[2] == 2.0f);
}

TEST_CASE("stack underflow stops the program") {
  auto b = buildRbc(0, {(uint8_t)Op::POP, (uint8_t)Op::HALT});
  Program p;
  const char* err;
  REQUIRE(loadProgram(b.data(), b.size(), p, &err));
  NullHost h;
  VM vm(p, h);
  vm.start(0);
  vm.tick(0);
  CHECK(vm.state() == State::Error);
  CHECK(vm.error() == Error::StackUnderflow);
  CHECK(h.stops == 1);
}

TEST_CASE("vector parity with the TypeScript reference") {
  const std::string dir = ROBOVM_VECTORS_DIR;
  const char* names[] = {"call_depth", "core",       "learn_route",    "line_follower", "obstacle_avoider",
                         "rc_car",     "reaction_game", "stack_overflow", "threads"};
  for (const char* name : names) {
    CAPTURE(name);
    std::vector<uint8_t> rbc, scen, trace;
    REQUIRE(readFile(dir + "/" + name + ".rbc", rbc));
    REQUIRE(readFile(dir + "/" + name + ".scenario", scen));
    REQUIRE(readFile(dir + "/" + name + ".trace", trace));
    Program p;
    const char* err = nullptr;
    REQUIRE_MESSAGE(loadProgram(rbc.data(), rbc.size(), p, &err), (err ? err : ""));
    std::string got = runScenario(p, parseScenario(std::string(scen.begin(), scen.end())));
    std::string want(trace.begin(), trace.end());
    if (got != want) {
      size_t line = 1;
      std::istringstream g(got), w(want);
      std::string gl, wl;
      while (true) {
        bool hg = (bool)std::getline(g, gl), hw = (bool)std::getline(w, wl);
        if (!hg && !hw) break;
        if (!hg) gl = "<end>";
        if (!hw) wl = "<end>";
        if (gl != wl) {
          MESSAGE(name << " line " << line << "\n  expected: " << wl << "\n  got:      " << gl);
          break;
        }
        line++;
      }
    }
    CHECK(got == want);
  }
}
