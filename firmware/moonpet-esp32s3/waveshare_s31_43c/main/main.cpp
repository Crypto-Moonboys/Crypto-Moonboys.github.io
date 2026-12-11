#include <array>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <memory>
#include <string>
#include <strings.h>
#include <utility>

#include "cJSON.h"
#include "esp_heap_caps.h"
#include "esp_http_client.h"
#include "esp_log.h"
#include "esp_netif_sntp.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "mbedtls/base64.h"
#include "nvs.h"
#include "nvs_flash.h"

#include "hardware.h"
#include "moonpet_protocol.h"
#include "moonpet_roots.h"
#include "network.h"

namespace {

namespace board = moonpet::s31::hardware;
namespace net = moonpet::s31::net;
using board::Page;

constexpr char apiRoot[] = "https://api.cryptomoonboys.com/telegram-pets/device";
constexpr char tag[] = "moonpet";
constexpr uint32_t pollMs = 30000;
constexpr uint32_t retryMs = 5000;
constexpr uint32_t companionDataMs = 5 * 60 * 1000;
constexpr size_t jsonLimit = 4096;
constexpr std::time_t firstTrustedTime = 1735689600;
constexpr char pairingUrl[] = "https://cryptomoonboys.com/moonpet-device.html";

struct CompanionPage {
  const char* title;
  const char* key;
  const char* phoneUrl;
};

constexpr std::array<CompanionPage, 5> pages{{
    {"Today", "today", "https://cryptomoonboys.com/my-moonboy.html"},
    {"Moonpet", "", "https://cryptomoonboys.com/moonpet-game.html"},
    {"Games", "games", "https://cryptomoonboys.com/games/"},
    {"Wiki", "wiki", "https://cryptomoonboys.com/search.html"},
    {"My World", "world", "https://cryptomoonboys.com/my-moonboy.html#mm-community-wiki"},
}};

struct CompanionItem {
  std::string title;
  std::string detail;
  std::string url;
  std::string world;
};

const CompanionPage& pageInfo(Page page) { return pages[static_cast<size_t>(page)]; }

std::string safePhoneUrl(std::string url) {
  const bool approved = url.find("https://cryptomoonboys.com/") == 0 ||
      url.find("https://www.cryptomoonboys.com/") == 0 ||
      url.find("https://github.com/Crypto-Moonboys/Crypto-Moonboys.github.io/") == 0 ||
      url == "https://waxpblockchain.com/games/tag-digger/";
  if (!approved || url.size() > 280) return {};
  for (const unsigned char ch : url) {
    if (ch <= 32 || ch >= 127 || ch == '\\') return {};
  }
  return url;
}

std::string safeWorld(std::string world) {
  if (world.size() > 100) return {};
  for (const auto ch : world) {
    if (!(ch >= 'a' && ch <= 'z') && !(ch >= '0' && ch <= '9') && ch != '-' && ch != '_') return {};
  }
  return world;
}

std::string shortened(std::string value, size_t maxBytes) {
  if (value.size() <= maxBytes) return value;
  while ((static_cast<unsigned char>(value[maxBytes]) & 0xc0) == 0x80) --maxBytes;
  return value.substr(0, maxBytes) + "...";
}

uint32_t nowMs() {
  return static_cast<uint32_t>(esp_timer_get_time() / 1000);
}

struct FreeBytes {
  void operator()(uint8_t* bytes) const { heap_caps_free(bytes); }
};
using Bytes = std::unique_ptr<uint8_t[], FreeBytes>;
using Json = std::unique_ptr<cJSON, decltype(&cJSON_Delete)>;
using JsonString = std::unique_ptr<char, decltype(&cJSON_free)>;

Bytes psram(size_t size) {
  return Bytes(static_cast<uint8_t*>(heap_caps_malloc(size, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT)));
}

const cJSON* field(const cJSON* object, const char* name) {
  return cJSON_GetObjectItemCaseSensitive(object, name);
}

std::string textField(const cJSON* object, const char* name, const char* fallback = "") {
  const auto* text = cJSON_GetStringValue(field(object, name));
  return text ? text : fallback;
}

bool safeToken(const std::string& token) {
  if (token.size() != 69 || token.compare(0, 5, "mps3_") != 0) return false;
  for (size_t index = 5; index < token.size(); ++index) {
    const auto ch = token[index];
    if (!(ch >= '0' && ch <= '9') && !(ch >= 'a' && ch <= 'f')) return false;
  }
  return true;
}

bool safePairingCode(const std::string& code) {
  if (code.size() != 8) return false;
  constexpr char alphabet[] = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  for (const auto ch : code) {
    if (ch == '\0' || !strchr(alphabet, ch)) return false;
  }
  return true;
}

struct HttpResponse {
  explicit HttpResponse(size_t limit) : bytes(psram(limit + 1)), capacity(limit) {}

