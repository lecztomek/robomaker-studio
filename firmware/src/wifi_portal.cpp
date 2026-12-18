#include "wifi_portal.h"

#include "diag_log.h"

#include <ArduinoJson.h>
#include <ESPmDNS.h>
#include <WiFi.h>

#include "config.h"
#include "status_report.h"
#include "web_page.h"

void WifiPortal::begin(SettingsStore* settings) {
  settings_ = settings;
  uint64_t mac = ESP.getEfuseMac();  // little endian: last bytes are the high ones
  char name[24];
  snprintf(name, sizeof name, "RoboMaker-%02X%02X", (unsigned)((mac >> 32) & 0xFF), (unsigned)((mac >> 40) & 0xFF));
  apName_ = name;

  WiFi.persistent(false);
  WiFi.setAutoReconnect(true);
  WiFi.setHostname("robomaker");
  // The WiFi stack (and lwIP) must be up before any server socket is opened, otherwise
  // core 3.x asserts in xQueueSemaphoreTake (TCP/IP core lock not created yet).
  hasCreds_ = settings_->hasWifi();
  if (hasCreds_) {
    startSta();
    disconnectedSince_ = millis();
  } else {
    startAp();
  }

  setupRoutes();
  server_.begin();
}

bool WifiPortal::staConnected() const { return WiFi.status() == WL_CONNECTED; }

void WifiPortal::startSta() {
  String ssid = settings_->wifiSsid(), pass = settings_->wifiPass();
  dlogf("[wifi] connecting to \"%s\"\n", ssid.c_str());
  WiFi.mode(apUp_ ? WIFI_AP_STA : WIFI_STA);
  WiFi.setHostname("robomaker");
  WiFi.disconnect();
  WiFi.setAutoReconnect(true);
  WiFi.begin(ssid.c_str(), pass.c_str());
  WiFi.setTxPower(kWifiTxPower);
  disconnectedSince_ = millis();
}

void WifiPortal::startAp() {
  if (apUp_) return;
  WiFi.mode(WIFI_AP_STA);
  bool ok = WiFi.softAP(apName_.c_str());  // open network
  WiFi.setTxPower(kWifiTxPower);
  if (!ok) dlog("[wifi] softAP FAILED");
  dns_.start(53, "*", WiFi.softAPIP());
  apUp_ = true;
  apOffAt_ = 0;
  dlogf("[wifi] access point \"%s\" at %s\n", apName_.c_str(), WiFi.softAPIP().toString().c_str());
  if (hasCreds_ && !staConnected()) {
    // While the station keeps hunting for the saved network it hops channels and the access
    // point becomes hard to see (phones often miss it). Pause it; retry now and then.
    WiFi.setAutoReconnect(false);
    WiFi.disconnect(false);
    lastStaTry_ = millis();
    dlog("[wifi] saved network not found - setup network on, retrying every minute");
  }
}

void WifiPortal::stopAp() {
  if (!apUp_) return;
  dns_.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  apUp_ = false;
  dlog("[wifi] access point off");
}

void WifiPortal::forgetWifi() {
  dlog("[wifi] forgetting credentials");
  settings_->clearWifi();
  hasCreds_ = false;
  WiFi.disconnect(true, true);
  if (mdnsUp_) {
    MDNS.end();
    mdnsUp_ = false;
  }
  apUp_ = false;  // mode was reset by disconnect(true)
  startAp();
}

