#include "program_store.h"

#include <ArduinoJson.h>
#include <LittleFS.h>

static const char* kProgramPath = "/active.rbc";
static const char* kTmpPath = "/active.tmp";
static const char* kMetaPath = "/meta.json";

static SemaphoreHandle_t gDecodeMutex = nullptr;

bool ProgramStore::begin() {
  mutex_ = xSemaphoreCreateMutex();
  if (!gDecodeMutex) gDecodeMutex = xSemaphoreCreateMutex();
  mounted_ = LittleFS.begin(true);  // format on first use
  if (!mounted_) {
    Serial.println("[store] LittleFS mount failed");
    return false;
  }
  loadMetaFromFs();
  Serial.printf("[store] program: %s\n", meta_.valid ? meta_.title.c_str() : "(none)");
  return true;
}

void ProgramStore::loadMetaFromFs() {
  meta_ = ProgramMeta();
  if (!LittleFS.exists(kProgramPath)) return;
  File f = LittleFS.open(kProgramPath, "r");
  if (!f) return;
  meta_.size = f.size();
  f.close();
  File m = LittleFS.open(kMetaPath, "r");
  if (m) {
    JsonDocument doc;
    if (!deserializeJson(doc, m)) {
      meta_.projectId = doc["project"] | "";
      meta_.rev = doc["rev"].as<int64_t>();
      meta_.revision = doc["revision"].as<int64_t>();
      meta_.title = doc["title"] | "";
      meta_.downloadedAt = doc["at"] | 0;
    }
    m.close();
  }
  meta_.valid = meta_.size > 0;
}

ProgramMeta ProgramStore::meta() {
  xSemaphoreTake(mutex_, portMAX_DELAY);
  ProgramMeta m = meta_;
  xSemaphoreGive(mutex_);
  return m;
}

bool ProgramStore::save(const uint8_t* data, size_t len, const ProgramMeta& meta) {
  if (!mounted_) return false;
  xSemaphoreTake(mutex_, portMAX_DELAY);
  bool ok = false;
  do {
    File f = LittleFS.open(kTmpPath, "w");
    if (!f) break;
    size_t w = f.write(data, len);
    f.close();
    if (w != len) {
      LittleFS.remove(kTmpPath);
      break;
    }
    LittleFS.remove(kProgramPath);
    if (!LittleFS.rename(kTmpPath, kProgramPath)) break;
    JsonDocument doc;
    doc["project"] = meta.projectId;
    doc["rev"] = (int64_t)meta.rev;
    doc["revision"] = (int64_t)meta.revision;
    doc["title"] = meta.title;
    doc["at"] = meta.downloadedAt;
    File m = LittleFS.open(kMetaPath, "w");
    if (!m) break;
    serializeJson(doc, m);
    m.close();
    meta_ = meta;
    meta_.valid = true;
    meta_.size = len;
    ok = true;
  } while (false);
  xSemaphoreGive(mutex_);
  if (ok) changed_ = true;
  return ok;
}

uint8_t* ProgramStore::read(size_t& len) {
  len = 0;
  if (!mounted_) return nullptr;
  xSemaphoreTake(mutex_, portMAX_DELAY);
  uint8_t* buf = nullptr;
  File f = LittleFS.open(kProgramPath, "r");
  if (f) {
    size_t n = f.size();
    buf = (uint8_t*)malloc(n ? n : 1);
    if (buf && f.read(buf, n) == n) {
      len = n;
    } else {
      free(buf);
      buf = nullptr;
    }
    f.close();
  }
  xSemaphoreGive(mutex_);
  return buf;
}

bool ProgramStore::decode(const uint8_t* data, size_t len, robovm::Program& out, const char** err) {
  if (!gDecodeMutex) gDecodeMutex = xSemaphoreCreateMutex();
  xSemaphoreTake(gDecodeMutex, portMAX_DELAY);
  bool ok = robovm::loadProgram(data, len, out, err);
  xSemaphoreGive(gDecodeMutex);
  return ok;
}