  Bytes bytes;
  size_t capacity;
  size_t received = 0;
  int status = 0;
  bool octets = false;
  bool sampleRate16k = false;
  bool overflowed = false;

  static esp_err_t onEvent(esp_http_client_event_t* event) {
    auto& response = *static_cast<HttpResponse*>(event->user_data);
    if (event->event_id == HTTP_EVENT_ON_HEADER && event->header_key && event->header_value) {
      if (strcasecmp(event->header_key, "Content-Type") == 0) {
        constexpr char mime[] = "application/octet-stream";
        const auto* value = event->header_value;
        response.octets = strncasecmp(value, mime, sizeof(mime) - 1) == 0 &&
            (value[sizeof(mime) - 1] == '\0' || value[sizeof(mime) - 1] == ';');
      } else if (strcasecmp(event->header_key, "X-Moonpet-Sample-Rate") == 0) {
        response.sampleRate16k = strcmp(event->header_value, "16000") == 0;
      }
    } else if (event->event_id == HTTP_EVENT_ON_DATA) {
      if (event->data_len < 0 || static_cast<size_t>(event->data_len) > response.capacity - response.received) {
        response.overflowed = true;
        return ESP_FAIL;
      }
      memcpy(response.bytes.get() + response.received, event->data, event->data_len);
      response.received += static_cast<size_t>(event->data_len);
    }
    return ESP_OK;
  }
};

HttpResponse post(const char* route, const std::string& token, const char* body, size_t size,
                  size_t responseLimit = jsonLimit) {
  HttpResponse response(responseLimit);
  if (!response.bytes || !net::connected() || std::time(nullptr) < firstTrustedTime) return response;
  const std::string url = std::string(apiRoot) + route;
  const std::string authorization = token.empty() ? std::string{} : "Bearer " + token;
  esp_http_client_config_t config{};
  config.url = url.c_str();
  config.cert_pem = moonpetRootCertificates;
  config.method = HTTP_METHOD_POST;
  config.timeout_ms = strcmp(route, "/confirm") == 0 ? 35000 : 16000;
  config.disable_auto_redirect = true;
  config.event_handler = HttpResponse::onEvent;
  config.user_data = &response;
  const auto client = esp_http_client_init(&config);
  if (!client) return response;
  const bool configured = esp_http_client_set_header(client, "Content-Type", "application/json") == ESP_OK &&
      (authorization.empty() || esp_http_client_set_header(client, "Authorization", authorization.c_str()) == ESP_OK) &&
      esp_http_client_set_post_field(client, body, static_cast<int>(size)) == ESP_OK;
  if (configured && esp_http_client_perform(client) == ESP_OK &&
      !response.overflowed && esp_http_client_is_complete_data_received(client)) {
    response.status = esp_http_client_get_status_code(client);
    response.bytes[response.received] = 0;
  }
  esp_http_client_cleanup(client);
  return response;
}

struct Reply {
  int status = 0;
  Json data{nullptr, cJSON_Delete};
  bool ok() const { return status == 200 && cJSON_IsTrue(field(data.get(), "ok")); }

  std::string summary(const char* fallback) const {
    return status == 429 ? "Too many requests. Wait a minute and try again." :
        textField(data.get(), "summary", fallback);
  }
};

Reply postJson(const char* route, const std::string& token, const char* body = "{}", size_t length = 0) {
  auto response = post(route, token, body, length ? length : strlen(body));
  Reply reply;
  reply.status = response.status;
  if (response.status && response.received) {
    reply.data.reset(cJSON_ParseWithLengthOpts(reinterpret_cast<const char*>(response.bytes.get()),
                                             response.received + 1, nullptr, true));
  }
  return reply;
}

JsonString stringBody(const char* key, const std::string& value) {
  Json body(cJSON_CreateObject(), cJSON_Delete);
  if (!body || !cJSON_AddStringToObject(body.get(), key, value.c_str())) return JsonString(nullptr, cJSON_free);
  return JsonString(cJSON_PrintUnformatted(body.get()), cJSON_free);
}

class MoonpetApp {
 public:
  void start() {
    if (nvs_open("moonpet", NVS_READWRITE, &storage_) == ESP_OK) {
      storageOpen_ = true;
      char saved[129]{};
      size_t size = sizeof(saved);
      if (nvs_get_str(storage_, "device", saved, &size) == ESP_OK && safeToken(saved)) {
        token_ = saved;
        paired_ = true;
      }
    }
    recording_ = psram(moonpet::wavHeaderBytes + moonpet::maxSamples * sizeof(int16_t));
    if (net::begin() != ESP_OK) {
      show(board::Screen::Status, "Wi-Fi unavailable", "Wi-Fi could not start. Restart Moonpet.");
      return;
    }
    networkStarted_ = true;
    show(board::Screen::Status, "Moonpet", "Connecting to Wi-Fi...", false, true);
  }

