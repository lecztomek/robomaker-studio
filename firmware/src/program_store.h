// Active program (.rbc) in LittleFS plus small metadata. Thread-safe.
#pragma once
#include <Arduino.h>
#include <atomic>

#include "robovm.h"

struct ProgramMeta {
  bool valid = false;
  String projectId;
  int64_t rev = 0;       // devices/{uid}.activeRev it was downloaded for
  int64_t revision = 0;  // projects/{id}.revision (the "version" shown to users)
  String title;
  uint32_t size = 0;
  uint32_t downloadedAt = 0;  // epoch seconds, 0 = unknown
};

class ProgramStore {
 public:
  bool begin();

  ProgramMeta meta();

  // Atomically replaces the stored program. `data` must already be verified.
  bool save(const uint8_t* data, size_t len, const ProgramMeta& meta);

  // malloc'ed copy of the stored program (caller free()s), or nullptr.
  uint8_t* read(size_t& len);

  // True once after every successful save(); the VM runner reloads then.
  bool consumeChanged() { return changed_.exchange(false); }

  // robovm::loadProgram is not re-entrant: all callers go through here.
  static bool decode(const uint8_t* data, size_t len, robovm::Program& out, const char** err);

 private:
  void loadMetaFromFs();

  ProgramMeta meta_;
  SemaphoreHandle_t mutex_ = nullptr;
  std::atomic<bool> changed_{false};
  bool mounted_ = false;
};
