// Deployed program (.rbc), panel JSON and calibration JSON in LittleFS plus small metadata.
// Thread-safe.
#pragma once
#include <Arduino.h>
#include <atomic>
#include <string>

#include "robovm.h"

struct ProgramMeta {
  bool valid = false;
  String projectId;      // devices/{uid}.deployedProject
  int64_t rev = 0;       // devices/{uid}.deployRev it was downloaded for
  int64_t revision = 0;  // devices/{uid}.deployedRevision (the "version" shown to users)
  String title;          // devices/{uid}.deployedTitle
  uint32_t size = 0;
  uint32_t downloadedAt = 0;  // epoch seconds, 0 = unknown
};

class ProgramStore {
 public:
  bool begin();

  ProgramMeta meta();

  // Replaces the stored deployment (program, panel, settings; the last two may be empty).
  // `data` must already be verified; the meta file is written last.
  bool save(const uint8_t* data, size_t len, const ProgramMeta& meta, const std::string& panelJson,
            const std::string& settingsJson);

  // Deployed panel / calibration JSON text ("" = none). Copies.
  std::string panelText();
  std::string settingsText();
  // Increments on every successful save() (the panel server reloads its model then).
  uint32_t version() const { return version_.load(); }

  // malloc'ed copy of the stored program (caller free()s), or nullptr.
  uint8_t* read(size_t& len);

  // True once after every successful save(); the VM runner reloads then.
  bool consumeChanged() { return changed_.exchange(false); }

  // robovm::loadProgram is not re-entrant: all callers go through here.
  static bool decode(const uint8_t* data, size_t len, robovm::Program& out, const char** err);

 private:
  void loadMetaFromFs();
  static bool writeFile(const char* path, const char* tmp, const uint8_t* data, size_t len);
  static std::string readText(const char* path);

  ProgramMeta meta_;
  SemaphoreHandle_t mutex_ = nullptr;
  std::atomic<bool> changed_{false};
  std::atomic<uint32_t> version_{1};
  std::string panel_, settings_;
  bool mounted_ = false;
};