  void tick() {
    if (!networkStarted_) return;
    net::update();
    if (net::setupActive()) {
      if (!showingSetup_) {
        showingSetup_ = true;
        portalMessage_.clear();
        approval_ = {};
        clearCompanion();
      }
      const std::string message = std::string("On your phone, join ") + net::setupSsid() +
          "\nHotspot password: " + net::setupPassword() + "\nOpen http://" + net::setupIp() +
          "\n\n" + net::setupMessage();
      if (message != portalMessage_) {
        portalMessage_ = message;
        show(board::Screen::Setup, "Connect Moonpet to Wi-Fi", portalMessage_, false, true);
      }
      board::Action action;
      if (board::readAction(action) && action == board::Action::Cancel) net::cancelSetup();
      return;
    }
    if (showingSetup_) {
      showingSetup_ = false;
      online_ = false;
      show(board::Screen::Status, "Moonpet", "Connecting to Wi-Fi...", false, true);
    }

    if (net::connected() && !sntpStarted_) {
      esp_sntp_config_t config = ESP_NETIF_SNTP_DEFAULT_CONFIG("time.cloudflare.com");
      sntpStarted_ = esp_netif_sntp_init(&config) == ESP_OK;
    }
    const bool connected = net::connected() && std::time(nullptr) >= firstTrustedTime;
    if (online_ && !connected) {
      if (screen_ == board::Screen::Listening) board::endMic();
      approval_ = {};
      clearCompanion();
      online_ = false;
      show(board::Screen::Status, "Moonpet offline", "Waiting for Wi-Fi and a secure clock.", false, true);
    }
    if (!online_ && connected) nextPoll_ = nowMs();
    online_ = connected;

    board::Action action;
    if (board::readAction(action)) dispatch(action);
    if (!online_) return;
    if (screen_ == board::Screen::Listening) {
      recordFrame();
    } else if (screen_ != board::Screen::Unlink && moonpet::deadlineReached(nowMs(), nextPoll_)) {
      poll(false);
    }
    if (screen_ == board::Screen::Approval && !approval_.valid(petId_, nowMs())) {
      approval_ = {};
      showPet("Ask for a fresh care plan.");
    }
  }

 private:
  void show(board::Screen screen, const std::string& title, const std::string& text,
            bool talkAvailable = false, bool controlsAvailable = false, const char* qrUrl = nullptr) {
    screen_ = screen;
    const bool navigation = paired_ && online_ && screen == board::Screen::Status;
    const bool phone = navigation || (screen == board::Screen::Answer && !answerUrl_.empty());
    board::show({screen, title.c_str(), text.c_str(), talkAvailable, controlsAvailable, phase_ == "egg",
                 page_, navigation, nullptr, 0, false, false, phone, qrUrl});
  }

  void showPet(const std::string& text) {
    show(board::Screen::Status, petTitle_, text, !petId_.empty() && online_, true);
  }

  void clearIdentity() {
    if (storageOpen_) {
      nvs_erase_key(storage_, "device");
      nvs_commit(storage_);
    }
    paired_ = false;
    token_.clear();
    petId_.clear();
    petTitle_ = "Moonpet";
    petSummary_.clear();
    phase_.clear();
    page_ = Page::Moonpet;
    clearCompanion();
    approval_ = {};
    nextPoll_ = nowMs() + retryMs;
    show(board::Screen::Status, "Moonpet", "Device unlinked. Starting pairing again.", false, true);
  }

  bool revoked(int status) {
    if (status != 401) return false;
    clearIdentity();
    return true;
  }

