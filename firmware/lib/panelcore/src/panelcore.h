// Pure logic of the live panel served by the robot (docs/device-panel.md).
// Mirrors web/src/panel/model.ts, web/src/settings.ts and outputValue() in web/src/main.ts.
#pragma once
#include <bitset>
#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

namespace panelcore {

constexpr size_t kMaxWidgets = 256;  // widget ids are 0..255

enum class WType : uint8_t { Button, Toggle, Slider, Number, Lamp, Display };
enum class Bind : uint8_t { None, Ir0Sees, Ir1Sees, Touch, Ir0Brightness, Ir1Brightness };

struct Widget {
  uint8_t id = 0;
  WType type = WType::Button;
  Bind bind = Bind::None;
  float min = 0, max = 100, value = 0;
  bool isInput() const { return type != WType::Lamp && type != WType::Display; }
};

struct Panel {
  std::vector<Widget> widgets;
  const Widget* find(uint8_t id) const;
};

// Parses the panel JSON text ({cols, rows, widgets:[...]}). Unknown widget types and
// duplicate ids are skipped. False if the text is not a JSON object with a widgets array.
bool parsePanel(const char* json, size_t len, Panel& out);

// initialValue() of model.ts: button/toggle/lamp/display 0, slider/number clamp(value ?? 0, min, max).
float initialValue(const Widget& w);

struct IrCal {
  float dark = 50, light = 600;
};
struct Settings {
  IrCal ir[2];
  float untilTimeoutS = 5;
};
// Missing or malformed parts keep the defaults (DEFAULT_SETTINGS in settings.ts).
// False only if the text is not a JSON object.
bool parseSettings(const char* json, size_t len, Settings& out);

struct SensorInput {
  bool have = false;  // a sensor frame was received
  float ir[2] = {0, 0};  // ambient-corrected IR intensity
  bool touch = false;
};

// Value of an output widget bound to a sensor (Bind::None must not be passed).
float boundValue(Bind b, const Settings& s, const SensorInput& in);

// {"t":"state","values":{"0":0,...},"vm":"running","robot":true}
// values: indexed by widget id (program/input values); bound outputs are computed from sensors.
std::string buildStateJson(const Panel& p, const float* values, const Settings& s, const SensorInput& in,
                           const char* vm, bool robot);

// GET /api/panel body. panelJson empty/invalid -> "panel":null.
std::string buildPanelApi(const std::string& title, int64_t revision, const std::string& panelJson, int ws);

struct InMessage {
  uint8_t id = 0;
  float v = 0;
};
// {"t":"in","id":0,"v":1}. False for anything else.
bool parseIn(const char* json, size_t len, InMessage& out);

// Which buttons each WebSocket client currently holds, so they can be released
// when the client goes away.
class ButtonTracker {
 public:
  static constexpr size_t kClients = 8;
  void set(size_t client, uint8_t id, bool held);
  bool held(size_t client, uint8_t id) const;
  // True if the client holds at least one button.
  bool holdsAny(size_t client) const;
  // Clears the client and returns the ids it was holding.
  std::vector<uint8_t> releaseAll(size_t client);
  // True if any other client still holds the button.
  bool heldByOther(size_t client, uint8_t id) const;

 private:
  std::bitset<kMaxWidgets> held_[kClients];
};

}  // namespace panelcore
