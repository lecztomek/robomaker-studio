#pragma once
#include <Arduino.h>

#define FW_VERSION "0.1.0"
#define VM_VERSION 1  // robovm::kVersion

// Public Firebase web config (not a secret).
constexpr const char* kFirebaseApiKey = "AIzaSyCfJPSfozM5W25B8bKrw9uZUwE9hzHElnE";
constexpr const char* kFirebaseProject = "robomaker-studio";

constexpr uint8_t kLedPin = 21;   // WS2812 on the ESP32-S3-Zero
constexpr uint8_t kBootPin = 0;   // BOOT button
constexpr uint32_t kForgetWifiHoldMs = 3000;

constexpr uint32_t kWifiConnectTimeoutMs = 20000;
constexpr uint32_t kApGraceAfterStaMs = 60000;

constexpr uint32_t kPollPairedMs = 20000;
constexpr uint32_t kPollUnpairedMs = 5000;
constexpr uint32_t kHeartbeatMs = 5UL * 60UL * 1000UL;
constexpr uint32_t kPairCodeMaxAgeSec = 14 * 60;
