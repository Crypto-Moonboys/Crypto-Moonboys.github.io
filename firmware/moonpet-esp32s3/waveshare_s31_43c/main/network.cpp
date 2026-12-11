#include "network.h"

#include <atomic>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string_view>

#include "esp_check.h"
#include "esp_event.h"
#include "esp_http_server.h"
#include "esp_mac.h"
#include "esp_netif.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "lwip/sockets.h"
#include "nvs.h"

namespace moonpet::s31::net {
namespace {

constexpr char credentialsNamespace[] = "moonpet-wifi";
constexpr char credentialsKey[] = "v1";
constexpr char accessPointIp[] = "192.168.4.1";
constexpr char accessPointOrigin[] = "http://192.168.4.1";
constexpr int64_t connectTimeoutUs = 20LL * 1000000;
constexpr int64_t retryUs = 12LL * 1000000;
constexpr int64_t setupTimeoutUs = 10LL * 60 * 1000000;
constexpr size_t maxFormBytes = 420;

struct Credentials {
    char ssid[33]{};
    char password[65]{};
};

esp_netif_t* station = nullptr;
esp_netif_t* accessPoint = nullptr;
httpd_handle_t server = nullptr;
SemaphoreHandle_t formLock = nullptr;
std::atomic<uint32_t> ipLeaseSequence{0};
Credentials saved;
Credentials pendingForm;
Credentials trial;
bool submitted = false;  // Protected by formLock.
bool formReady = false;   // Protected by formLock.
bool setup = false;
bool trying = false;
bool wifiStarted = false;
uint32_t trialLeaseSequence = 0;
int64_t nextReconnect = 0;
int64_t trialDeadline = 0;
int64_t setupDeadline = 0;
char hotspotName[32]{};
char hotspotPassword[13]{};
char formToken[33]{};
const char* setupStatus = "";

void wipe(void* data, size_t length) {
    auto* bytes = static_cast<volatile uint8_t*>(data);
    while (length--) *bytes++ = 0;
}

int hexDigit(char value) {
    if (value >= '0' && value <= '9') return value - '0';
    if (value >= 'a' && value <= 'f') return value - 'a' + 10;
    if (value >= 'A' && value <= 'F') return value - 'A' + 10;
    return -1;
}

bool validCredentials(const Credentials& value) {
    if (!memchr(value.ssid, 0, sizeof(value.ssid)) ||
        !memchr(value.password, 0, sizeof(value.password)) || !value.ssid[0]) return false;
    for (const unsigned char ch : std::string_view(value.ssid)) {
        if (ch < 0x20 || ch == 0x7f) return false;
    }
    const auto password = std::string_view(value.password);
    if (password.empty()) return true;
    if (password.size() < 8) return false;
    for (const unsigned char ch : password) {
        if (ch < 0x20 || ch > 0x7e || (password.size() == 64 && hexDigit(static_cast<char>(ch)) < 0)) {
            return false;
        }
    }
    return true;
}

bool decodeField(std::string_view encoded, char* destination, size_t capacity) {
    size_t output = 0;
    for (size_t i = 0; i < encoded.size(); ++i) {
        unsigned char ch = encoded[i];
        if (ch == '%') {
            if (i + 2 >= encoded.size()) return false;
            const int hi = hexDigit(encoded[i + 1]);
            const int lo = hexDigit(encoded[i + 2]);
            if (hi < 0 || lo < 0) return false;
            ch = static_cast<unsigned char>(hi * 16 + lo);
            i += 2;
        } else if (ch == '+') {
            ch = ' ';
        }
        if (!ch || output + 1 >= capacity) return false;
        destination[output++] = static_cast<char>(ch);
    }
    destination[output] = 0;
    return true;
}

bool decodeForm(std::string_view body, Credentials& output) {
    bool ssid = false, password = false, token = false;
    while (!body.empty()) {
        const size_t ampersand = body.find('&');
        const std::string_view field = body.substr(0, ampersand);
        const size_t eq = field.find('=');
        if (eq == std::string_view::npos) return false;
        const auto key = field.substr(0, eq);
        const auto value = field.substr(eq + 1);
        if (key == "ssid" && !ssid) {
            ssid = decodeField(value, output.ssid, sizeof(output.ssid));
            if (!ssid) return false;
        } else if (key == "password" && !password) {
            password = decodeField(value, output.password, sizeof(output.password));
            if (!password) return false;
        } else if (key == "token" && !token) {
            if (value != formToken) return false;
            token = true;
        } else {
            return false;
        }
        if (ampersand == std::string_view::npos) break;
        body.remove_prefix(ampersand + 1);
    }
    return ssid && password && token && validCredentials(output);
}

void randomHex(char* output, size_t count) {
    constexpr char digits[] = "0123456789abcdef";
    uint8_t random[16];
    esp_fill_random(random, count / 2);
    for (size_t i = 0; i < count; ++i) {
        output[i] = digits[(i % 2 ? random[i / 2] : random[i / 2] >> 4) & 15];
    }
    output[count] = 0;
    wipe(random, sizeof(random));
}

bool fromSetupAccessPoint(httpd_req_t* request) {
    sockaddr_in local{};
    socklen_t length = sizeof(local);
    esp_netif_ip_info_t info{};
    return getsockname(httpd_req_to_sockfd(request), reinterpret_cast<sockaddr*>(&local), &length) == 0 &&
        local.sin_family == AF_INET && esp_netif_get_ip_info(accessPoint, &info) == ESP_OK &&
        info.ip.addr != 0 && local.sin_addr.s_addr == info.ip.addr;
}

void localPageHeaders(httpd_req_t* request) {
    httpd_resp_set_hdr(request, "Cache-Control", "no-store");
    httpd_resp_set_hdr(request, "X-Content-Type-Options", "nosniff");
    httpd_resp_set_hdr(request, "X-Frame-Options", "DENY");
    httpd_resp_set_hdr(request, "Content-Security-Policy",
                      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
}

esp_err_t showForm(httpd_req_t* request) {
    if (!fromSetupAccessPoint(request)) return httpd_resp_send_err(request, HTTPD_403_FORBIDDEN, nullptr);
    char page[1500];
    const int length = snprintf(page, sizeof(page), R"HTML(<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Moonpet Wi-Fi</title>
<style>body{font:16px system-ui,sans-serif;max-width:32rem;margin:2rem auto;padding:0 1rem;color:#172331}
label,input,button{display:block;margin-top:.8rem}input,button{font:inherit;padding:.6rem}input{width:90%%}</style>
<h1>Connect Moonpet to Wi-Fi</h1><p>Enter your 2.4 GHz network details. Check Moonpet's screen for the result.</p>
<form method="post" action="/join" autocomplete="off">
<input type="hidden" name="token" value="%s">
<label>Network name<input name="ssid" required maxlength="32"></label>
<label>Wi-Fi password<input name="password" type="password" maxlength="64"></label>
<p>Leave the password blank for an open network.</p><button type="submit">Connect</button></form></html>)HTML", formToken);
    if (length < 0 || static_cast<size_t>(length) >= sizeof(page)) {
        return httpd_resp_send_err(request, HTTPD_500_INTERNAL_SERVER_ERROR, nullptr);
    }
    localPageHeaders(request);
    httpd_resp_set_type(request, "text/html; charset=utf-8");
    return httpd_resp_send(request, page, length);
}

esp_err_t receiveForm(httpd_req_t* request) {
    if (!fromSetupAccessPoint(request)) return httpd_resp_send_err(request, HTTPD_403_FORBIDDEN, nullptr);
    char origin[sizeof(accessPointOrigin)]{};
    if (httpd_req_get_hdr_value_len(request, "Origin") != 0 &&
        (httpd_req_get_hdr_value_str(request, "Origin", origin, sizeof(origin)) != ESP_OK ||
         std::string_view(origin) != accessPointOrigin)) {
        return httpd_resp_send_err(request, HTTPD_403_FORBIDDEN, nullptr);
    }
    char contentType[64]{};
    constexpr std::string_view formType = "application/x-www-form-urlencoded";
    if (httpd_req_get_hdr_value_str(request, "Content-Type", contentType, sizeof(contentType)) != ESP_OK) {
        return httpd_resp_send_err(request, HTTPD_400_BAD_REQUEST, "Use the Moonpet Wi-Fi form.");
    }
    const auto mime = std::string_view(contentType).substr(0, std::string_view(contentType).find(';'));
    if (mime != formType) {
        return httpd_resp_send_err(request, HTTPD_400_BAD_REQUEST, "Use the Moonpet Wi-Fi form.");
    }
    if (request->content_len == 0 || request->content_len > maxFormBytes) {
        return httpd_resp_send_err(request, HTTPD_400_BAD_REQUEST, "Invalid form size.");
    }
    char body[maxFormBytes];
    size_t received = 0;
    const int64_t deadline = esp_timer_get_time() + 4000000;
    while (received < request->content_len && esp_timer_get_time() < deadline) {
        const int count = httpd_req_recv(request, body + received, request->content_len - received);
        if (count <= 0) break;
        received += static_cast<size_t>(count);
    }
    Credentials settings;
    const bool valid = received == request->content_len &&
        decodeForm(std::string_view(body, received), settings);
    wipe(body, sizeof(body));
    if (!valid) {
        wipe(&settings, sizeof(settings));
        return httpd_resp_send_err(request, HTTPD_400_BAD_REQUEST, "Open the setup page again and check the network name and password.");
    }

    xSemaphoreTake(formLock, portMAX_DELAY);
    const bool available = !submitted;
    if (available) {
        pendingForm = settings;
        submitted = true;
    }
    xSemaphoreGive(formLock);
    wipe(&settings, sizeof(settings));
    localPageHeaders(request);
    httpd_resp_set_type(request, "text/plain; charset=utf-8");
    const esp_err_t response = httpd_resp_sendstr(request, available
        ? "Moonpet is checking your Wi-Fi. Check its screen for the result."
        : "Moonpet is already checking a network. Wait for the screen to show the result.");
    if (available) {
        // The STA attempt may change the hotspot channel. Give the phone its
        // response before making that attempt visible to the app task.
        xSemaphoreTake(formLock, portMAX_DELAY);
        formReady = true;
        xSemaphoreGive(formLock);
    }
    return response;
}

void clearForm() {
    xSemaphoreTake(formLock, portMAX_DELAY);
    wipe(&pendingForm, sizeof(pendingForm));
    formReady = false;
    submitted = false;
    xSemaphoreGive(formLock);
}

bool startServer() {
    httpd_config_t config = HTTPD_DEFAULT_CONFIG();
    config.recv_wait_timeout = 2;
    config.send_wait_timeout = 2;
    config.max_open_sockets = 3;
    config.lru_purge_enable = true;
    if (httpd_start(&server, &config) != ESP_OK) return false;
    httpd_uri_t form{};
    form.uri = "/";
    form.method = HTTP_GET;
    form.handler = showForm;
    httpd_uri_t join{};
    join.uri = "/join";
    join.method = HTTP_POST;
    join.handler = receiveForm;
    return httpd_register_uri_handler(server, &form) == ESP_OK && httpd_register_uri_handler(server, &join) == ESP_OK;
}

esp_err_t setStation(const Credentials& settings, wifi_mode_t mode) {
    wifi_config_t config{};
    memcpy(config.sta.ssid, settings.ssid, strlen(settings.ssid));
    memcpy(config.sta.password, settings.password, strlen(settings.password));
    config.sta.threshold.authmode = settings.password[0] ? WIFI_AUTH_WPA_PSK : WIFI_AUTH_OPEN;
    config.sta.pmf_cfg.capable = true;
    esp_err_t result = esp_wifi_set_mode(mode);
    if (result == ESP_OK) result = esp_wifi_set_config(WIFI_IF_STA, &config);
    wipe(&config, sizeof(config));
    if (result == ESP_OK) result = esp_wifi_connect();
    return result;
}

bool stationHasIp(const Credentials& settings) {
    wifi_ap_record_t association{};
    esp_netif_ip_info_t info{};
    return esp_wifi_sta_get_ap_info(&association) == ESP_OK &&
        strncmp(reinterpret_cast<const char*>(association.ssid), settings.ssid, 32) == 0 &&
        esp_netif_get_ip_info(station, &info) == ESP_OK && info.ip.addr != 0;
}

void gotIp(void*, esp_event_base_t, int32_t, void* data) {
    const auto* event = static_cast<const ip_event_got_ip_t*>(data);
    if (event && event->esp_netif == station && event->ip_info.ip.addr) {
        ipLeaseSequence.fetch_add(1, std::memory_order_relaxed);
    }
}

bool persist(const Credentials& settings) {
    nvs_handle_t handle;
    if (nvs_open(credentialsNamespace, NVS_READWRITE, &handle) != ESP_OK) return false;
    const bool success = nvs_set_blob(handle, credentialsKey, &settings, sizeof(settings)) == ESP_OK &&
        nvs_commit(handle) == ESP_OK;
    nvs_close(handle);
    return success;
}

void restoreSaved() {
    esp_wifi_set_mode(WIFI_MODE_STA);
    if (!wifiStarted) wifiStarted = esp_wifi_start() == ESP_OK;
    if (wifiStarted && saved.ssid[0]) setStation(saved, WIFI_MODE_STA);
    nextReconnect = esp_timer_get_time() + retryUs;
}

void finishSetup(bool keepConnection) {
    if (server) {
        httpd_stop(server);
        server = nullptr;
    }
    clearForm();
    wipe(hotspotPassword, sizeof(hotspotPassword));
    wipe(formToken, sizeof(formToken));
    wipe(&trial, sizeof(trial));
    setup = trying = false;
    if (keepConnection) {
        // Keep the DHCP lease from the confirmed STA association.
        esp_wifi_set_mode(WIFI_MODE_STA);
        nextReconnect = esp_timer_get_time() + retryUs;
    } else {
        esp_wifi_set_mode(WIFI_MODE_AP);  // Drop any uncommitted STA attempt.
        restoreSaved();
    }
}

void failTrial(const char* message) {
    esp_wifi_set_mode(WIFI_MODE_AP);
    trying = false;
    wipe(&trial, sizeof(trial));
    clearForm();
    setupStatus = message;
}

} // namespace

esp_err_t begin() {
    formLock = xSemaphoreCreateMutex();
    if (!formLock) return ESP_ERR_NO_MEM;
    ESP_RETURN_ON_ERROR(esp_netif_init(), "moonpet_wifi", "Could not initialize networking");
    const esp_err_t eventLoop = esp_event_loop_create_default();
    if (eventLoop != ESP_OK && eventLoop != ESP_ERR_INVALID_STATE) return eventLoop;
    station = esp_netif_create_default_wifi_sta();
    accessPoint = esp_netif_create_default_wifi_ap();
    if (!station || !accessPoint) return ESP_ERR_NO_MEM;
    wifi_init_config_t config = WIFI_INIT_CONFIG_DEFAULT();
    ESP_RETURN_ON_ERROR(esp_wifi_init(&config), "moonpet_wifi", "Could not initialize Wi-Fi");
    ESP_RETURN_ON_ERROR(esp_wifi_set_storage(WIFI_STORAGE_RAM), "moonpet_wifi", "Could not configure Wi-Fi storage");
    ESP_RETURN_ON_ERROR(esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, gotIp, nullptr),
                        "moonpet_wifi", "Could not register Wi-Fi events");
    nvs_handle_t handle;
    if (nvs_open(credentialsNamespace, NVS_READONLY, &handle) == ESP_OK) {
        size_t length = sizeof(saved);
        if (nvs_get_blob(handle, credentialsKey, &saved, &length) != ESP_OK ||
            length != sizeof(saved) || !validCredentials(saved)) wipe(&saved, sizeof(saved));
        nvs_close(handle);
    }
    restoreSaved();
    if (!wifiStarted) return ESP_FAIL;
    return (saved.ssid[0] || startSetup()) ? ESP_OK : ESP_FAIL;
}

bool startSetup() {
    if (setup) return true;
    uint8_t mac[6];
    if (esp_read_mac(mac, ESP_MAC_WIFI_SOFTAP) != ESP_OK) return false;
    snprintf(hotspotName, sizeof(hotspotName), "Moonpet-%02X%02X", mac[4], mac[5]);
    randomHex(hotspotPassword, sizeof(hotspotPassword) - 1);
    randomHex(formToken, sizeof(formToken) - 1);
    clearForm();

    // Install the protected AP settings before starting the radio in AP mode.
    wifi_config_t config{};
    memcpy(config.ap.ssid, hotspotName, strlen(hotspotName));
    config.ap.ssid_len = strlen(hotspotName);
    memcpy(config.ap.password, hotspotPassword, strlen(hotspotPassword));
    config.ap.authmode = WIFI_AUTH_WPA2_PSK;
    config.ap.channel = 1;
    config.ap.max_connection = 2;
    if (esp_wifi_stop() != ESP_OK) {
        wipe(&config, sizeof(config));
        return false;
    }
    wifiStarted = false;
    const bool started = esp_wifi_set_mode(WIFI_MODE_AP) == ESP_OK &&
        esp_wifi_set_config(WIFI_IF_AP, &config) == ESP_OK && esp_wifi_start() == ESP_OK;
    wipe(&config, sizeof(config));
    wifiStarted = started;
    if (!started || !startServer()) {
        finishSetup(false);
        return false;
    }
    setup = true;
    setupDeadline = esp_timer_get_time() + setupTimeoutUs;
    setupStatus = "Connect your phone to Moonpet Wi-Fi, then open the local setup address.";
    return true;
}

void cancelSetup() {
    if (setup) finishSetup(false);
}

void update() {
    const int64_t now = esp_timer_get_time();
    if (!setup) {
        if (saved.ssid[0] && !stationHasIp(saved) && now >= nextReconnect) restoreSaved();
        return;
    }
    if (now >= setupDeadline) {
        finishSetup(false);
        return;
    }
    if (!trying) {
        xSemaphoreTake(formLock, portMAX_DELAY);
        const bool ready = formReady;
        if (ready) {
            trial = pendingForm;
            wipe(&pendingForm, sizeof(pendingForm));
            formReady = false;
        }
        xSemaphoreGive(formLock);
        if (!ready) return;
        trialLeaseSequence = ipLeaseSequence.load(std::memory_order_relaxed);
        const esp_err_t result = setStation(trial, WIFI_MODE_APSTA);
        if (result != ESP_OK) {
            failTrial("Could not start Wi-Fi. Reopen the phone form and try again.");
            return;
        }
        trying = true;
        trialDeadline = now + connectTimeoutUs;
        setupStatus = "Checking your Wi-Fi. The setup hotspot may briefly disconnect.";
    }
    if (ipLeaseSequence.load(std::memory_order_relaxed) != trialLeaseSequence && stationHasIp(trial)) {
        if (persist(trial)) {
            saved = trial;
            finishSetup(true);
        } else {
            failTrial("Wi-Fi connected, but Moonpet could not save it. Try again.");
        }
    } else if (now >= trialDeadline) {
        failTrial("Could not join the network. Check the password and use 2.4 GHz, then try again.");
    }
}

bool connected() { return !setup && saved.ssid[0] && stationHasIp(saved); }
bool setupActive() { return setup; }
const char* setupSsid() { return hotspotName; }
const char* setupPassword() { return hotspotPassword; }
const char* setupIp() { return accessPointIp; }
const char* setupMessage() { return setupStatus; }

} // namespace moonpet::s31::net
