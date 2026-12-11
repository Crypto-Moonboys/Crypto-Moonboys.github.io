#pragma once

#include <Arduino.h>
#include <esp_http_server.h>
#include <freertos/queue.h>

namespace moonpet {

class WifiSetup {
 public:
  void begin(const char* defaultSsid = "", const char* defaultPassword = "");
  void update(uint32_t now);
  void reconfigure();

  bool connected() const;
  bool inPortal() const;
  bool portalAvailable() const;
  bool canRetry() const;
  const String& apName() const { return apName_; }
  const String& apPassword() const { return apPassword_; }
  const String& portalAddress() const { return portalAddress_; }
  const String& statusText() const { return statusText_; }

 private:
  struct Credentials {
    char ssid[33] = {};
    char password[65] = {};
  };
  enum class State { Idle, Connecting, Connected, Reconnecting, Serving, Testing, Returning, Unavailable };

  static esp_err_t showForm(httpd_req_t* request);
  static esp_err_t receiveForm(httpd_req_t* request);
  static bool valid(const Credentials& credentials);
  bool parseForm(const char* data, size_t size, Credentials& credentials) const;
  void openPortal(const char* status);
  bool stopPortal();
  void connectStation(const Credentials& credentials);
  void restoreNetwork(uint32_t now);
  void setupUnavailable(const char* status);

  State state_ = State::Idle;
  uint32_t stateStarted_ = 0;
  uint32_t portalStarted_ = 0;
  Credentials saved_;
  Credentials candidate_;
  httpd_handle_t server_ = nullptr;
  QueueHandle_t requests_ = nullptr;
  String apName_;
  String apPassword_;
  String portalAddress_;
  String statusText_;
  char formToken_[33] = {};
};

}  // namespace moonpet
