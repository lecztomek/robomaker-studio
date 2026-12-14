// Clementoni RoboMaker PRO BLE packet codecs.
// Pure C++17, no Arduino/BLE dependencies. See docs/robomaker-ble-protocol.md.
#pragma once

#include <array>
#include <cstddef>
#include <cstdint>

namespace clementoni {

constexpr const char* kDeviceName = "EVRobot2";
constexpr const char* kMotorsCharUuid = "165aecf8-ed44-45e7-aae4-63789234a30f";
constexpr const char* kSensorsCharUuid = "5e366294-5436-4356-a009-7ccd1e03526d";
constexpr const char* kSoundCharUuid = "cc9151df-c5eb-477a-a793-287a5500fc81";

constexpr size_t kMotorCount = 3;
constexpr size_t kMotorPacketSize = 9;
constexpr size_t kSensorPacketSize = 9;
constexpr size_t kIrSensorCount = 2;

constexpr uint32_t kDurationUnitMs = 10;
constexpr uint32_t kMaxDurationMs = 2550;

enum class MotorCommand : uint8_t {
  Backward = 0x00,
  Forward = 0x01,
  Brake = 0x02,
};

struct MotorSlot {
  MotorCommand command = MotorCommand::Brake;
  uint8_t power = 0;     // 0..255
  uint8_t duration = 0;  // 10 ms units
};

using MotorPacket = std::array<uint8_t, kMotorPacketSize>;

// force 0..1 -> 0..255, truncated like the original app. Out-of-range is clamped.
uint8_t encodePower(float force);

// Milliseconds -> 10 ms units, clamped to 0..2550 ms, truncated.
uint8_t encodeDuration(uint32_t ms);

MotorPacket encodeMotors(const std::array<MotorSlot, kMotorCount>& motors);

struct SensorFrame {
  std::array<uint16_t, kIrSensorCount> irOn{};   // emitter on
  std::array<uint16_t, kIrSensorCount> irOff{};  // emitter off (ambient)
  bool touch = false;

  // Ambient-corrected IR reading.
  int32_t irIntensity(size_t sensor) const {
    return int32_t(irOn[sensor]) - int32_t(irOff[sensor]);
  }
};

// Returns false if the payload is too short.
bool decodeSensors(const uint8_t* data, size_t length, SensorFrame& out);

constexpr uint8_t kSoundStop = 0xFF;

// bit7 = loop, bits0-6 = sample id. Negative sample -> stop (0xFF).
uint8_t encodeSound(int sample, bool loop);

}  // namespace clementoni
