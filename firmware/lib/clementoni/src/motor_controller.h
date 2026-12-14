// Keeps the state of the three RoboMaker motors and decides when to send a
// motor packet. Transport- and clock-agnostic: the caller passes the current
// time and writes the returned packet to the motors characteristic.
//
// Safety: every running motor is sent with a duration. Continuous motion is a
// lease renewed every `refreshMs`; if the ESP or the BLE link dies, the
// controller stops the motor by itself when the lease runs out.
#pragma once

#include "clementoni_protocol.h"

namespace clementoni {

enum class Direction : uint8_t { Forward, Backward };

struct MotorControllerConfig {
  uint32_t leaseMs = 500;    // max duration sent for continuous motion
  uint32_t refreshMs = 200;  // how often a lease is renewed
};

class MotorController {
 public:
  static constexpr uint32_t kUntilStopped = 0xFFFFFFFFu;

  explicit MotorController(MotorControllerConfig config = {});

  // Starts or changes a motor. power is 0..1. durationMs may exceed the
  // protocol maximum; longer runs are renewed like continuous motion.
  void run(size_t motor, Direction direction, float power, uint32_t nowMs,
           uint32_t durationMs = kUntilStopped);
  void stop(size_t motor);
  void stopAll();

  bool isRunning(size_t motor, uint32_t nowMs) const;

  // Call often (every loop). Returns true and fills `out` when a packet must
  // be written now.
  bool poll(uint32_t nowMs, MotorPacket& out);

 private:
  struct Motor {
    bool active = false;
    bool continuous = false;
    Direction direction = Direction::Forward;
    uint8_t power = 0;
    uint32_t endMs = 0;
  };

  uint32_t remainingMs(const Motor& m, uint32_t nowMs) const;
  void expire(uint32_t nowMs);

  MotorControllerConfig config_;
  std::array<Motor, kMotorCount> motors_{};
  bool dirty_ = false;
  bool everSent_ = false;
  uint32_t lastSendMs_ = 0;
  std::array<uint32_t, kMotorCount> coveredUntilMs_{};  // time the controller was told to run until
};

}  // namespace clementoni
