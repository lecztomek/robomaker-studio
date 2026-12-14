#include "diag_log.h"

#include <stdarg.h>

#include "diagcore.h"

static diagcore::LogRing gRing(30);
static SemaphoreHandle_t gMutex = nullptr;
static portMUX_TYPE gInitMux = portMUX_INITIALIZER_UNLOCKED;

static SemaphoreHandle_t mutex() {
  if (!gMutex) {
    SemaphoreHandle_t m = xSemaphoreCreateMutex();
    portENTER_CRITICAL(&gInitMux);
    if (!gMutex) {
      gMutex = m;
      m = nullptr;
    }
    portEXIT_CRITICAL(&gInitMux);
    if (m) vSemaphoreDelete(m);
  }
  return gMutex;
}

void dlog(const char* line) {
  Serial.println(line);
  xSemaphoreTake(mutex(), portMAX_DELAY);
  gRing.push(line);
  xSemaphoreGive(gMutex);
}

void dlogf(const char* fmt, ...) {
  char buf[diagcore::LogRing::kMaxLineLen + 1];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(buf, sizeof buf, fmt, ap);
  va_end(ap);
  // Serial gets the line as formatted; trailing newlines are normalised.
  size_t n = strlen(buf);
  while (n && (buf[n - 1] == '\n' || buf[n - 1] == '\r')) buf[--n] = 0;
  dlog(buf);
}

std::vector<std::string> dlogLines() {
  xSemaphoreTake(mutex(), portMAX_DELAY);
  auto v = gRing.lines();
  xSemaphoreGive(gMutex);
  return v;
}
