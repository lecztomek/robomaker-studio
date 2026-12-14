// GENERATED from shared/robovm/spec.json by shared/robovm/tools/gen-cpp.ts – do not edit.
#pragma once

#include <cstdint>

namespace robovm {

constexpr uint8_t kVersion = 1;
constexpr char kMagic[5] = "RBVM";
constexpr uint16_t kStackSize = 64;
constexpr uint8_t kCallDepth = 16;
constexpr uint8_t kThreads = 8;
constexpr uint16_t kSlice = 100;
constexpr uint16_t kMaxGlobals = 256;
constexpr uint16_t kMaxListElements = 2048;
constexpr uint32_t kMaxCodeSize = 65535;

enum class Op : uint8_t {
  NOP = 0x00,  // Do nothing.
  HALT = 0x01,  // End the current thread.
  STOP_ALL = 0x02,  // End the whole program; motors stop.
  YIELD = 0x03,  // Give the rest of this tick to other threads.
  WAIT = 0x04,  // Sleep for ms (popped). Values <= 0 just yield.
  PUSH_I8 = 0x10,  // Push a small integer.
  PUSH_I16 = 0x11,  // Push an integer.
  PUSH_F32 = 0x12,  // Push a number.
  POP = 0x13,  // Drop top of stack.
  DUP = 0x14,  // Duplicate top of stack.
  LOAD_G = 0x20,  // Push a global variable.
  STORE_G = 0x21,  // Pop into a global variable.
  LOAD_L = 0x22,  // Push a local variable or argument.
  STORE_L = 0x23,  // Pop into a local variable or argument.
  LIST_GET = 0x28,  // index -> item. 1-based; out of range gives 0.
  LIST_SET = 0x29,  // index, value ->. 1-based; out of range is ignored.
  LIST_LEN = 0x2a,  // Push list length.
  LIST_ADD = 0x2b,  // Append value; ignored when the list is full.
  LIST_CLEAR = 0x2c,  // Remove all items.
  ADD = 0x30,  // a + b
  SUB = 0x31,  // a - b
  MUL = 0x32,  // a * b
  DIV = 0x33,  // a / b; division by zero gives 0.
  MOD = 0x34,  // a mod b, result has the sign of b; b = 0 gives 0.
  NEG = 0x35,  // -a
  EQ = 0x38,  // a == b -> 1/0
  NE = 0x39,  // a != b -> 1/0
  LT = 0x3a,  // a < b -> 1/0
  LE = 0x3b,  // a <= b -> 1/0
  GT = 0x3c,  // a > b -> 1/0
  GE = 0x3d,  // a >= b -> 1/0
  NOT = 0x40,  // 1 if a is 0, else 0.
  AND = 0x41,  // 1 if both non-zero.
  OR = 0x42,  // 1 if any non-zero.
  JMP = 0x48,  // Jump.
  JZ = 0x49,  // Jump if popped value is 0.
  JNZ = 0x4a,  // Jump if popped value is not 0.
  CALL = 0x50,  // Call a function; pops its arguments, pushes its result.
  RET = 0x51,  // Return the popped value to the caller.
  NATIVE = 0x58,  // Call a native function; pops its arguments, pushes a result if it returns one.
  BROADCAST = 0x60,  // Start the handlers of message id.
};

// Instruction size in bytes (0 = invalid opcode).
constexpr uint8_t kOpSize[256] = {
  1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  2, 3, 5, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  2, 2, 2, 2, 0, 0, 0, 0, 2, 2, 2, 2, 2, 0, 0, 0,
  1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0,
  1, 1, 1, 0, 0, 0, 0, 0, 3, 3, 3, 0, 0, 0, 0, 0,
  2, 1, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0,
  2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
};

enum class Native : uint8_t {
  MotorRun = 0,  // motor.run(motor, power)
  MotorRunFor = 1,  // motor.runFor(motor, power, ms)
  MotorStop = 2,  // motor.stop(motor)
  MotorStopAll = 3,  // motor.stopAll()
  IrIntensity = 4,  // ir.intensity(sensor) -> number
  IrRaw = 5,  // ir.raw(sensor) -> number
  IrAmbient = 6,  // ir.ambient(sensor) -> number
  TouchPressed = 7,  // touch.pressed(controller) -> number
  SoundPlay = 8,  // sound.play(controller, sample, loop)
  SoundStop = 9,  // sound.stop(controller)
  TimeMs = 10,  // time.ms() -> number
  MathRandom = 11,  // math.random(min, max) -> number
  MathAbs = 12,  // math.abs(x) -> number
  MathSqrt = 13,  // math.sqrt(x) -> number
  MathSin = 14,  // math.sin(deg) -> number
  MathCos = 15,  // math.cos(deg) -> number
  MathAtan2 = 16,  // math.atan2(y, x) -> number
  MathRound = 17,  // math.round(x) -> number
  MathFloor = 18,  // math.floor(x) -> number
  MathMin = 19,  // math.min(a, b) -> number
  MathMax = 20,  // math.max(a, b) -> number
  PanelSet = 21,  // panel.set(widget, value)
  PanelGet = 22,  // panel.get(widget) -> number
  LogValue = 23,  // log.value(value)
  LogText = 24,  // log.text(string)
};

constexpr uint8_t kNativeCount = 25;
constexpr uint8_t kNativeArgc[kNativeCount] = {2, 3, 1, 0, 1, 1, 1, 1, 3, 1, 0, 2, 1, 1, 1, 1, 2, 1, 1, 2, 2, 2, 1, 1, 1};
constexpr bool kNativeReturns[kNativeCount] = {false, false, false, false, true, true, true, true, false, false, true, true, true, true, true, true, true, true, true, true, true, false, true, false, false};
constexpr bool kNativeHost[kNativeCount] = {true, true, true, true, true, true, true, true, true, true, false, false, false, false, false, false, false, false, false, false, false, true, true, true, true};
constexpr const char* kNativeName[kNativeCount] = {"motor.run", "motor.runFor", "motor.stop", "motor.stopAll", "ir.intensity", "ir.raw", "ir.ambient", "touch.pressed", "sound.play", "sound.stop", "time.ms", "math.random", "math.abs", "math.sqrt", "math.sin", "math.cos", "math.atan2", "math.round", "math.floor", "math.min", "math.max", "panel.set", "panel.get", "log.value", "log.text"};

enum class Event : uint8_t {
  Start = 0,
  Panel = 1,
  Message = 2,
};
constexpr uint8_t kEventCount = 3;

enum class Error : uint8_t {
  None = 0,
  StackOverflow = 1,
  StackUnderflow = 2,
  CallDepth = 3,
  BadOpcode = 4,
};

}  // namespace robovm
