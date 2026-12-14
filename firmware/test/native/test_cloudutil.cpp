#define DOCTEST_CONFIG_IMPLEMENT_WITH_MAIN
#include <cstring>
#include <set>
#include <string>

#include "b64decode.h"
#include "doctest.h"
#include "pair_code.h"

using namespace cloudutil;

TEST_CASE("pairing code uses the alphabet and has 6 characters") {
  uint32_t rnd[6] = {0, 1, 30, 31, 62, 0xFFFFFFFFu};
  char code[7];
  makePairCode(rnd, code);
  CHECK(strlen(code) == 6);
  CHECK(code[0] == 'A');
  CHECK(code[1] == 'B');
  CHECK(code[2] == '9');  // 30 = last symbol
  CHECK(code[3] == 'A');  // 31 wraps
  CHECK(isValidPairCode(code));
  // No ambiguous characters.
  std::string a = kPairAlphabet;
  for (char c : std::string("ILO01")) CHECK(a.find(c) == std::string::npos);
}

TEST_CASE("pairing code format and validation") {
  char out[8];
  formatPairCode("ABC234", out);
  CHECK(std::string(out) == "ABC-234");
  CHECK(isValidPairCode("ABC234"));
  CHECK_FALSE(isValidPairCode("ABC23"));
  CHECK_FALSE(isValidPairCode("ABC23I"));
  CHECK_FALSE(isValidPairCode("abc234"));
  CHECK_FALSE(isValidPairCode(nullptr));
}

static std::string dec(const char* s, bool* ok = nullptr) {
  uint8_t buf[64];
  int32_t n = base64Decode(s, strlen(s), buf, sizeof buf);
  if (ok) *ok = n >= 0;
  return n < 0 ? "" : std::string((char*)buf, (size_t)n);
}

TEST_CASE("base64 decode") {
  CHECK(dec("") == "");
  CHECK(dec("Zg==") == "f");
  CHECK(dec("Zm8=") == "fo");
  CHECK(dec("Zm9v") == "foo");
  CHECK(dec("Zm9vYmFy") == "foobar");
  CHECK(dec("Zm9v\nYmFy") == "foobar");
  bool ok;
  dec("Zm9v!", &ok);
  CHECK_FALSE(ok);
  dec("Zg==Zg", &ok);
  CHECK_FALSE(ok);
  uint8_t small[2];
  CHECK(base64Decode("Zm9v", 4, small, sizeof small) == -1);
  uint8_t bin[3];
  CHECK(base64Decode("AP8B", 4, bin, 3) == 3);
  CHECK(bin[0] == 0x00);
  CHECK(bin[1] == 0xFF);
  CHECK(bin[2] == 0x01);
}
