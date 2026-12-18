#define DOCTEST_CONFIG_IMPLEMENT_WITH_MAIN
#include "doctest.h"

#include "clementoni_protocol.h"
#include "motor_controller.h"

using namespace clementoni;

TEST_CASE("power encoding matches the original app") {
  CHECK(encodePower(0.0f) == 0x00);
  CHECK(encodePower(0.1f) == 25);
  CHECK(encodePower(0.5f) == 0x7F);
  CHECK(encodePower(1.0f) == 0xFF);
  CHECK(encodePower(-1.0f) == 0);
  CHECK(encodePower(2.0f) == 0xFF);
}

TEST_CASE("duration encoding: 10 ms units, clamped to 2550 ms") {
  CHECK(encodeDuration(0) == 0);
  CHECK(encodeDuration(10) == 1);
  CHECK(encodeDuration(1000) == 0x64);
  CHECK(encodeDuration(2550) == 0xFF);
  CHECK(encodeDuration(10000) == 0xFF);
  CHECK(encodeDuration(19) == 1);
}

TEST_CASE("motor packet layout") {
  std::array<MotorSlot, kMotorCount> slots{};
  slots[0] = {MotorCommand::Forward, 0xFF, 0x64};
  slots[1] = {MotorCommand::Backward, 0x7F, 0x32};
  slots[2] = {MotorCommand::Forward, 0x3F, 0x14};
  MotorPacket expected{0x01, 0xFF, 0x64, 0x00, 0x7F, 0x32, 0x01, 0x3F, 0x14};
  CHECK(encodeMotors(slots) == expected);

  MotorPacket stopAll{0x02, 0, 0, 0x02, 0, 0, 0x02, 0, 0};
  CHECK(encodeMotors({}) == stopAll);
}

TEST_CASE("sensor decoding, big-endian IR values") {
  const uint8_t data[] = {0x01, 0x02, 0x03, 0x04, 0x00, 0x10, 0x00, 0x20, 0x01};
  SensorFrame f;
  REQUIRE(decodeSensors(data, sizeof data, f));
  CHECK(f.irOn[0] == 0x0102);
  CHECK(f.irOn[1] == 0x0304);
  CHECK(f.irOff[0] == 0x0010);
  CHECK(f.irOff[1] == 0x0020);
  CHECK(f.touch);
  CHECK(f.irIntensity(0) == 0x0102 - 0x10);
  CHECK_FALSE(decodeSensors(data, 8, f));
  CHECK_FALSE(decodeSensors(nullptr, 9, f));
}

TEST_CASE("sound encoding") {
  CHECK(encodeSound(0, false) == 0x00);
  CHECK(encodeSound(2, false) == 0x02);
  CHECK(encodeSound(1, true) == 0x81);
  CHECK(encodeSound(-1, false) == 0xFF);
}

TEST_CASE("motor controller: nothing to send when idle") {
  MotorController mc;
  MotorPacket p;
  // First poll sends nothing: no motor ever ran and nothing changed.
  CHECK_FALSE(mc.poll(0, p));
}

TEST_CASE("motor controller: continuous motion is a renewed lease") {
  MotorController mc({500, 200});
  MotorPacket p;
  mc.run(0, Direction::Forward, 0.5f, 1000);
  REQUIRE(mc.poll(1000, p));
  CHECK(p == MotorPacket{0x01, 0x7F, 50, 0x02, 0, 0, 0x02, 0, 0});

  CHECK_FALSE(mc.poll(1100, p));  // within refresh period
  REQUIRE(mc.poll(1200, p));      // renewed
  CHECK(p[2] == 50);
  CHECK(mc.isRunning(0, 5000));

  mc.stop(0);
  REQUIRE(mc.poll(1210, p));
  CHECK(p == MotorPacket{0x02, 0, 0, 0x02, 0, 0, 0x02, 0, 0});
  CHECK_FALSE(mc.poll(2000, p));  // stopped: no more traffic
}

TEST_CASE("motor controller: repeating the same command in a loop sends nothing extra") {
  MotorController mc({500, 200});
  MotorPacket p;
  mc.stop(0);
  mc.stopAll();
  CHECK_FALSE(mc.poll(0, p));  // already stopped
  mc.run(0, Direction::Forward, 0.5f, 1000);
  REQUIRE(mc.poll(1000, p));
  for (uint32_t t = 1001; t < 1200; ++t) {
    mc.run(0, Direction::Forward, 0.5f, t);  // same command every millisecond
    CHECK_FALSE(mc.poll(t, p));
  }
  REQUIRE(mc.poll(1200, p));  // only the lease renewal
  mc.run(0, Direction::Forward, 0.8f, 1201);
  CHECK(mc.poll(1201, p));  // a real change goes out at once
  mc.stop(0);
  REQUIRE(mc.poll(1202, p));
  mc.stop(0);
  CHECK_FALSE(mc.poll(1203, p));
}

TEST_CASE("motor controller: short timed move is sent once") {
  MotorController mc({500, 200});
  MotorPacket p;
  mc.run(1, Direction::Backward, 1.0f, 0, 300);
  REQUIRE(mc.poll(0, p));
  CHECK(p == MotorPacket{0x02, 0, 0, 0x00, 0xFF, 30, 0x02, 0, 0});
  CHECK_FALSE(mc.poll(200, p));  // controller already covers the full 300 ms
  CHECK(mc.isRunning(1, 250));
  CHECK_FALSE(mc.isRunning(1, 300));
  CHECK_FALSE(mc.poll(400, p));
}

TEST_CASE("motor controller: long timed move is chained and ends exactly") {
  MotorController mc({500, 200});
  MotorPacket p;
  mc.run(0, Direction::Forward, 1.0f, 0, 1000);
  REQUIRE(mc.poll(0, p));
  CHECK(p[2] == 50);  // lease
  REQUIRE(mc.poll(200, p));
  CHECK(p[2] == 50);
  REQUIRE(mc.poll(400, p));
  CHECK(p[2] == 50);
  REQUIRE(mc.poll(600, p));
  CHECK(p[2] == 40);  // remaining 400 ms < lease
  CHECK_FALSE(mc.poll(800, p));  // fully covered until 1000
  CHECK_FALSE(mc.poll(1000, p));
}

TEST_CASE("motor controller: changing one motor keeps the others running") {
  MotorController mc({500, 200});
  MotorPacket p;
  mc.run(0, Direction::Forward, 1.0f, 0);
  mc.run(2, Direction::Backward, 0.25f, 0);
  REQUIRE(mc.poll(0, p));
  mc.run(1, Direction::Forward, 0.5f, 50);
  REQUIRE(mc.poll(50, p));
  CHECK(p == MotorPacket{0x01, 0xFF, 50, 0x01, 0x7F, 50, 0x00, 63, 50});
}

TEST_CASE("motor controller: millisecond clock wrap-around") {
  MotorController mc({500, 200});
  MotorPacket p;
  const uint32_t t0 = 0xFFFFFF00u;
  mc.run(0, Direction::Forward, 1.0f, t0, 1000);
  REQUIRE(mc.poll(t0, p));
  REQUIRE(mc.poll(t0 + 200, p));  // wraps past zero
  CHECK(p[2] == 50);
  CHECK(mc.isRunning(0, t0 + 900));
  CHECK_FALSE(mc.isRunning(0, t0 + 1000));
}

TEST_CASE("motor controller: invalid motor index is ignored") {
  MotorController mc;
  mc.run(3, Direction::Forward, 1.0f, 0);
  CHECK_FALSE(mc.isRunning(3, 0));
}
