#include "program_store.h"

#include <ArduinoJson.h>
#include <LittleFS.h>

static const char* kProgramPath = "/active.rbc";
static const char* kTmpPath = "/active.tmp";
static const char* kMetaPath = "/meta.json";
static const char* kPanelPath = "/panel.json";
static const char* kPanelTmp = "/panel.tmp";
static const char* kSettingsPath = "/settings.json";
static const char* kSettingsTmp = "/settings.tmp";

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
  panel_ = readText(kPanelPath);
  settings_ = readText(kSettingsPath);
}

std::string ProgramStore::readText(const char* path) {
  std::string s;
  File f = LittleFS.open(path, "r");
  if (!f) return s;
  size_t n = f.size();
  s.resize(n);
  if (f.read((uint8_t*)&s[0], n) != n) s.clear();
  f.close();
  return s;
}

bool ProgramStore::writeFile(const char* path, const char* tmp, const uint8_t* data, size_t len) {
  if (len == 0) {
    LittleFS.remove(path);
    return true;
  }
  File f = LittleFS.open(tmp, "w");
  if (!f) return false;
  size_t w = f.write(data, len);
  f.close();
  if (w != len) {
    LittleFS.remove(tmp);
    return false;
  }
  LittleFS.remove(path);
  return LittleFS.rename(tmp, path);
}

std::string ProgramStore::panelText() {
  xSemaphoreTake(mutex_, portMAX_DELAY);
  std::string s = panel_;
  xSemaphoreGive(mutex_);
  return s;
}

std::string ProgramStore::settingsText() {
  xSemaphoreTake(mutex_, portMAX_DELAY);
  std::string s = settings_;
  xSemaphoreGive(mutex_);
  return s;
}

ProgramMeta ProgramStore::meta() {
  xSemaphoreTake(mutex_, portMAX_DELAY);
  ProgramMeta m = meta_;
  xSemaphoreGive(mutex_);
  return m;
}

bool ProgramStore::save(const uint8_t* data, size_t len, const ProgramMeta& meta, const std::string& panelJson,
                        const std::string& settingsJson) {
  if (!mounted_) return false;
  xSemaphoreTake(mutex_, portMAX_DELAY);
  bool ok = false;
  do {
    if (!writeFile(kProgramPath, kTmpPath, data, len)) break;
    if (!writeFile(kPanelPath, kPanelTmp, (const uint8_t*)panelJson.data(), panelJson.size())) break;
    if (!writeFile(kSettingsPath, kSettingsTmp, (const uint8_t*)settingsJson.data(), settingsJson.size())) break;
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
    panel_ = panelJson;
    settings_ = settingsJson;
    ok = true;
  } while (false);
  xSemaphoreGive(mutex_);
  if (ok) {
    version_++;
    changed_ = true;
  }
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
