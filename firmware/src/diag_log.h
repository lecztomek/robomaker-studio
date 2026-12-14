// Logging helper: prints to Serial AND keeps the last lines for GET /api/diag.
// Thread-safe (called from the BLE, cloud and main tasks).
#pragma once
#include <Arduino.h>

#include <string>
#include <vector>

void dlog(const char* line);
void dlogf(const char* fmt, ...) __attribute__((format(printf, 1, 2)));
std::vector<std::string> dlogLines();