  bool readPet(bool updateView) {
    const auto response = postJson("/state", token_);
    if (revoked(response.status)) return false;
    if (!response.ok()) {
      approval_ = {};
      petId_.clear();
      phase_.clear();
      show(board::Screen::Status, "Sync unavailable",
           response.status == 403 ? "Live Moonpet requires Telegram group membership. Your device is still paired." :
               response.summary("Cannot read your live pet. Trying again shortly."), false, true);
      return false;
    }
    const auto* pet = field(response.data.get(), "pet");
    const auto selected = textField(pet, "id");
    const bool changed = selected != petId_;
    const bool reviewing = !changed && approval_.valid(selected, nowMs());
    if (!reviewing) approval_ = {};
    petId_ = selected;
    petTitle_ = textField(pet, "name", "Moonpet");
    phase_ = textField(pet, "phase");
    const auto* level = field(pet, "level");
    if (cJSON_IsNumber(level) && level->valueint > 0 && level->valueint <= 999) {
      petTitle_ += " Lv " + std::to_string(level->valueint);
    }
    petSummary_ = response.summary("Open Moonpet in Telegram to adopt a pet.");
    if (moonpet::shouldRefreshPetStatus(updateView, changed, reviewing)) showPet(petSummary_);
    return true;
  }

  void poll(bool manual = true) {
    if (paired_) {
      if (page_ != Page::Moonpet) {
        if (manual) readCompanion();
        else checkCompanionScope();
      } else {
        const bool refreshed = readPet(true);
        nextPoll_ = nowMs() + (paired_ && refreshed ? pollMs : retryMs);
      }
      return;
    }
    if (token_.empty() || moonpet::deadlineReached(nowMs(), pairExpires_)) {
      const auto response = postJson("/pair/start", {});
      const auto candidate = textField(response.data.get(), "device_token");
      const auto code = textField(response.data.get(), "code");
      const auto* expiry = field(response.data.get(), "expires_in");
      if (response.ok() && safeToken(candidate) && safePairingCode(code) &&
          cJSON_IsNumber(expiry) && expiry->valueint > 0 && expiry->valueint <= 300) {
        token_ = candidate;
        pairExpires_ = nowMs() + static_cast<uint32_t>(expiry->valueint) * 1000;
        show(board::Screen::Pairing, "Pair Moonpet", code + "\n\nScan with your phone or open " + pairingUrl +
             "\nSign in with Telegram and enter this code.", false, true, pairingUrl);
      } else {
        token_.clear();
        show(board::Screen::Status, "Pairing unavailable",
             response.summary("Could not start pairing. Trying again shortly."), false, true);
      }
    } else {
      const auto reply = postJson("/pair/status", token_);
      if (reply.ok() && textField(reply.data.get(), "status") == "paired") {
        paired_ = true;
        accountAccess_ = cJSON_IsTrue(field(reply.data.get(), "account_access"));
        const bool saved = storageOpen_ && nvs_set_str(storage_, "device", token_.c_str()) == ESP_OK &&
            nvs_commit(storage_) == ESP_OK;
        if (readPet(true) && !saved) showPet("Device paired for this power cycle. Storage was unavailable.");
      } else if (reply.status == 401) {
        token_.clear();
      }
    }
    nextPoll_ = nowMs() + (paired_ ? pollMs : retryMs);
  }

  void clearCompanion() {
    items_ = {};
    itemCount_ = 0;
    more_ = false;
    accountAccess_ = false;
    companionLoaded_ = false;
    wikiWorld_.clear();
    answer_.clear();
    answerUrl_.clear();
    notice_.clear();
    phoneFromAnswer_ = false;
  }

  bool privateScreen() const { return page_ == Page::Today || page_ == Page::World; }

  void checkCompanionScope() {
    const auto reply = postJson("/pair/status", token_);
    if (revoked(reply.status)) return;
    if (!reply.ok() || textField(reply.data.get(), "status") != "paired") {
      if (privateScreen() || accountAccess_) {
        clearCompanion();
        notice_ = "Could not check device access. Tap Sync now to retry.";
        showCompanion();
      }
      nextPoll_ = nowMs() + retryMs;
      return;
    }
    const bool access = cJSON_IsTrue(field(reply.data.get(), "account_access"));
    if (!access && privateScreen()) {
      if (accountAccess_ || !companionLoaded_) {
        clearCompanion();
        companionLoaded_ = true;
        notice_ = "Allow account access on your phone to sync this screen.";
        showCompanion();
      }
    } else if (!companionLoaded_ || accountAccess_ != access ||
               (screen_ == board::Screen::Companion && moonpet::deadlineReached(nowMs(), nextCompanionData_))) {
      if (!access && accountAccess_) {
        clearCompanion();
        notice_ = "Updating your device access...";
        showCompanion();
      }
      readCompanion();
      return;
    }
    nextPoll_ = nowMs() + pollMs;
  }

