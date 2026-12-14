// Firestore / Firebase Auth REST JSON helpers (pure; no Arduino headers).
#pragma once
#include <cstdint>
#include <string>
#include <vector>

namespace cloudutil {

struct AuthTokens {
  std::string idToken;
  std::string refreshToken;
  std::string uid;
  uint32_t expiresInSec = 0;
};

// accounts:signUp response (idToken, refreshToken, localId, expiresIn)
bool parseSignUp(const char* json, size_t len, AuthTokens& out);
// securetoken refresh response (id_token, refresh_token, user_id, expires_in)
bool parseRefresh(const char* json, size_t len, AuthTokens& out);

struct DeviceDoc {
  std::string owner;
  std::string name;
  std::string activeProject;
  int64_t activeRev = 0;
};
bool parseDeviceDoc(const char* json, size_t len, DeviceDoc& out);

struct ProjectDoc {
  std::string title;
  int vmVersion = 0;
  int64_t revision = 0;
  std::vector<uint8_t> program;  // decoded; empty = the blocks have errors
};
enum class ProjectParse { Ok, BadJson, BadBase64 };
ProjectParse parseProjectDoc(const char* json, size_t len, ProjectDoc& out);

// Firebase error body -> "message" (empty if absent).
std::string parseErrorMessage(const char* json, size_t len);

// documents:commit bodies
std::string buildPairingCommit(const char* projectId, const char* uid, const char* code);
std::string buildHeartbeatCommit(const char* projectId, const char* uid, const char* fw,
                                 int vmVersion, const char* loadedProject, int64_t loadedRevision);

}  // namespace cloudutil
