#include "status_led.h"

#include "config.h"

void StatusLed::begin() {
  pinMode(kLedPin, OUTPUT);
  rgbLedWrite(kLedPin, 0, 0, 0);
}

void StatusLed::set(uint8_t r, uint8_t g, uint8_t b, LedPattern pattern) {
  r_ = r;
  g_ = g;
  b_ = b;
  pattern_ = pattern;
}

void StatusLed::update(uint32_t nowMs) {
  bool on = true;
  if (pattern_ == LedPattern::Blink) on = (nowMs / 250) % 2 == 0;
  if (pattern_ == LedPattern::SlowBlink) on = (nowMs / 700) % 2 == 0;
  uint32_t color = on ? ((uint32_t)r_ << 16 | (uint32_t)g_ << 8 | b_) : 0;
  if (color == lastColor_) return;
  lastColor_ = color;
  rgbLedWrite(kLedPin, on ? r_ : 0, on ? g_ : 0, on ? b_ : 0);
}