  void showCompanion() {
    const bool talk = accountAccess_ &&
        ((page_ == Page::Today && itemCount_) || page_ == Page::Wiki);
    std::array<board::Item, 3> rows{};
    for (size_t index = 0; index < itemCount_; ++index) {
      const auto& item = items_[index];
      rows[index] = {item.title.c_str(), item.detail.c_str(), !item.url.empty() || !item.world.empty(),
                    !wikiWorld_.empty() && item.world == wikiWorld_};
    }
    screen_ = board::Screen::Companion;
    board::show({screen_, pageInfo(page_).title, notice_.c_str(), talk, true, false,
                 page_, paired_ && online_, rows.data(), itemCount_, pageIndex_ > 0, more_, true});
  }

  bool readCompanion() {
    const auto& page = pageInfo(page_);
    auto context = wikiWorld_;
    clearCompanion();
    const std::string body = std::string("{\"screen\":\"") + page.key + "\",\"page\":" +
        std::to_string(pageIndex_) + "}";
    const auto reply = postJson("/companion", token_, body.c_str());
    if (revoked(reply.status)) return false;
    if (!reply.ok() || textField(reply.data.get(), "screen") != page.key) {
      notice_ = reply.summary("Sync unavailable. Use Open on phone or try Sync now.");
      nextPoll_ = nowMs() + retryMs;
      showCompanion();
      return false;
    }
    accountAccess_ = cJSON_IsTrue(field(reply.data.get(), "account_access"));
    more_ = (!privateScreen() || accountAccess_) && cJSON_IsTrue(field(reply.data.get(), "more"));
    notice_ = textField(reply.data.get(), "notice");
    const auto* rows = field(reply.data.get(), "items");
    if ((!privateScreen() || accountAccess_) && cJSON_IsArray(rows)) {
      const cJSON* row;
      cJSON_ArrayForEach(row, rows) {
        if (itemCount_ == items_.size()) break;
        auto title = shortened(textField(row, "title"), 160);
        if (title.empty()) continue;
        auto world = page_ == Page::Wiki ? safeWorld(textField(row, "world")) : "";
        if (world == context) wikiWorld_ = world;
        items_[itemCount_++] = {std::move(title), shortened(textField(row, "detail"), 240),
                               safePhoneUrl(textField(row, "url")), std::move(world)};
      }
    }
    if (!itemCount_ && notice_.empty()) notice_ = "Nothing to show here yet.";
    companionLoaded_ = true;
    nextPoll_ = nowMs() + pollMs;
    nextCompanionData_ = nowMs() + companionDataMs;
    showCompanion();
    return true;
  }

  void selectPage(Page page) {
    page_ = page;
    pageIndex_ = 0;
    approval_ = {};
    clearCompanion();
    if (page_ == Page::Moonpet) {
      show(board::Screen::Status, "Moonpet", "Syncing your pet...", false, true);
    } else {
      notice_ = "Syncing...";
      showCompanion();
    }
    poll();
  }

  void phoneHandoff(const std::string& title, const std::string& url) {
    phoneFromAnswer_ = screen_ == board::Screen::Answer;
    const auto selected = url.empty() ? pageInfo(page_).phoneUrl : url;
    show(board::Screen::Phone, title, "Scan the QR code with your phone.\n\n" + selected,
         false, true, selected.c_str());
  }

  bool speak(const char* route, const std::string& text) {
    const auto body = stringBody("text", text);
    if (!paired_ || text.empty() || !body) return false;
    auto audio = post(route, token_, body.get(), strlen(body.get()), moonpet::maxReplyBytes);
    if (revoked(audio.status)) return false;
    return audio.status == 200 && audio.octets && audio.sampleRate16k &&
        moonpet::validSpeech(audio.received) &&
        board::play(reinterpret_cast<const int16_t*>(audio.bytes.get()), audio.received / 2);
  }