void WifiPortal::loop(uint32_t now) {
  if (now - lastStatusLog_ >= 10000) {  // periodic line, so a late-opened console still shows something
    lastStatusLog_ = now;
    dlogf("[wifi] mode %d, ap %s \"%s\" ch %d clients %d, sta %s\n", (int)WiFi.getMode(), apUp_ ? "on" : "off",
          apName_.c_str(), (int)WiFi.channel(), apUp_ ? (int)WiFi.softAPgetStationNum() : 0,
          staConnected() ? WiFi.localIP().toString().c_str() : "-");
  }
  server_.handleClient();
  if (apUp_) dns_.processNextRequest();

  if (staConnected()) {
    disconnectedSince_ = 0;
    if (!WiFi.getAutoReconnect()) WiFi.setAutoReconnect(true);
    if (!mdnsUp_ && MDNS.begin("robomaker")) {
      MDNS.addService("http", "tcp", 80);
      mdnsUp_ = true;
      dlogf("[wifi] connected, ip %s, robomaker.local\n", WiFi.localIP().toString().c_str());
    }
    if (apUp_) {
      if (apOffAt_ == 0) apOffAt_ = now + kApGraceAfterStaMs;
      if ((int32_t)(now - apOffAt_) >= 0 && WiFi.softAPgetStationNum() == 0) stopAp();
    }
  } else {
    apOffAt_ = 0;
    if (mdnsUp_) {
      MDNS.end();
      mdnsUp_ = false;
    }
    if (disconnectedSince_ == 0) disconnectedSince_ = now;
    if (!apUp_ && (!hasCreds_ || now - disconnectedSince_ > kWifiConnectTimeoutMs)) startAp();
    // One quiet attempt at the saved network a minute, only while nobody uses the setup network.
    if (apUp_ && hasCreds_ && now - lastStaTry_ > kStaRetryMs && WiFi.softAPgetStationNum() == 0) {
      lastStaTry_ = now;
      dlog("[wifi] retrying the saved network");
      WiFi.begin(settings_->wifiSsid().c_str(), settings_->wifiPass().c_str());
    }
  }
}

void WifiPortal::setupRoutes() {
  server_.on("/", HTTP_GET, [this]() {
    server_.sendHeader("Cache-Control", "no-cache");  // a reflashed robot must not show an old page
    server_.send_P(200, "text/html; charset=utf-8", kIndexHtml); });
  server_.on("/api/status", HTTP_GET, [this]() {
    server_.sendHeader("Cache-Control", "no-store");
    server_.send(200, "application/json", buildStatusJson());
  });
  server_.on("/api/scan", HTTP_GET, [this]() { handleScan(); });
  server_.on("/api/wifi", HTTP_POST, [this]() { handleSave(); });
  server_.on("/api/forget", HTTP_POST, [this]() {
    server_.send(200, "application/json", "{\"ok\":true}");
    delay(100);
    forgetWifi();
  });
  server_.onNotFound([this]() {
    // Captive portal: send everything else to the page.
    if (apUp_ && server_.hostHeader() != WiFi.softAPIP().toString()) {
      server_.sendHeader("Location", String("http://") + WiFi.softAPIP().toString() + "/", true);
      server_.send(302, "text/plain", "");
    } else {
      server_.send(404, "text/plain", "Not found");
    }
  });
}

void WifiPortal::handleScan() {
  int n = WiFi.scanComplete();
  if (n == WIFI_SCAN_FAILED) {
    WiFi.scanNetworks(true);
    server_.send(200, "application/json", "{\"scanning\":true}");
    return;
  }
  if (n == WIFI_SCAN_RUNNING) {
    server_.send(200, "application/json", "{\"scanning\":true}");
    return;
  }
  JsonDocument doc;
  doc["scanning"] = false;
  JsonArray arr = doc["networks"].to<JsonArray>();
  for (int i = 0; i < n && i < 30; i++) {
    String s = WiFi.SSID(i);
    if (s.length() == 0) continue;
    JsonObject o = arr.add<JsonObject>();
    o["ssid"] = s;
    o["rssi"] = WiFi.RSSI(i);
    o["open"] = WiFi.encryptionType(i) == WIFI_AUTH_OPEN;
  }
  WiFi.scanDelete();
  String out;
  serializeJson(doc, out);
  server_.send(200, "application/json", out);
}

void WifiPortal::handleSave() {
  String ssid = server_.arg("ssid"), pass = server_.arg("pass");
  if (ssid.length() == 0 || ssid.length() > 32 || pass.length() > 63) {
    server_.send(400, "application/json", "{\"ok\":false}");
    return;
  }
  settings_->setWifi(ssid, pass);
  hasCreds_ = true;
  server_.send(200, "application/json", "{\"ok\":true}");
  delay(200);
  startSta();
}
