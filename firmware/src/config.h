#pragma once
#include <Arduino.h>

// CI passes the commit (-DFW_BUILD="abc1234"), so the robot page and the Roboty list show exactly
// which build runs; local builds say "dev".
#ifndef FW_BUILD
#define FW_BUILD "dev"
#endif
#define FW_VERSION "0.1.0+" FW_BUILD
#define VM_VERSION 1  // robovm::kVersion

// Public Firebase web config (not a secret).
constexpr const char* kFirebaseApiKey = "AIzaSyCfJPSfozM5W25B8bKrw9uZUwE9hzHElnE";
constexpr const char* kFirebaseProject = "robomaker-studio";

constexpr uint8_t kLedPin = 21;   // WS2812 on the ESP32-S3-Zero
constexpr uint8_t kBootPin = 0;   // BOOT button
constexpr uint32_t kForgetWifiHoldMs = 3000;

constexpr uint32_t kWifiConnectTimeoutMs = 20000;
constexpr uint32_t kApGraceAfterStaMs = 60000;
// 15 dBm instead of the default ~20: plenty for a room, less heat on the tiny board.
#include <WiFi.h>
constexpr wifi_power_t kWifiTxPower = WIFI_POWER_15dBm;
constexpr uint32_t kVmTickMs = 10;  // program step period
constexpr uint32_t kStaRetryMs = 60000;  // setup network on: try the saved WiFi again this often

constexpr uint32_t kPollPairedMs = 20000;
constexpr uint32_t kPollUnpairedMs = 5000;
constexpr uint32_t kHeartbeatMs = 5UL * 60UL * 1000UL;
constexpr uint32_t kPairCodeMaxAgeSec = 14 * 60;
