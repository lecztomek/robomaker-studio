#include "motor_controller.h"

namespace clementoni {

namespace {
// Wrap-around safe "a is at or after b" for millisecond timestamps.
bool reached(uint32_t a, uint32_t b) { return int32_t(a - b) >= 0; }
}  // namespace

MotorController::MotorController(MotorControllerConfig config) : config_(config) {
  if (config_.leaseMs > kMaxDurationMs) config_.leaseMs = kMaxDurationMs;
  if (config_.leaseMs < kDurationUnitMs) config_.leaseMs = kDurationUnitMs;
  if (config_.refreshMs >= config_.leaseMs) config_.refreshMs = config_.leaseMs / 2;
}

void MotorController::run(size_t motor, Direction direction, float power, uint32_t nowMs,
                          uint32_t durationMs) {
  if (motor >= kMotorCount) return;
  Motor& m = motors_[motor];
  const uint8_t p = encodePower(power);
  // Programs often repeat the same command in a tight loop: resend only on a real change
  // (the lease renewal in poll() keeps unchanged motion alive), or the BLE link floods.
  if (durationMs == kUntilStopped && m.active && m.continuous && m.direction == direction &&
      m.power == p)
    return;
  m.direction = direction;
  m.power = p;
  m.continuous = durationMs == kUntilStopped;
  m.endMs = m.continuous ? 0 : nowMs + durationMs;
  m.active = m.continuous || durationMs >= kDurationUnitMs;
  dirty_ = true;
}

void MotorController::stop(size_t motor) {
  if (motor >= kMotorCount || !motors_[motor].active) return;
  motors_[motor].active = false;
  dirty_ = true;
}

void MotorController::stopAll() {
  for (auto& m : motors_) {
    if (m.active) dirty_ = true;
    m.active = false;
  }
}

uint32_t MotorController::remainingMs(const Motor& m, uint32_t nowMs) const {
  if (!m.active) return 0;
  if (m.continuous) return kUntilStopped;
  return reached(nowMs, m.endMs) ? 0 : m.endMs - nowMs;
}

bool MotorController::isRunning(size_t motor, uint32_t nowMs) const {
  return motor < kMotorCount && remainingMs(motors_[motor], nowMs) >= kDurationUnitMs;
}

void MotorController::expire(uint32_t nowMs) {
  // A timed motor whose remaining time is below the protocol resolution has
  // already been told to stop by its last packet; no new packet is needed.
  for (auto& m : motors_) {
    if (m.active && remainingMs(m, nowMs) < kDurationUnitMs) m.active = false;
  }
}

bool MotorController::poll(uint32_t nowMs, MotorPacket& out) {
  expire(nowMs);

  bool renew = false;
  if (!everSent_ || reached(nowMs, lastSendMs_ + config_.refreshMs)) {
    for (size_t i = 0; i < kMotorCount; ++i) {
      const Motor& m = motors_[i];
      if (!m.active) continue;
      // Renew if the controller's coverage ends before the motor should stop.
      bool coverageShort = m.continuous || int32_t(m.endMs - coveredUntilMs_[i]) > 0;
      if (coverageShort) renew = true;
    }
  }
  if (!dirty_ && !renew) return false;

  std::array<MotorSlot, kMotorCount> slots{};
  for (size_t i = 0; i < kMotorCount; ++i) {
    const Motor& m = motors_[i];
    if (!m.active) {
      coveredUntilMs_[i] = nowMs;
      continue;  // default slot = brake, power 0, duration 0
    }
    uint32_t remaining = remainingMs(m, nowMs);
    uint32_t send = remaining < config_.leaseMs ? remaining : config_.leaseMs;
    send -= send % kDurationUnitMs;
    slots[i].command = m.direction == Direction::Forward ? MotorCommand::Forward : MotorCommand::Backward;
    slots[i].power = m.power;
    slots[i].duration = encodeDuration(send);
    coveredUntilMs_[i] = nowMs + send;
  }

  out = encodeMotors(slots);
  dirty_ = false;
  everSent_ = true;
  lastSendMs_ = nowMs;
  return true;
}

}  // namespace clementoni
