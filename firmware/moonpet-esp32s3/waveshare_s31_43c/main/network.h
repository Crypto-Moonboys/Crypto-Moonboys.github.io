#pragma once

#include "esp_err.h"

namespace moonpet::s31::net {

// Call these functions from the app task. HTTP and Wi-Fi callbacks are private.
esp_err_t begin();
bool connected();
bool startSetup();
void cancelSetup();
void update();
bool setupActive();
const char* setupSsid();
const char* setupPassword();
const char* setupIp();
const char* setupMessage();

} // namespace moonpet::s31::net
