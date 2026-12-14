#pragma once
#include <cstddef>
#include <cstdint>

namespace cloudutil {

// Standard base64 (RFC 4648, '+' '/' '='); whitespace is skipped.
// Returns the decoded size, or -1 on invalid input / output too small.
int32_t base64Decode(const char* in, size_t len, uint8_t* out, size_t cap);

}  // namespace cloudutil
