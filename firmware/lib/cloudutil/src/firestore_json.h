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

// Poll result (mask: owner, name, deployRev).
struct DeviceDoc {
  std::string owner;
  std::string name;
  int64_t deployRev = 0;
  bool hasDeployRev = false;  // false = nothing deployed yet
};
bool parseDeviceDoc(const char* json, size_t len, DeviceDoc& out);

// The deployment fields of devices/{uid} (fetched when deployRev changes).
struct DeploymentDoc {
  int64_t deployRev = 0;
  std::string project;   // deployedProject
  std::string title;     // deployedTitle
  int64_t revision = 0;  // deployedRevision
  std::vector<uint8_t> program;  // decoded; empty = nothing usable
  std::string panel;     // JSON text, may be empty
  std::string settings;  // JSON text, may be empty
};
enum class DeploymentParse { Ok, BadJson, BadBase64 };
DeploymentParse parseDeploymentDoc(const char* json, size_t len, DeploymentDoc& out);

// Firebase error body -> "message" (empty if absent).
std::string parseErrorMessage(const char* json, size_t len);

// documents:commit bodies
std::string buildPairingCommit(const char* projectId, const char* uid, const char* code);
std::string buildHeartbeatCommit(const char* projectId, const char* uid, const char* fw,
                                 int vmVersion, const char* loadedProject, int64_t loadedRevision,
                                 const char* localIp = "", const char* apName = "");

}  // namespace cloudutil
