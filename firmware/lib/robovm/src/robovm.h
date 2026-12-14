// RoboVM interpreter: C++ port of shared/robovm/src/{format,vm}.ts.
// Must stay bit-exact with the TypeScript reference. No heap allocation, no
// exceptions, no RTTI.
#pragma once

#include <cstddef>
#include <cstdint>

#include "robovm_spec.h"

namespace robovm {

struct Host {
  // Called for natives with kNativeHost[id] == true. The return value is used
  // only if the native returns one.
  virtual float call(Native id, const float* args, uint8_t argc) = 0;
  // Program stopped (STOP_ALL, stop() or a runtime error). Must stop motors.
  virtual void onStop() = 0;
  virtual ~Host() {}
};

struct FunctionInfo {
  uint16_t address;
  uint8_t nargs;
  uint8_t nlocals;  // includes args
};

struct HandlerInfo {
  uint8_t event;
  uint8_t param;
  uint8_t func;
};

struct StringRef {
  const uint8_t* data;  // points into the loaded buffer (not NUL terminated)
  uint8_t len;
};

// Decoded program. `code` and the string data point into the buffer passed to
// loadProgram, which must outlive the Program and any VM using it.
struct Program {
  uint16_t globals = 0;
  uint8_t nLists = 0;
  uint8_t nFunctions = 0;
  uint8_t nHandlers = 0;
  uint8_t nStrings = 0;
  uint16_t codeLen = 0;
  const uint8_t* code = nullptr;
  uint16_t listCap[255] = {};
  FunctionInfo functions[255] = {};
  HandlerInfo handlers[255] = {};
  StringRef strings[255] = {};
};

constexpr size_t kHeaderSize = 16;

uint32_t crc32(const uint8_t* data, size_t len);

// Decode + verify. Returns false and sets *err (static string) on failure.
// Not re-entrant (uses a static scratch bitmap for jump target checks).
bool loadProgram(const uint8_t* data, size_t len, Program& out, const char** err);

enum class State : uint8_t { Idle, Running, Stopped, Error };

const char* stateName(State s);
const char* errorName(Error e);  // "-" for Error::None

class VM {
 public:
  VM(const Program& program, Host& host, uint32_t seed = 1);

  void start(uint32_t nowMs);
  void stop();
  // Fire an event. Handlers of a running thread are restarted.
  void emit(Event event, uint8_t param, float value = 0);
  void tick(uint32_t nowMs);

  State state() const { return state_; }
  Error error() const { return error_; }
  uint8_t errorFunc() const { return errFunc_; }
  uint16_t errorPc() const { return errPc_; }
  const float* globals() const { return globals_; }
  uint16_t globalCount() const { return program_.globals; }
  uint8_t activeThreads() const;

 private:
  struct Thread {
    bool active;
    bool sleeping;
    int handler;
    uint8_t func;
    int pc, sp, fp, depth;
    uint32_t wakeAt;
    float stack[kStackSize];
    int frames[kCallDepth * 3];  // retPc, fp, func
  };

  void halt();
  void fail(Error e, const Thread& t);
  void startThread(int handler, float value);
  uint32_t nextRandom();
  float native(Native id, const float* a);
  void run(Thread& t);

  const Program& program_;
  Host& host_;
  uint32_t seed_;
  State state_ = State::Idle;
  Error error_ = Error::None;
  uint8_t errFunc_ = 0;
  uint16_t errPc_ = 0;
  uint32_t startMs_ = 0, now_ = 0, rng_ = 1;
  float globals_[kMaxGlobals];
  float listData_[kMaxListElements];
  uint16_t listOffset_[255];
  uint16_t listLength_[255];
  Thread threads_[kThreads];
};

}  // namespace robovm
