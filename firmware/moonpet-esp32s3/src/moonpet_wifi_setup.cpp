#include "moonpet_wifi_setup.h"

#include <Preferences.h>
#include <WiFi.h>
#include <esp_system.h>
#include <mbedtls/platform_util.h>
#include <cstring>

namespace moonpet {
namespace {

constexpr uint32_t connectTimeoutMs = 25000;
constexpr uint32_t setupTimeoutMs = 10 * 60 * 1000UL;
constexpr size_t maxFormBytes = 420;
constexpr char deviceAddress[] = "192.168.4.1";
constexpr char networkSettings[] = "moonpet-net";
constexpr char credentialsKey[] = "wifi_v1";
constexpr char formType[] = "application/x-www-form-urlencoded";

int hexValue(char value) {
  if (value >= '0' && value <= '9') return value - '0';
  if (value >= 'A' && value <= 'F') return value - 'A' + 10;
  if (value >= 'a' && value <= 'f') return value - 'a' + 10;
  return -1;
}

bool decode(const char* data, size_t size, char* output, size_t capacity) {
  size_t written = 0;
  for (size_t offset = 0; offset < size; ++offset) {
    unsigned char value = data[offset];
    if (value == '%') {
      if (size - offset < 3) return false;
      const int upper = hexValue(data[++offset]);
      const int lower = hexValue(data[++offset]);
      if (upper < 0 || lower < 0) return false;
      value = static_cast<unsigned char>((upper << 4) | lower);
    } else if (value == '+') {
      value = ' ';
    }
    if (written + 1 >= capacity || value < 0x20 || value == 0x7f) return false;
    output[written++] = static_cast<char>(value);
  }
  output[written] = '\0';
  return true;
}

bool sameKey(const char* key, size_t length, const char* expected) {
  return strlen(expected) == length && memcmp(key, expected, length) == 0;
}

bool validHost(httpd_req_t* request) {
  char host[25];
  return httpd_req_get_hdr_value_str(request, "Host", host, sizeof(host)) == ESP_OK
      && (strcmp(host, deviceAddress) == 0 || strcmp(host, "192.168.4.1:80") == 0);
}

void setResponseHeaders(httpd_req_t* request, const char* type) {
  httpd_resp_set_type(request, type);
  httpd_resp_set_hdr(request, "Cache-Control", "no-store");
  httpd_resp_set_hdr(request, "Content-Security-Policy",
                    "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  httpd_resp_set_hdr(request, "X-Content-Type-Options", "nosniff");
}

esp_err_t respond(httpd_req_t* request, const char* status, const char* body) {
  setResponseHeaders(request, "text/plain; charset=UTF-8");
  httpd_resp_set_status(request, status);
  return httpd_resp_sendstr(request, body);
}

}  // namespace

bool WifiSetup::valid(const Credentials& credentials) {
  const size_t ssidLength = strnlen(credentials.ssid, sizeof(credentials.ssid));
  const size_t passwordLength = strnlen(credentials.password, sizeof(credentials.password));
  if (!ssidLength || ssidLength >= sizeof(credentials.ssid) ||
      passwordLength >= sizeof(credentials.password) ||
      (passwordLength && passwordLength < 8)) return false;
  for (size_t index = 0; index < ssidLength; ++index) {
    const auto value = static_cast<unsigned char>(credentials.ssid[index]);
    if (value < 0x20 || value == 0x7f) return false;
  }
  for (size_t index = 0; index < passwordLength; ++index) {
    const auto value = static_cast<unsigned char>(credentials.password[index]);
    if (value < 0x20 || value > 0x7e || (passwordLength == 64 && hexValue(value) < 0)) return false;
  }
  return true;
}

bool WifiSetup::parseForm(const char* data, size_t size, Credentials& credentials) const {
  bool hasSsid = false;
  bool hasPassword = false;
  bool hasToken = false;
  while (size) {
    const char* end = static_cast<const char*>(memchr(data, '&', size));
    const size_t length = end ? static_cast<size_t>(end - data) : size;
    const char* separator = static_cast<const char*>(memchr(data, '=', length));
    if (!separator) return false;
    const size_t keyLength = separator - data;
    const char* value = separator + 1;
    const size_t valueLength = length - keyLength - 1;
    if (sameKey(data, keyLength, "ssid") && !hasSsid) {
      if (!decode(value, valueLength, credentials.ssid, sizeof(credentials.ssid))) return false;
      hasSsid = true;
    } else if (sameKey(data, keyLength, "password") && !hasPassword) {
      if (!decode(value, valueLength, credentials.password, sizeof(credentials.password))) return false;
      hasPassword = true;
    } else if (sameKey(data, keyLength, "code") && !hasToken) {
      if (valueLength != strlen(formToken_) || memcmp(value, formToken_, valueLength) != 0) return false;
      hasToken = true;
    } else {
      return false;
    }
    if (!end) break;
    data += length + 1;
    size -= length + 1;
  }
  return hasSsid && hasPassword && hasToken && valid(credentials);
}

esp_err_t WifiSetup::showForm(httpd_req_t* request) {
  auto& setup = *static_cast<WifiSetup*>(request->user_ctx);
  if (!validHost(request)) return respond(request, "400 Bad Request", "Open http://192.168.4.1 while connected to Moonpet.");
  static constexpr char formStart[] =
      "<!doctype html><html lang=en><meta charset=utf-8>"
      "<meta name=viewport content='width=device-width,initial-scale=1'>"
      "<title>Moonpet Wi-Fi</title><h1>Connect Moonpet to Wi-Fi</h1>"
      "<p>Enter the name and password of your 2.4 GHz Wi-Fi network.</p>"
      "<form method=post action='/connect'><input type=hidden name=code value='";
  static constexpr char formEnd[] =
      "'><p><label>Wi-Fi name<br><input name=ssid maxlength=32 required autocomplete=off></label></p>"
      "<p><label>Wi-Fi password<br><input type=password name=password maxlength=64 "
      "autocomplete=off></label></p><button>Connect</button></form></html>";
  setResponseHeaders(request, "text/html; charset=UTF-8");
  if (httpd_resp_sendstr_chunk(request, formStart) != ESP_OK ||
      httpd_resp_sendstr_chunk(request, setup.formToken_) != ESP_OK ||
      httpd_resp_sendstr_chunk(request, formEnd) != ESP_OK) return ESP_FAIL;
  return httpd_resp_sendstr_chunk(request, nullptr);
}

esp_err_t WifiSetup::receiveForm(httpd_req_t* request) {
  auto& setup = *static_cast<WifiSetup*>(request->user_ctx);
  char contentType[48];
  if (!validHost(request) || !request->content_len || request->content_len > maxFormBytes ||
      httpd_req_get_hdr_value_str(request, "Content-Type", contentType, sizeof(contentType)) != ESP_OK ||
      strcmp(contentType, formType) != 0) {
    return respond(request, "400 Bad Request", "Open the setup form and try again.");
  }
  char data[maxFormBytes] = {};
  size_t count = 0;
  const uint32_t started = millis();
  while (count < request->content_len && millis() - started < 2000) {
    const int received = httpd_req_recv(request, data + count, request->content_len - count);
    if (received <= 0) break;
    count += received;
  }
  Credentials submitted;
  const bool accepted = count == request->content_len && setup.parseForm(data, count, submitted);
  mbedtls_platform_zeroize(data, sizeof(data));
  if (!accepted) {
    mbedtls_platform_zeroize(&submitted, sizeof(submitted));
    return respond(request, "400 Bad Request",
                   "Check the Wi-Fi name and password. Open http://192.168.4.1 to try again.");
  }
  if (uxQueueMessagesWaiting(setup.requests_)) {
    mbedtls_platform_zeroize(&submitted, sizeof(submitted));
    return respond(request, "409 Conflict", "Moonpet is already checking a connection.");
  }
  const auto result = respond(request, "202 Accepted",
                             "Check the Moonpet screen. Rejoin the Moonpet setup network if the connection fails.");
  if (result == ESP_OK) xQueueSend(setup.requests_, &submitted, 0);
  mbedtls_platform_zeroize(&submitted, sizeof(submitted));
  return result;
}

bool WifiSetup::connected() const {
  return state_ == State::Connected && WiFi.status() == WL_CONNECTED;
}

bool WifiSetup::inPortal() const {
  return state_ == State::Serving || state_ == State::Testing || state_ == State::Unavailable;
}

bool WifiSetup::portalAvailable() const {
  return state_ == State::Serving;
}

bool WifiSetup::canRetry() const {
  return state_ == State::Unavailable;
}

void WifiSetup::begin(const char* defaultSsid, const char* defaultPassword) {
  WiFi.persistent(false);
  Preferences settings;
  if (settings.begin(networkSettings, true)) {
    if (settings.getBytesLength(credentialsKey) == sizeof(saved_)) {
      settings.getBytes(credentialsKey, &saved_, sizeof(saved_));
    }
    settings.end();
  }
  if (!valid(saved_)) {
    saved_ = {};
    if (defaultSsid && defaultPassword && strlen(defaultSsid) < sizeof(saved_.ssid) &&
        strlen(defaultPassword) < sizeof(saved_.password)) {
      strcpy(saved_.ssid, defaultSsid);
      strcpy(saved_.password, defaultPassword);
    }
  }
  if (valid(saved_)) {
    connectStation(saved_);
    state_ = State::Connecting;
    stateStarted_ = millis();
  } else {
    reconfigure();
  }
}

void WifiSetup::connectStation(const Credentials& credentials) {
  WiFi.setAutoReconnect(false);
  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  WiFi.setMinSecurity(credentials.password[0] ? WIFI_AUTH_WPA2_PSK : WIFI_AUTH_OPEN);
  WiFi.begin(credentials.ssid, credentials.password);
}

void WifiSetup::openPortal(const char* status) {
  WiFi.setAutoReconnect(false);
  const IPAddress ip(192, 168, 4, 1);
  if (!WiFi.mode(WIFI_AP) || !WiFi.softAP(apName_.c_str(), apPassword_.c_str(), 1, false, 2) ||
      !WiFi.softAPConfig(ip, ip, IPAddress(255, 255, 255, 0))) {
    setupUnavailable("Wi-Fi setup could not start. Restart Moonpet to retry.");
    return;
  }
  // The HTTP server exists only while WiFi is in AP mode. It is stopped
  // before enabling the station interface to test a submitted network.
  httpd_config_t config = HTTPD_DEFAULT_CONFIG();
  config.max_open_sockets = 2;
  config.lru_purge_enable = true;
  config.recv_wait_timeout = 2;
  config.send_wait_timeout = 2;
  httpd_uri_t get{};
  get.uri = "/";
  get.method = HTTP_GET;
  get.handler = showForm;
  get.user_ctx = this;
  httpd_uri_t post{};
  post.uri = "/connect";
  post.method = HTTP_POST;
  post.handler = receiveForm;
  post.user_ctx = this;
  if (httpd_start(&server_, &config) != ESP_OK ||
      httpd_register_uri_handler(server_, &get) != ESP_OK ||
      httpd_register_uri_handler(server_, &post) != ESP_OK) {
    setupUnavailable("Wi-Fi setup could not open its web page. Restart Moonpet to retry.");
    return;
  }
  portalAddress_ = "http://192.168.4.1";
  statusText_ = status;
  state_ = State::Serving;
}

bool WifiSetup::stopPortal() {
  const bool stopped = !server_ || httpd_stop(server_) == ESP_OK;
  if (stopped) server_ = nullptr;
  WiFi.softAPdisconnect(true);
  return stopped;
}

void WifiSetup::setupUnavailable(const char* status) {
  stopPortal();
  WiFi.mode(WIFI_OFF);
  mbedtls_platform_zeroize(&candidate_, sizeof(candidate_));
  apPassword_ = "";
  portalAddress_ = "";
  statusText_ = status;
  state_ = State::Unavailable;
}

void WifiSetup::reconfigure() {
  if (!stopPortal() || !WiFi.mode(WIFI_AP)) {
    setupUnavailable("Wi-Fi setup could not start. Restart Moonpet to retry.");
    return;
  }
  WiFi.setAutoReconnect(false);
  if (!requests_) requests_ = xQueueCreate(1, sizeof(Credentials));
  if (!requests_) {
    setupUnavailable("Wi-Fi setup is unavailable. Restart Moonpet to retry.");
    return;
  }
  Credentials stale;
  xQueueReceive(requests_, &stale, 0);
  mbedtls_platform_zeroize(&stale, sizeof(stale));
  mbedtls_platform_zeroize(&candidate_, sizeof(candidate_));
  char name[20];
  snprintf(name, sizeof(name), "Moonpet-%06X", static_cast<unsigned>(ESP.getEfuseMac() >> 24) & 0xffffff);
  apName_ = name;
  // Wi-Fi is active while generating credentials, which seeds the hardware RNG.
  char password[13];
  constexpr char hex[] = "0123456789abcdef";
  constexpr char alphabet[] = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  uint8_t entropy[28];
  esp_fill_random(entropy, sizeof(entropy));
  for (size_t index = 0; index < 12; ++index) password[index] = alphabet[entropy[index] & 31];
  password[12] = '\0';
  for (size_t index = 0; index < 16; ++index) {
    formToken_[index * 2] = hex[entropy[index + 12] >> 4];
    formToken_[index * 2 + 1] = hex[entropy[index + 12] & 15];
  }
  formToken_[32] = '\0';
  mbedtls_platform_zeroize(entropy, sizeof(entropy));
  apPassword_ = password;
  mbedtls_platform_zeroize(password, sizeof(password));
  portalStarted_ = millis();
  openPortal("Connect your phone to the Moonpet Wi-Fi network.");
}

void WifiSetup::restoreNetwork(uint32_t now) {
  mbedtls_platform_zeroize(&candidate_, sizeof(candidate_));
  if (!stopPortal()) {
    setupUnavailable("Wi-Fi setup could not close. Restart Moonpet to retry.");
    return;
  }
  if (!valid(saved_)) {
    setupUnavailable("Wi-Fi setup expired. Restart Moonpet to reopen setup.");
    return;
  }
  apPassword_ = "";
  portalAddress_ = "";
  connectStation(saved_);
  state_ = State::Returning;
  stateStarted_ = now;
}

void WifiSetup::update(uint32_t now) {
  const bool ready = WiFi.status() == WL_CONNECTED;
  if (state_ == State::Connected) {
    if (!ready) {
      state_ = State::Reconnecting;
      stateStarted_ = now;
    }
    return;
  }
  if (state_ == State::Connecting || state_ == State::Reconnecting || state_ == State::Returning) {
    if (ready) {
      WiFi.setAutoReconnect(true);
      state_ = State::Connected;
    } else if (now - stateStarted_ >= connectTimeoutMs) {
      if (state_ == State::Returning) setupUnavailable("Wi-Fi setup expired. Restart Moonpet to reopen setup.");
      else reconfigure();
    }
    return;
  }
  if (state_ == State::Serving || state_ == State::Testing) {
    if (now - portalStarted_ >= setupTimeoutMs) {
      restoreNetwork(now);
      return;
    }
  }
  if (state_ == State::Serving && xQueueReceive(requests_, &candidate_, 0) == pdTRUE) {
    if (!stopPortal()) {
      setupUnavailable("Wi-Fi setup could not close. Restart Moonpet to retry.");
      return;
    }
    connectStation(candidate_);
    statusText_ = "Checking your Wi-Fi connection.";
    state_ = State::Testing;
    stateStarted_ = millis();
  } else if (state_ == State::Testing) {
    if (ready && WiFi.SSID() == candidate_.ssid) {
      Preferences settings;
      const bool stored = settings.begin(networkSettings, false)
          && settings.putBytes(credentialsKey, &candidate_, sizeof(candidate_)) == sizeof(candidate_);
      if (stored) {
        saved_ = candidate_;
        mbedtls_platform_zeroize(&candidate_, sizeof(candidate_));
        apPassword_ = "";
        portalAddress_ = "";
        WiFi.setAutoReconnect(true);
        state_ = State::Connected;
      } else {
        mbedtls_platform_zeroize(&candidate_, sizeof(candidate_));
        openPortal("Could not save Wi-Fi settings. Reconnect to the setup network to retry.");
      }
    } else if (now - stateStarted_ >= connectTimeoutMs) {
      mbedtls_platform_zeroize(&candidate_, sizeof(candidate_));
      openPortal("Could not join Wi-Fi. Reconnect to the setup network and check the details.");
    }
  }
}

}  // namespace moonpet
