#include "pair_code.h"

#include <cstring>

namespace cloudutil {

static constexpr size_t kAlphabetSize = sizeof(kPairAlphabet) - 1;

void makePairCode(const uint32_t* rnd, char* out) {
  for (size_t i = 0; i < kPairCodeLen; i++) out[i] = kPairAlphabet[rnd[i] % kAlphabetSize];
  out[kPairCodeLen] = 0;
}

void formatPairCode(const char* code, char* out) {
  size_t n = strlen(code);
  if (n != kPairCodeLen) {
    strncpy(out, code, 7);
    out[7] = 0;
    return;
  }
  memcpy(out, code, 3);
  out[3] = '-';
  memcpy(out + 4, code + 3, 3);
  out[7] = 0;
}

bool isValidPairCode(const char* code) {
  if (!code || strlen(code) != kPairCodeLen) return false;
  for (size_t i = 0; i < kPairCodeLen; i++) {
    if (!memchr(kPairAlphabet, code[i], kAlphabetSize)) return false;
  }
  return true;
}

}  // namespace cloudutil