  void sayToday() {
    if (!readCompanion() || !accountAccess_ || !itemCount_) return;
    std::string text = "Today.";
    for (size_t index = 0; index < itemCount_; ++index) text += " " + items_[index].title + ".";
    show(board::Screen::Speaking, pageInfo(page_).title, text);
    const bool spoken = speak("/companion/speak", shortened(std::move(text), 390));
    if (paired_) {
      if (spoken) {
        showCompanion();
      } else {
        answer_.clear();
        answerUrl_.clear();
        show(board::Screen::Answer, "Today", "Spoken reply unavailable. Tap Back to read today's items.", false, true);
      }
      nextPoll_ = nowMs() + pollMs;
    }
  }

  void askWiki(const std::string& question) {
    Json body(cJSON_CreateObject(), cJSON_Delete);
    if (!body || !cJSON_AddStringToObject(body.get(), "question", question.c_str()) ||
        (!wikiWorld_.empty() && !cJSON_AddStringToObject(body.get(), "world", wikiWorld_.c_str()))) {
      showCompanionError("Could not prepare the Wiki question. Try again.");
      return;
    }
    JsonString encoded(cJSON_PrintUnformatted(body.get()), cJSON_free);
    if (!encoded) {
      showCompanionError("Could not prepare the Wiki question. Try again.");
      return;
    }
    const auto reply = postJson("/wiki-ask", token_, encoded.get());
    if (revoked(reply.status)) return;
    answer_ = reply.ok() ? textField(reply.data.get(), "answer") : "";
    answerUrl_.clear();
    if (answer_.empty()) {
      showCompanionError(reply.summary("No published answer found. Open Wiki on your phone to search."));
      return;
    }
    const auto* sources = field(reply.data.get(), "sources");
    if (cJSON_IsArray(sources)) {
      const cJSON* source;
      cJSON_ArrayForEach(source, sources) {
        answerUrl_ = safePhoneUrl(textField(source, "url"));
        if (!answerUrl_.empty()) break;
      }
    }
    show(board::Screen::Speaking, "Wiki", shortened(answer_, 450));
    speak("/companion/speak", shortened(answer_, 390));
    if (paired_) {
      showAnswer();
      nextPoll_ = nowMs() + pollMs;
    }
  }

  void showAnswer() {
    show(board::Screen::Answer, pageInfo(page_).title, shortened(answer_, 850), false, true);
  }

  void showCompanionError(const std::string& message) {
    answer_ = message;
    answerUrl_.clear();
    showAnswer();
    nextPoll_ = nowMs() + pollMs;
  }

  void playReply(const std::string& text) {
    const bool reviewing = approval_.valid(petId_, nowMs());
    if (paired_ && !text.empty()) {
      show(board::Screen::Speaking, petTitle_, text);
      speak("/speak", text);
      if (!paired_) return;
    }
    if (reviewing && approval_.valid(petId_, nowMs())) {
      show(board::Screen::Approval, petTitle_, text, false, true);
    } else {
      approval_ = {};
      showPet(reviewing ? "Ask for a fresh care plan." : text);
    }
    nextPoll_ = nowMs() + pollMs;
  }

  void processTranscript(const std::string& text) {
    using moonpet::Intent;
    const auto intent = moonpet::intentForTranscript(text);
    if (intent == Intent::Status) {
      if (readPet(false)) playReply(petSummary_);
      return;
    }
    if (intent == Intent::Unknown) {
      playReply("Ask how I am, what's left today, or for recommended daily care.");
      return;
    }
    if (intent == Intent::Plan) {
      const auto shownPet = petId_;
      if (!readPet(false)) return;
      if (shownPet != petId_) {
        playReply("The selected pet changed. Ask again for the pet on screen.");
        return;
      }
    }
    const auto reply = postJson(intent == Intent::Plan ? "/plan" : "/remaining", token_);
    if (revoked(reply.status)) return;
    if (intent == Intent::Plan && reply.ok()) {
      const auto plan = textField(reply.data.get(), "plan_id");
      if (!plan.empty()) {
        if (textField(reply.data.get(), "pet_id") != petId_) {
          readPet(true);
          if (paired_) playReply("The selected pet changed. Ask again for the pet on screen.");
          return;
        }
        approval_.planId = plan;
        approval_.petId = petId_;
        approval_.until = nowMs() + 100000;
      }
    }
    playReply(reply.summary("Could not read daily care. Try again."));
  }

