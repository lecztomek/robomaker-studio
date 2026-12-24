#include "firebase_client.h"

#include <HTTPClient.h>
#include <WiFiClientSecure.h>

#include "certs.h"
#include "config.h"

using cloudutil::AuthTokens;

static String urlEncode(const String& s) {
  String o;
  const char* hex = "0123456789ABCDEF";
  for (size_t i = 0; i < s.length(); i++) {
    char c = s[i];
    if (isalnum((unsigned char)c) || c == '-' || c == '_' || c == '.' || c == '~') {
      o += c;
    } else {
      o += '%';
      o += hex[(c >> 4) & 15];
      o += hex[c & 15];
    }
  }
  return o;
}

String FirebaseClient::docUrl(const String& path) const {
  return String("https://firestore.googleapis.com/v1/projects/") + kFirebaseProject +
         "/databases/(default)/documents/" + path;
}

int FirebaseClient::request(const char* method, const String& url, const String* body,
                            const char* contentType, bool auth, String& response) {
  WiFiClientSecure client;
  client.setCACert(kRootCAs);
  client.setTimeout(15);  // seconds (core 3.x)
  HTTPClient http;
  http.setConnectTimeout(10000);
  http.setTimeout(15000);
  http.setReuse(false);
  if (!http.begin(client, url)) return -1;
  if (contentType) http.addHeader("Content-Type", contentType);
  if (auth) http.addHeader("Authorization", String("Bearer ") + idToken_.c_str());
  int code = body ? http.sendRequest(method, *body) : http.sendRequest(method);
  if (code > 0) response = http.getString();
  http.end();
  return code;
}

FirebaseClient::Result FirebaseClient::fail(int http, const String& body) {
  lastHttp_ = http;
  if (http <= 0) {
    lastError_ = std::string("network: ") + HTTPClient::errorToString(http).c_str();
    return Result::NetError;
  }
  lastError_ = cloudutil::parseErrorMessage(body.c_str(), body.length());
  if (lastError_.empty()) lastError_ = "HTTP " + std::to_string(http);
  lastError_ = "HTTP " + std::to_string(http) + ": " + lastError_;
  if (http == 404) return Result::NotFound;
  if (http == 409) return Result::Conflict;
  if (http == 401 || http == 403) return Result::Denied;
  if (http == 400 && (body.indexOf("ALREADY_EXISTS") >= 0 || body.indexOf("FAILED_PRECONDITION") >= 0))
    return Result::Conflict;
  return Result::HttpError;
}

void FirebaseClient::setIdentity(const std::string& uid, const std::string& rt) {
  uid_ = uid;
  refreshToken_ = rt;
  idToken_.clear();
  expiresAtMs_ = 0;
}

void FirebaseClient::invalidate() {
  idToken_.clear();
  expiresAtMs_ = 0;
}

bool FirebaseClient::hasToken() const { return !idToken_.empty(); }
bool FirebaseClient::tokenFresh() const {
  return !idToken_.empty() && (int32_t)(expiresAtMs_ - millis()) > 5 * 60 * 1000;
}

FirebaseClient::Result FirebaseClient::signUp(std::string& uid, std::string& rt) {
  String url = String("https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=") + kFirebaseApiKey;
  String body = "{\"returnSecureToken\":true}", resp;
  int code = request("POST", url, &body, "application/json", false, resp);
  if (code != 200) return fail(code, resp);
  AuthTokens t;
  if (!cloudutil::parseSignUp(resp.c_str(), resp.length(), t)) {
    lastError_ = "signUp: bad response";
    return Result::HttpError;
  }
  uid_ = uid = t.uid;
  refreshToken_ = rt = t.refreshToken;
  idToken_ = t.idToken;
  expiresAtMs_ = millis() + t.expiresInSec * 1000UL;
  return Result::Ok;
}

