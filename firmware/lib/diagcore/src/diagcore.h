// Pure logic of the robot test page (docs/device-diag.md): hex formatting, log ring
// buffer, validation of POST bodies and the GET /api/diag JSON.
#pragma once
#include <cstddef>
#include <cstdint>
#include <deque>
#include <string>
#include <vector>

namespace diagcore {

// "01d600" (group = 0) or "01d600 780026" (group = bytes per space-separated group).
std::string hexBytes(const uint8_t* data, size_t len, size_t group = 0);

// GATT characteristic properties: r=read w=write W=write without response n=notify i=indicate.
std::string propsString(bool read, bool write, bool writeNoRsp, bool notify, bool indicate);

// Last N log lines. Not thread-safe (the firmware wraps it in a mutex).
class LogRing {
 public:
  static constexpr size_t kMaxLineLen = 160;
  explicit LogRing(size_t capacity = 30) : cap_(capacity) {}
  // Strips trailing CR/LF, truncates long lines; empty lines are ignored.
  void push(const char* line);
  std::vector<std::string> lines() const { return {lines_.begin(), lines_.end()}; }

 private:
  size_t cap_;
  std::deque<std::string> lines_;
};

// ---- POST bodies (all errors are Polish user-facing text) ----
constexpr int kMaxTestMs = 5000;
constexpr int kDefaultTestMs = 1000;

struct MotorReq {
  int motor = 0;
  int power = 0;  // -100..100
  int ms = kDefaultTestMs;  // 1..kMaxTestMs
};
bool parseMotorReq(const char* json, size_t len, MotorReq& out, std::string& err);

struct SoundReq {
  bool stop = false;
  int id = 0;  // 0..127
};
bool parseSoundReq(const char* json, size_t len, SoundReq& out, std::string& err);

enum class VmAction : uint8_t { Stop, Start };
bool parseVmAction(const char* json, size_t len, VmAction& out, std::string& err);

std::string okJson();
std::string errorJson(const char* message);

// ---- GET /api/diag ----
struct ScanEntry {
  std::string name, addr;
  int rssi = 0;
};
struct GattChar {
  std::string uuid, props;
};
struct GattService {
  std::string uuid;
  std::vector<GattChar> chars;
};

struct Snapshot {
  std::string fw;
  uint32_t uptimeMs = 0;
  std::string wifiSsid, wifiIp, wifiAp;
  int wifiRssi = 0;
  bool apActive = false;
  std::string cloud;
  std::string robotState, robotName, robotAddr;
  int robotRssi = 0;
  bool haveSensors = false;
  int irOn[2] = {0, 0}, irOff[2] = {0, 0};
  bool touch = false;
  int32_t ageMs = -1;
  uint32_t packets = 0;
  std::string rawSensors, rawMotors;
  std::string vm;
  std::string programTitle;
  int64_t programRevision = 0;
  float calibDark[2] = {50, 50}, calibLight[2] = {600, 600};
  bool test = false;
  std::vector<ScanEntry> scan;
  std::vector<GattService> gatt;
  std::vector<std::string> log;
};

std::string buildDiagJson(const Snapshot& s);

}  // namespace diagcore
