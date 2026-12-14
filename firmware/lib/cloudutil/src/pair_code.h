// Pairing code helpers. See docs/device-cloud.md.
#pragma once
#include <cstddef>
#include <cstdint>

namespace cloudutil {

constexpr char kPairAlphabet[] = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";  // 31 symbols
constexpr size_t kPairCodeLen = 6;

// rnd: kPairCodeLen random 32-bit values. out: 7 bytes (NUL terminated).
void makePairCode(const uint32_t* rnd, char* out);

// "ABC123" -> "ABC-123". out: 8 bytes.
void formatPairCode(const char* code, char* out);

bool isValidPairCode(const char* code);

}  // namespace cloudutil