  void finishRecording() {
    board::endMic();
    const bool wiki = page_ == Page::Wiki;
    if (recorded_ < moonpet::frameSamples * 5 || !moonpet::writeWavHeader(recording_.get(), recorded_)) {
      recordingError("Hold Talk a little longer, then let go.");
      return;
    }
    constexpr char prefix[] = "{\"mime_type\":\"audio/wav\",\"audio_base64\":\"";
    const size_t before = sizeof(prefix) - 1;
    const size_t wavBytes = moonpet::wavHeaderBytes + recorded_ * sizeof(int16_t);
    const size_t base64Bytes = 4 * ((wavBytes + 2) / 3);
    auto body = psram(before + base64Bytes + 2);
    size_t written = 0;
    if (!body || mbedtls_base64_encode(body.get() + before, base64Bytes + 1, &written,
                                      recording_.get(), wavBytes) != 0 || written != base64Bytes) {
      recordingError("Could not prepare the recording. Try again.");
      return;
    }
    memcpy(body.get(), prefix, before);
    body[before + written] = '"';
    body[before + written + 1] = '}';
    show(board::Screen::Thinking, wiki ? pageInfo(page_).title : petTitle_, "Checking your request...");
    const auto reply = postJson(wiki ? "/companion/transcribe" : "/transcribe", token_,
                                reinterpret_cast<const char*>(body.get()), before + written + 2);
    if (revoked(reply.status)) return;
    const auto transcript = textField(reply.data.get(), "text");
    if (!reply.ok() || transcript.empty()) {
      if (wiki) showCompanionError(reply.summary("I could not hear that. Try again."));
      else playReply(reply.summary("I could not hear that. Try again."));
    } else if (wiki) {
      askWiki(shortened(transcript, 420));
    } else {
      processTranscript(transcript);
    }
  }

  void recordingError(const std::string& message) {
    if (page_ == Page::Wiki) showCompanionError(message);
    else showPet(message);
  }

  void recordFrame() {
    if (!board::talkHeld() || recorded_ >= moonpet::maxSamples) {
      finishRecording();
      return;
    }
    auto* samples = reinterpret_cast<int16_t*>(recording_.get() + moonpet::wavHeaderBytes);
    if (!board::readMic(samples + recorded_, moonpet::frameSamples)) {
      board::endMic();
      recordingError("The microphone stopped. Try holding Talk again.");
      return;
    }
    recorded_ += moonpet::frameSamples;
  }

  void confirm() {
    // Re-read the current pet before sending a plan, and never infer approval
    // from what was said into the microphone.
    const auto source = petId_;
    if (!readPet(false) || petId_.empty() || petId_ != source) return;
    const auto plan = approval_.take(petId_, nowMs());
    const auto body = stringBody("plan_id", plan);
    if (plan.empty() || !body) {
      showPet("Ask for a fresh care plan.");
      return;
    }
    show(board::Screen::Thinking, petTitle_, "Saving approved care...");
    const auto reply = postJson("/confirm", token_, body.get());
    if (!revoked(reply.status)) {
      playReply(reply.summary("Care could not be confirmed. Check your pet before asking again."));
    }
  }

  void dispatch(board::Action action) {
    using board::Action;
    using board::Screen;
    if (action == Action::WiFi && (screen_ == Screen::Status || screen_ == Screen::Pairing ||
                                  screen_ == Screen::Companion)) {
      approval_ = {};
      if (net::startSetup()) {
        online_ = false;
      } else {
        show(Screen::Status, "Wi-Fi setup unavailable", "Try again.", false, true);
      }
      return;
    }
    if (!online_) return;
    const bool companionView = screen_ == Screen::Companion;
    const bool navigation = paired_ && (screen_ == Screen::Status || companionView);
    if (navigation && dispatchNavigation(action)) return;
    if (action == Action::TalkStart && companionView && page_ == Page::Today && accountAccess_) {
      sayToday();
    } else if (action == Action::TalkStart && paired_ &&
               ((screen_ == Screen::Status && page_ == Page::Moonpet && !petId_.empty()) ||
                (companionView && page_ == Page::Wiki && accountAccess_))) {
      if (!board::talkHeld()) return;
      if (!recording_ || !board::beginMic()) {
        recordingError("Microphone unavailable. Try again.");
        return;
      }
      approval_ = {};
      recorded_ = 0;
      show(Screen::Listening, page_ == Page::Wiki ? pageInfo(page_).title : petTitle_,
           "Listening. Release Talk to send.");
    } else if (action == Action::Phone && screen_ == Screen::Answer && !answerUrl_.empty()) {
      phoneHandoff("Wiki source", answerUrl_);
    } else if (action == Action::Back && (screen_ == Screen::Phone || screen_ == Screen::Answer)) {
      if (screen_ == Screen::Phone && phoneFromAnswer_) showAnswer();
      else poll();
    } else if (action == Action::Unlink && navigation) {
      show(Screen::Unlink, "Unlink this device?", "Pair again on your phone to restore access.", false, true);
    } else if (action == Action::Confirm && screen_ == Screen::Approval) {
      confirm();
    } else if (action == Action::Confirm && screen_ == Screen::Unlink) {
      const auto reply = postJson("/unlink", token_);
      if (reply.ok() || reply.status == 401) clearIdentity();
      else {
        const char* unavailable = "Unlink unavailable. You can also unlink from the pairing page.";
        if (page_ == Page::Moonpet) showPet(unavailable);
        else showCompanionError(unavailable);
      }
    } else if (action == Action::Cancel && (screen_ == Screen::Approval || screen_ == Screen::Unlink)) {
      approval_ = {};
      if (screen_ == Screen::Unlink) poll();
      else showPet(petSummary_);
    }
  }

