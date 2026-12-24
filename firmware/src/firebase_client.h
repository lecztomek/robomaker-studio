// Firebase Anonymous Auth + Firestore REST over HTTPS (docs/device-cloud.md).
// Blocking; call only from the network task.
#pragma once
#include <Arduino.h>

#include <string>

#include "firestore_json.h"

class FirebaseClient {
 public:
  enum class Result : uint8_t {
    Ok,
    NotFound,     // HTTP 404
    Conflict,     // HTTP 409 (or 400 ALREADY_EXISTS) on create
    AuthRevoked,  // token refresh rejected (400): identity must be recreated
    Denied,       // 401/403
    HttpError,    // any other HTTP status
    NetError      // transport / TLS / timeout
  };

  const std::string& lastError() const { return lastError_; }
  int lastHttp() const { return lastHttp_; }

  // Identity. uid/refresh token are kept by the caller in NVS.
  Result signUp(std::string& uid, std::string& refreshToken);
  void setIdentity(const std::string& uid, const std::string& refreshToken);
  bool hasToken() const;
  bool tokenFresh() const;  // valid for at least 5 more minutes
  Result refreshToken(std::string& newRefreshToken);
  void invalidate();

  Result getDevice(cloudutil::DeviceDoc& out);
  Result createPairing(const char* code);
  Result deletePairing(const char* code);  // best effort: an old code that was replaced
  Result getDeployment(cloudutil::DeploymentDoc& out);
  Result heartbeat(const char* fw, int vmVersion, const char* loadedProject, int64_t loadedRevision,
                   const char* localIp, const char* apName);

  const std::string& uid() const { return uid_; }

 private:
  int request(const char* method, const String& url, const String* body, const char* contentType,
              bool auth, String& response);
  Result fail(int http, const String& body);
  String docUrl(const String& path) const;

  std::string uid_;
  std::string refreshToken_;
  std::string idToken_;
  uint32_t expiresAtMs_ = 0;
  std::string lastError_;
  int lastHttp_ = 0;
};