FirebaseClient::Result FirebaseClient::refreshToken(std::string& newRt) {
  String url = String("https://securetoken.googleapis.com/v1/token?key=") + kFirebaseApiKey;
  String body = String("grant_type=refresh_token&refresh_token=") + urlEncode(refreshToken_.c_str()), resp;
  int code = request("POST", url, &body, "application/x-www-form-urlencoded", false, resp);
  if (code == 400) {
    fail(code, resp);
    return Result::AuthRevoked;
  }
  if (code != 200) return fail(code, resp);
  AuthTokens t;
  if (!cloudutil::parseRefresh(resp.c_str(), resp.length(), t)) {
    lastError_ = "token: bad response";
    return Result::HttpError;
  }
  idToken_ = t.idToken;
  expiresAtMs_ = millis() + t.expiresInSec * 1000UL;
  newRt.clear();
  if (!t.refreshToken.empty() && t.refreshToken != refreshToken_) {
    refreshToken_ = t.refreshToken;
    newRt = t.refreshToken;
  }
  return Result::Ok;
}

FirebaseClient::Result FirebaseClient::getDevice(cloudutil::DeviceDoc& out) {
  String resp;
  int code = request("GET",
                     docUrl(String("devices/") + uid_.c_str()) +
                         "?mask.fieldPaths=owner&mask.fieldPaths=name&mask.fieldPaths=deployRev",
                     nullptr, nullptr, true, resp);
  if (code != 200) return fail(code, resp);
  if (!cloudutil::parseDeviceDoc(resp.c_str(), resp.length(), out)) {
    lastError_ = "device doc: bad JSON";
    return Result::HttpError;
  }
  return Result::Ok;
}

FirebaseClient::Result FirebaseClient::createPairing(const char* code) {
  std::string b = cloudutil::buildPairingCommit(kFirebaseProject, uid_.c_str(), code);
  String body = b.c_str(), resp;
  String url = String("https://firestore.googleapis.com/v1/projects/") + kFirebaseProject +
               "/databases/(default)/documents:commit";
  int code_ = request("POST", url, &body, "application/json", true, resp);
  if (code_ != 200) return fail(code_, resp);
  return Result::Ok;
}

FirebaseClient::Result FirebaseClient::deletePairing(const char* code) {
  String resp;
  int http = request("DELETE", docUrl(String("pairing/") + code), nullptr, nullptr, true, resp);
  if (http != 200) return fail(http, resp);
  return Result::Ok;
}

FirebaseClient::Result FirebaseClient::getDeployment(cloudutil::DeploymentDoc& out) {
  String url = docUrl(String("devices/") + uid_.c_str()) +
               "?mask.fieldPaths=deployRev&mask.fieldPaths=deployedProject&mask.fieldPaths=deployedTitle"
               "&mask.fieldPaths=deployedRevision&mask.fieldPaths=program&mask.fieldPaths=panel"
               "&mask.fieldPaths=settings";
  String resp;
  int code = request("GET", url, nullptr, nullptr, true, resp);
  if (code != 200) return fail(code, resp);
  auto r = cloudutil::parseDeploymentDoc(resp.c_str(), resp.length(), out);
  if (r == cloudutil::DeploymentParse::BadJson) {
    lastError_ = "deployment: bad JSON";
    return Result::HttpError;
  }
  if (r == cloudutil::DeploymentParse::BadBase64) {
    lastError_ = "deployment: bad base64";
    return Result::HttpError;
  }
  return Result::Ok;
}

FirebaseClient::Result FirebaseClient::heartbeat(const char* fw, int vmVersion, const char* loadedProject,
                                                 int64_t loadedRevision, const char* localIp,
                                                 const char* apName) {
  std::string b = cloudutil::buildHeartbeatCommit(kFirebaseProject, uid_.c_str(), fw, vmVersion,
                                                  loadedProject, loadedRevision, localIp, apName);
  String body = b.c_str(), resp;
  String url = String("https://firestore.googleapis.com/v1/projects/") + kFirebaseProject +
               "/databases/(default)/documents:commit";
  int code = request("POST", url, &body, "application/json", true, resp);
  if (code != 200) return fail(code, resp);
  return Result::Ok;
}