  bool dispatchNavigation(board::Action action) {
    using board::Action;
    switch (action) {
      case Action::Today: selectPage(Page::Today); return true;
      case Action::Moonpet: selectPage(Page::Moonpet); return true;
      case Action::Games: selectPage(Page::Games); return true;
      case Action::Wiki: selectPage(Page::Wiki); return true;
      case Action::World: selectPage(Page::World); return true;
      case Action::Sync: poll(); return true;
      case Action::Phone: phoneHandoff(pageInfo(page_).title, ""); return true;
      case Action::Previous:
      case Action::Next:
        if (screen_ != board::Screen::Companion) return false;
        if (action == Action::Previous && pageIndex_ > 0) --pageIndex_;
        else if (action == Action::Next && more_) ++pageIndex_;
        else return false;
        wikiWorld_.clear();
        readCompanion();
        return true;
      case Action::FirstItem: openItem(0); return true;
      case Action::SecondItem: openItem(1); return true;
      case Action::ThirdItem: openItem(2); return true;
      default: return false;
    }
  }

  void openItem(size_t index) {
    if (screen_ != board::Screen::Companion || index >= itemCount_) return;
    const auto& item = items_[index];
    if (page_ == Page::Wiki) wikiWorld_ = item.world;
    if (!item.url.empty()) phoneHandoff(item.title, item.url);
    else if (!item.world.empty()) phoneHandoff(item.title, "");
  }

  Bytes recording_;
  moonpet::Approval approval_;
  nvs_handle_t storage_ = 0;
  board::Screen screen_ = board::Screen::Status;
  Page page_ = Page::Moonpet;
  std::string token_;
  std::string petId_;
  std::string petTitle_ = "Moonpet";
  std::string petSummary_;
  std::string phase_;
  std::string portalMessage_;
  std::array<CompanionItem, 3> items_;
  std::string wikiWorld_;
  std::string answer_;
  std::string answerUrl_;
  std::string notice_;
  size_t itemCount_ = 0;
  size_t pageIndex_ = 0;
  size_t recorded_ = 0;
  uint32_t pairExpires_ = 0;
  uint32_t nextPoll_ = 0;
  uint32_t nextCompanionData_ = 0;
  bool storageOpen_ = false;
  bool networkStarted_ = false;
  bool paired_ = false;
  bool online_ = false;
  bool sntpStarted_ = false;
  bool showingSetup_ = false;
  bool more_ = false;
  bool accountAccess_ = false;
  bool companionLoaded_ = false;
  bool phoneFromAnswer_ = false;
};

}  // namespace

extern "C" void app_main() {
  ESP_ERROR_CHECK(board::begin());
  // Never erase NVS automatically because it holds credentials and pairing.
  if (nvs_flash_init() != ESP_OK) {
    board::show({board::Screen::Status, "Storage unavailable",
                 "Moonpet could not read local storage. Restart the board.", false, false, false});
    ESP_LOGE(tag, "NVS initialization failed");
    return;
  }
  MoonpetApp app;
  app.start();
  for (;;) {
    app.tick();
    vTaskDelay(pdMS_TO_TICKS(10) + 1);
  }
}
