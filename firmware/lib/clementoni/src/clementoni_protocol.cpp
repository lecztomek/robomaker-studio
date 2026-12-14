#include "clementoni_protocol.h"

namespace clementoni {

uint8_t encodePower(float force) {
  if (!(force > 0.0f)) return 0;  // also handles NaN
  if (force >= 1.0f) return 255;
  return uint8_t(force * 255.0f);
}

uint8_t encodeDuration(uint32_t ms) {
  if (ms > kMaxDurationMs) ms = kMaxDurationMs;
  return uint8_t(ms / kDurationUnitMs);
}

MotorPacket encodeMotors(const std::array<MotorSlot, kMotorCount>& motors) {
  MotorPacket packet{};
  for (size_t i = 0; i < kMotorCount; ++i) {
    packet[i * 3 + 0] = uint8_t(motors[i].command);
    packet[i * 3 + 1] = motors[i].power;
    packet[i * 3 + 2] = motors[i].duration;
  }
  return packet;
}

static uint16_t readBE16(const uint8_t* p) { return uint16_t((uint16_t(p[0]) << 8) | p[1]); }

bool decodeSensors(const uint8_t* data, size_t length, SensorFrame& out) {
  if (data == nullptr || length < kSensorPacketSize) return false;
  out.irOn[0] = readBE16(data + 0);
  out.irOn[1] = readBE16(data + 2);
  out.irOff[0] = readBE16(data + 4);
  out.irOff[1] = readBE16(data + 6);
  out.touch = data[8] != 0;
  return true;
}

uint8_t encodeSound(int sample, bool loop) {
  if (sample < 0) return kSoundStop;
  return uint8_t((sample & 0x7F) | (loop ? 0x80 : 0x00));
}

}  // namespace clementoni
