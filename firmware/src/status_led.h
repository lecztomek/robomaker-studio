// WS2812 status LED on GPIO21.
#pragma once
#include <Arduino.h>

enum class LedPattern : uint8_t { Solid, Blink, SlowBlink };

class StatusLed {
 public:
  void begin();
  void set(uint8_t r, uint8_t g, uint8_t b, LedPattern pattern);
  void update(uint32_t nowMs);

 private:
  uint8_t r_ = 0, g_ = 0, b_ = 0;
  LedPattern pattern_ = LedPattern::Solid;
  int8_t lastOn_ = -1;
  uint32_t lastColor_ = 0xFFFFFFFF;
};

namespace led {
constexpr uint8_t kLevel = 24;  // brightness (0..255) of a lit channel
}
