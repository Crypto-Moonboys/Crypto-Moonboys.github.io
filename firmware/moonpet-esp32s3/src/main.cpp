#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <esp_heap_caps.h>
#include <algorithm>
#include <memory>
#include <time.h>

#include "moonpet_board.h"
#include "moonpet_companion.h"
#include "moonpet_roots.h"
#include "moonpet_wifi_setup.h"

#if __has_include("moonpet_wifi.h")
#include "moonpet_wifi.h"
#else
#define MOONPET_WIFI_SSID ""
#define MOONPET_WIFI_PASSWORD ""
#endif

namespace {

namespace board = moonpet::board;
namespace companion = moonpet::companion;

constexpr char apiOrigin[] = "https://api.cryptomoonboys.com";
constexpr char apiPrefix[] = "/telegram-pets/device";
constexpr char pairingSite[] = "cryptomoonboys.com/moonpet-device.html";
constexpr uint32_t petPollMs = 30000;
constexpr uint32_t retryMs = 5000;
constexpr uint32_t micFrameTimeoutMs = 500;
constexpr uint16_t shade = 0x08A4;
constexpr uint16_t softWhite = 0xEFFF;
constexpr uint16_t cyan = 0x669F;
constexpr uint16_t coral = 0xFC49;
constexpr uint16_t lime = 0xAF64;
constexpr size_t jsonLimit = 4096;
constexpr time_t firstTrustedYear = 1735689600;  // Require SNTP before validating certificates.

struct HeapDeleter {
  void operator()(uint8_t* bytes) const { heap_caps_free(bytes); }
};
using Buffer = std::unique_ptr<uint8_t[], HeapDeleter>;

Buffer psramBuffer(size_t size) {
  return Buffer(static_cast<uint8_t*>(heap_caps_malloc(size, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT)));
}

Buffer deviceBuffer(size_t size) {
  auto buffer = psramBuffer(size);
  if (!buffer) buffer.reset(static_cast<uint8_t*>(heap_caps_malloc(size, MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT)));
  return buffer;
}

class UploadStream final : public Stream {
 public:
  UploadStream(const uint8_t* bytes, size_t size) : json_(bytes, size) {}
  int available() override { return json_.remaining(); }
  int peek() override { return json_.peek(); }
  int read() override { return json_.read(); }
  size_t write(uint8_t) override { return 0; }
  void flush() override {}
  size_t size() const { return json_.size(); }

 private:
  moonpet::WavJson json_;
};

// HTTPClient also uses this bounded sink to decode chunked responses.
class ResponseBuffer final : public Stream {
 public:
  ResponseBuffer(uint8_t* bytes, size_t capacity) : bytes_(bytes), capacity_(capacity) {}
  using Print::write;
  size_t write(uint8_t byte) override { return write(&byte, 1); }
  size_t write(const uint8_t* input, size_t length) override {
    if (length > capacity_ - used_) return 0;
    memcpy(bytes_ + used_, input, length);
    used_ += length;
    return length;
  }
  int available() override { return 0; }
  int peek() override { return -1; }
  int read() override { return -1; }
  void flush() override {}
  size_t size() const { return used_; }

 private:
  uint8_t* bytes_;
  size_t capacity_;
  size_t used_ = 0;
};

struct Reply {
  int status = 0;
  JsonDocument data;
  bool ok() const { return status == 200 && data["ok"] == true; }
};

struct Button {
  bool pending = false;
  bool down = false;
  bool pressed = false;
  bool released = false;
  uint32_t lastEdge = 0;

  void update(bool sample, uint32_t now) {
    pressed = false;
    released = false;
    if (sample != pending) {
      pending = sample;
      lastEdge = now;
    }
    if (pending != down && now - lastEdge >= 25) {
      down = pending;
      pressed = down;
      released = !down;
    }
  }
};

enum class View { Startup, Pairing, Pet, Unlink, NetworkConfirm };
enum class Activity { Quiet, Listening, Thinking, Speaking };
enum class CompanionOverlay { None, Options, Handoff };

Preferences preferences;
moonpet::WifiSetup wifi;
Button talk;
Button confirm;
Button cancel;
bool confirmArmed = false;
bool touchWasDown = false;
bool touchTalk = false;
View view = View::Startup;
Activity activity = Activity::Quiet;
companion::Screen screen = companion::Screen::Today;
companion::Data companionData;
companion::Item handoff;
companion::Item answerSource;
CompanionOverlay companionOverlay = CompanionOverlay::None;
unsigned companionPage = 0;
unsigned companionSelection = 0;
unsigned companionOption = 0;
String companionStatus;
String wikiWorld;
bool companionAccountAccess = false;
bool screenNeedsSync = true;
bool watchConfirm = false;
uint32_t confirmStarted = 0;
moonpet::Approval approval;
String token;
String pairCode;
String title = "Connecting";
String message = "Waiting for Wi-Fi and a secure clock.";
std::string petId;
String petName;
String petPhase;
int petLevel = 0;
Buffer recording;
Buffer speech;
size_t recordedSamples = 0;
size_t recordingCapacity = 0;
uint32_t recordingProgressAt = 0;
uint32_t pairExpires = 0;
uint32_t nextPoll = 0;
uint32_t nextFrame = 0;
bool dirty = true;
bool preferencesReady = false;
bool paired = false;
bool online = false;
bool finishRecording = false;
bool wifiPortalShown = false;
String wifiStatusShown;

int post(const char* route, const uint8_t* payload, size_t size, Stream& response,
         bool audio = false, bool authenticated = true, Stream* upload = nullptr) {
  if (WiFi.status() != WL_CONNECTED || time(nullptr) < firstTrustedYear) return 0;
  WiFiClientSecure connection;
  connection.setCACert(moonpetRootCertificates);
  connection.setHandshakeTimeout(8);
  HTTPClient http;
  const String url = String(apiOrigin) + apiPrefix + route;
  if (!http.begin(connection, url)) return 0;
  const char* headers[] = {"Content-Type", "X-Moonpet-Sample-Rate"};
  http.collectHeaders(headers, 2);
  http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
  http.setConnectTimeout(8000);
  http.setTimeout(strcmp(route, "/confirm") == 0 ? 35000 : 16000);
  http.addHeader("Content-Type", "application/json");
  if (authenticated) http.addHeader("Authorization", String("Bearer ") + token);
  const int status = upload ? http.sendRequest("POST", upload, size) : http.POST(const_cast<uint8_t*>(payload), size);
  const bool correctAudio = http.header("Content-Type").startsWith("application/octet-stream") &&
      http.header("X-Moonpet-Sample-Rate") == "16000";
  if (status > 0 && (!audio || status == 200)) {
    if ((audio && !correctAudio) || http.writeToStream(&response) < 0) return 0;
  }
  return status;
}

Reply postJsonBytes(const char* route, const uint8_t* payload, size_t length, bool authenticated = true,
                    Stream* upload = nullptr) {
  auto bytes = deviceBuffer(jsonLimit);
  Reply result;
  if (!bytes) return result;
  ResponseBuffer stream(bytes.get(), jsonLimit);
  result.status = post(route, payload, length, stream, false, authenticated, upload);
  if (stream.size() && deserializeJson(result.data, static_cast<const uint8_t*>(bytes.get()), stream.size())) {
    result.data.clear();
  }
  return result;
}

Reply postJson(const char* route, const String& body = "{}", bool authenticated = true) {
  return postJsonBytes(route, reinterpret_cast<const uint8_t*>(body.c_str()), body.length(), authenticated);
}

String textField(JsonVariantConst object, const char* key, const char* fallback) {
  String result = object[key] | fallback;
  result.replace("’", "'");
  result.replace("‘", "'");
  result.replace("“", "\"");
  result.replace("”", "\"");
  result.replace("—", "-");
  result.replace("…", "...");
  return result;
}

String responseSummary(const Reply& response, const char* fallback) {
  if (response.status == 429) return "Too many requests. Wait a minute and try again.";
  return textField(response.data.as<JsonVariantConst>(), "summary", fallback);
}

void setMessage(const String& newTitle, const String& newMessage) {
  title = newTitle;
  message = newMessage;
  dirty = true;
}

int controlHeight() { return board::display.width() >= 400 ? 44 : 30; }
int controlTop() { return board::display.height() - controlHeight(); }

bool showCompanion() {
  return paired && view == View::Pet && !wifi.inPortal() &&
      (screen != companion::Screen::Moonpet || companionOverlay != CompanionOverlay::None);
}

bool companionVoice() {
  return screen == companion::Screen::Today || screen == companion::Screen::Wiki;
}

unsigned companionButtons() { return board::talkOnDisplay && companionVoice() ? 4 : 3; }

unsigned itemCount() { return answerSource.url.length() ? 1 : companionData.count; }

const companion::Item& companionItem(unsigned index) {
  return answerSource.url.length() ? answerSource : companionData.items[index];
}

unsigned optionCount() { return itemCount() + (companionData.more || companionPage) + 2; }

const char* optionLabel(unsigned index) {
  if (index < itemCount()) return companionItem(index).title.c_str();
  index -= itemCount();
  if (companionData.more || companionPage) {
    if (!index) return companionData.more ? "More results" : "First results";
    --index;
  }
  return index ? "Back" : "Sync Now";
}

void drawCompanion() {
  auto& lcd = board::display;
  const int width = lcd.width();
  const int height = lcd.height();
  const int top = companion::header(height);
  const int footer = companion::footer(height);
  const int bottom = height - footer;
  lcd.fillScreen(shade);
  lcd.fillRect(0, 0, width, top, companion::panel);
  lcd.setTextSize(height < 160 ? 1 : 2);
  lcd.setTextColor(softWhite);
  lcd.setCursor(6, 5);
  lcd.print(companionOverlay == CompanionOverlay::Options ? "Options" :
      companionOverlay == CompanionOverlay::Handoff ? "Open on your phone" : "Companion");
  lcd.setTextSize(1);
  if (companionOverlay == CompanionOverlay::None && board::hasTouch && activity == Activity::Quiet) {
    lcd.setTextColor(cyan);
    lcd.drawCenterString("Wi-Fi", width - 22, 6);
    lcd.drawCenterString("Unlink", width - 71, 6);
  }
  if (companionOverlay == CompanionOverlay::Handoff) {
    companion::drawHandoff(lcd, handoff);
  } else if (companionOverlay == CompanionOverlay::Options) {
    const unsigned count = optionCount();
    const int line = (bottom - top - 5) / count;
    for (unsigned i = 0; i < count; ++i) {
      const int y = top + 2 + i * line;
      lcd.fillRect(4, y, width - 8, line - 1, i == companionOption ? cyan : companion::panel);
      lcd.setTextColor(i == companionOption ? shade : softWhite);
      lcd.setCursor(9, y + (line - 8) / 2);
      lcd.print(companion::fit(String(optionLabel(i)), (width - 18) / 6));
    }
  } else {
    companion::drawTabs(lcd, screen);
    companion::drawRows(lcd, companionData, companionSelection, companionStatus);
  }
  lcd.fillRect(0, bottom, width, footer, companion::panel);
  lcd.setTextSize(width >= 400 ? 2 : 1);
  const int y = bottom + (footer - (width >= 400 ? 16 : 8)) / 2;
  if (!board::hasTouch || companionOverlay != CompanionOverlay::None) {
    lcd.setTextSize(1);
    lcd.setTextColor(cyan);
    const bool keyboard = board::keyboardControls;
    const char* hint = companionOverlay == CompanionOverlay::Handoff ? (board::hasTouch ? "Tap to go back" :
        keyboard ? "Enter or Backspace to close" : "Confirm or Talk to close") :
        companionOverlay == CompanionOverlay::Options ? (keyboard ? "Enter: next   Hold: select" :
            "Confirm: next   Hold: select") :
        keyboard ? "Enter: next screen   Hold: options" : "Confirm: next screen   Hold: options";
    if (companionOverlay == CompanionOverlay::None && screen == companion::Screen::Today) {
      hint = keyboard ? "Space: read   Enter: next/hold menu" : "Talk: read   Confirm: next/hold menu";
    } else if (companionOverlay == CompanionOverlay::None && screen == companion::Screen::Wiki) {
      hint = keyboard ? "Hold Space: ask   Enter: next/menu" : "Hold Talk: ask   Confirm: next/menu";
    }
    lcd.drawCenterString(hint, width / 2, bottom + (footer - 8) / 2);
    return;
  }
  const unsigned count = companionButtons();
  const char* actions[] = {screen == companion::Screen::Today ? "Read Today" : "Hold Talk", "Sync Now", "More", "Phone"};
  for (unsigned i = 0; i < count; ++i) {
    const unsigned action = i + (4 - count);
    const int x = width * i / count;
    const int cell = width * (i + 1) / count - x;
    lcd.drawRect(x + 1, bottom + 2, cell - 2, footer - 4, companion::dim);
    lcd.setTextColor((action == 2 && !companionData.more && !companionPage) ||
        (action == 3 && !itemCount()) ? companion::dim : cyan);
    lcd.drawCenterString(action == 2 && !companionData.more && companionPage ? "First" : actions[action],
        x + cell / 2, y);
  }
}

void option(int x, int width, const char* text, uint16_t color) {
  board::display.fillRoundRect(x + 3, controlTop() + 2, width - 6, controlHeight() - 4, 5, color);
  board::display.setTextColor(shade);
  board::display.setTextSize(board::display.height() < 160 ? 1 : 2);
  board::display.drawCenterString(text, x + width / 2, controlTop() + (board::display.height() < 160 ? 12 : controlHeight() / 2 - 7));
}

void draw(uint32_t now) {
  if (!dirty && (activity == Activity::Quiet || !moonpet::deadlineReached(now, nextFrame))) return;
  if (showCompanion()) {
    if (dirty) drawCompanion();
    dirty = false;
    nextFrame = now + 110;
    return;
  }
  const int width = board::display.width();
  const bool compact = board::display.height() < 160;
  const bool desk = width >= 400;
  const int center = width / 2;
  const int header = companion::header(board::display.height());
  const bool petTabs = paired && view == View::Pet && !wifi.inPortal() && activity == Activity::Quiet && approval.planId.empty();
  const int tabOffset = petTabs ? companion::tabs(board::display.height()) : 0;
  const int faceY = (compact ? 28 : desk ? 76 : 58) + tabOffset;
  const bool showControls = !wifi.inPortal() && (view == View::Unlink || view == View::NetworkConfirm
    || (view == View::Pet && activity == Activity::Quiet && !approval.planId.empty()));
  if (dirty) {
    board::display.fillScreen(shade);
    board::display.fillRect(0, 0, width, header, 0x120A);
    board::display.setTextSize(compact ? 1 : 2);
    board::display.setTextColor(softWhite);
    board::display.setCursor(6, 5);
    const int titleWidth = width - (board::hasTouch && !wifi.inPortal() ? (petTabs ? 146 : 103) : 8);
    board::display.print(title.substring(0, titleWidth / (compact ? 6 : 12)));
    if (board::hasTouch && activity == Activity::Quiet
        && (!wifi.inPortal() || wifi.canRetry()) && view != View::NetworkConfirm && view != View::Unlink) {
      board::display.setTextSize(1);
      board::display.setTextColor(cyan);
      board::display.drawCenterString(wifi.inPortal() ? "Retry" : "Wi-Fi", width - 22, 6);
      if (paired && view == View::Pet && approval.planId.empty() && !wifi.inPortal()) {
        board::display.drawCenterString("Unlink", width - 71, 6);
        board::display.drawCenterString("Sync Now", width - 121, 6);
      }
    }
    if (wifi.inPortal()) {
      board::display.setTextSize(1);
      board::display.setTextColor(softWhite);
      board::display.setCursor(7, header + 8);
      board::display.println(wifi.statusText());
      if (wifi.portalAvailable()) {
        board::display.println();
        board::display.println(String("Network: ") + wifi.apName());
        board::display.println(String("Password: ") + wifi.apPassword());
        board::display.println(String("Open ") + wifi.portalAddress());
      } else if (wifi.canRetry()) {
        board::display.println("Restart to retry Wi-Fi setup.");
      }
    } else if (view == View::Pairing) {
      board::display.setTextSize(compact ? 2 : 3);
      board::display.setTextColor(lime);
      board::display.drawCenterString(pairCode, center, compact ? 31 : 50);
      board::display.setTextSize(1);
      board::display.setTextColor(softWhite);
      board::display.drawCenterString("Enter this code on your phone", center, compact ? 66 : 112);
      board::display.drawCenterString(pairingSite, center, compact ? 82 : 129);
      board::display.drawCenterString("Use your Telegram account to pair.", center, compact ? 101 : 155);
    } else {
      if (petTabs) companion::drawTabs(board::display, screen);
      const int textY = view == View::Pet ? (compact ? 43 : desk ? 130 : 94) + tabOffset : header + 14;
      board::display.setTextColor(softWhite);
      board::display.setCursor(8, textY);
      board::display.setTextSize(compact || message.length() > 118 ? 1 : 2);
      board::display.print(message);
      if (showControls) {
        if (board::hasTouch) {
          option(0, center, view == View::Unlink ? "Unlink" : view == View::NetworkConfirm ? "Set up Wi-Fi" : "Confirm care", lime);
          option(center, width - center, "Cancel", coral);
        } else {
          option(0, center, board::keyboardControls ? "Enter: Confirm" : "Confirm care", lime);
          option(center, width - center, board::keyboardControls ? "Backspace: Cancel" : "Hold Talk", coral);
        }
      } else if (view == View::Pet && activity == Activity::Quiet) {
        if (board::talkOnDisplay && !petId.empty()) {
          option(0, width, "Hold to Talk", cyan);
        } else if (!board::hasTouch) {
          board::display.setTextSize(1);
          board::display.setTextColor(cyan);
          board::display.drawCenterString(board::keyboardControls ? "Space: talk   Enter: next   Hold: sync"
              : "Talk: voice   Confirm: next   Hold: sync", center, controlTop() + 11);
        }
      }
    }
  }
  if (view == View::Pet && !petId.empty() && !wifi.inPortal()) {
    const int blink = (now % 4200) < 140;
    const int bob = activity == Activity::Speaking ? (now / 115) % 2 * (compact ? 2 : 4) : 0;
    const int tilt = activity == Activity::Listening ? 2 + (now / 190) % 2 : 0;
    const int x = center + tilt;
    const int y = faceY - bob;
    const uint16_t accent = activity == Activity::Listening ? coral : activity == Activity::Speaking ? lime : cyan;
    if (compact) board::display.fillRect(center - 16, 19 + tabOffset, 32, 23, shade);
    else if (desk) board::display.fillRect(center - 44, 29 + tabOffset, 88, 96, shade);
    else board::display.fillRect(center - 30, 28 + tabOffset, 60, 61, shade);
    if (petPhase == "egg") {
      board::display.fillEllipse(x, y, compact ? 7 : desk ? 28 : 17, compact ? 7 : desk ? 36 : 23, accent);
      board::display.fillRect(x - (compact ? 4 : 8), y - 1, compact ? 8 : 16, compact ? 2 : 3, shade);
    } else {
      const int w = compact ? 20 : desk ? 70 : 44;
      const int h = compact ? 15 : desk ? 62 : 41;
      const int eye = compact ? 3 : desk ? 11 : 7;
      board::display.fillRoundRect(x - w / 2, y - h / 2, w, h, compact ? 4 : 10, accent);
      board::display.fillRect(x - w / 3, y - eye / 2, eye, blink ? 1 : eye, shade);
      board::display.fillRect(x + w / 6, y - eye / 2, eye, blink ? 1 : eye, shade);
      board::display.fillRect(x - eye / 2, y + h / 5, eye, activity == Activity::Speaking && bob ? eye : 2, shade);
    }
  }
  dirty = false;
  nextFrame = now + 110;
}

void setActivity(Activity value) {
  activity = value;
  dirty = true;
}

void stopSpeech() {
  if (speech) {
    board::stopSpeech();
    speech.reset();
  }
  if (activity == Activity::Speaking) setActivity(Activity::Quiet);
}

// Keep one block playing while the next response block is received.
class SpeechStream final : public Stream {
 public:
  static constexpr size_t blockBytes = 4096;
  explicit SpeechStream(uint8_t* buffer) : buffer_(buffer) {}
  ~SpeechStream() { board::stopSpeech(); }
  using Print::write;
  size_t write(uint8_t byte) override { return write(&byte, 1); }
  size_t write(const uint8_t* bytes, size_t length) override {
    if (length > moonpet::maxReplyBytes - total_) return 0;
    total_ += length;
    size_t offset = 0;
    while (offset < length) {
      const size_t count = std::min(length - offset, blockBytes - used_);
      memcpy(buffer_ + block_ * blockBytes + used_, bytes + offset, count);
      used_ += count;
      offset += count;
      if (used_ == blockBytes && !playBlock()) return 0;
    }
    return length;
  }
  int available() override { return 0; }
  int peek() override { return -1; }
  int read() override { return -1; }
  void flush() override {}
  bool finish() {
    return moonpet::validSpeech(total_) && (!used_ || playBlock()) && waitForSpeaker();
  }

 private:
  bool waitForSpeaker() {
    const uint32_t start = millis();
    while (board::speaking()) {
      if (millis() - start >= 1800) return false;
      draw(millis());
      delay(5);
    }
    return true;
  }
  bool playBlock() {
    if (!waitForSpeaker() || !board::play(reinterpret_cast<int16_t*>(buffer_ + block_ * blockBytes), used_ / 2)) return false;
    block_ ^= 1;
    used_ = 0;
    if (activity != Activity::Speaking) setActivity(Activity::Speaking);
    draw(millis());
    return true;
  }

  uint8_t* buffer_;
  size_t total_ = 0;
  size_t used_ = 0;
  unsigned block_ = 0;
};

void clearIdentity() {
  stopSpeech();
  approval = {};
  token = "";
  pairCode = "";
  petId.clear();
  petName = "";
  petPhase = "";
  petLevel = 0;
  screen = companion::Screen::Today;
  companionData = {};
  handoff = {};
  answerSource = {};
  companionOverlay = CompanionOverlay::None;
  companionAccountAccess = false;
  companionStatus = "";
  wikiWorld = "";
  companionPage = companionSelection = 0;
  screenNeedsSync = true;
  paired = false;
  if (preferencesReady) preferences.remove("device");
  view = View::Startup;
  setActivity(Activity::Quiet);
  nextPoll = millis() + retryMs;
  setMessage("Moonpet", "Device unlinked. Starting pairing again.");
}

bool handleRevocation(int status) {
  if (status != 401) return false;
  clearIdentity();
  return true;
}

void hideCompanionAccount(const String& notice) {
  companionAccountAccess = false;
  companionData = {};
  companionStatus = notice;
  wikiWorld = "";
  companionOverlay = CompanionOverlay::None;
  handoff = {};
  answerSource = {};
  companionSelection = companionOption = 0;
  dirty = true;
}

void speak(const String& text, bool account = false) {
  if (!paired || text.isEmpty()) return;
  JsonDocument doc;
  doc["text"] = text.substring(0, 550);
  const char* route = account ? "/companion/speak" : "/speak";
  String body;
  serializeJson(doc, body);
  auto pcm = psramBuffer(moonpet::maxReplyBytes);
  if (!pcm) {
    auto blocks = deviceBuffer(2 * SpeechStream::blockBytes);
    if (!blocks) return;
    SpeechStream stream(blocks.get());
    const int status = post(route, reinterpret_cast<const uint8_t*>(body.c_str()), body.length(), stream, true);
    if (handleRevocation(status)) return;
    if (account && status == 403) hideCompanionAccount("Allow account access on your phone to use voice.");
    if (status == 200) stream.finish();
    setActivity(Activity::Quiet);
    return;
  }
  ResponseBuffer stream(pcm.get(), moonpet::maxReplyBytes);
  const int status = post(route, reinterpret_cast<const uint8_t*>(body.c_str()), body.length(), stream, true);
  if (handleRevocation(status)) return;
  if (account && status == 403) hideCompanionAccount("Allow account access on your phone to use voice.");
  if (status != 200 || !moonpet::validSpeech(stream.size())) return;
  if (board::play(reinterpret_cast<int16_t*>(pcm.get()), stream.size() / 2)) {
    speech = std::move(pcm);
    setActivity(Activity::Speaking);
  }
}

void showReply(const String& text) {
  setActivity(Activity::Quiet);
  setMessage(petName.length() ? petName : "Moonpet", text);
  speak(text);
  // Give the written reply time on screen, including when audio is unavailable.
  if (paired) nextPoll = millis() + petPollMs;
}

bool refreshPet(bool displaySummary = false) {
  const Reply response = postJson("/state");
  if (handleRevocation(response.status)) return false;
  view = View::Pet;
  if (!response.ok()) {
    approval = {};
    if (response.status == 403) {
      petId.clear();
      petName = "";
      petPhase = "";
      petLevel = 0;
      setMessage("Moonpet", responseSummary(response, "Open Moonpet in Telegram to check pet access."));
      return false;
    }
    setMessage("Sync unavailable", responseSummary(response, "Cannot read your live pet. Check Wi-Fi and try again."));
    return false;
  }
  const JsonVariantConst pet = response.data["pet"];
  const std::string selected = pet["id"] | "";
  const bool switched = selected != petId;
  const bool reviewingPlan = approval.valid(selected, millis()) && !switched;
  if (!reviewingPlan) approval = {};
  petId = selected;
  petName = textField(pet, "name", "Moonpet");
  const String oldPhase = petPhase;
  petPhase = textField(pet, "phase", "");
  petLevel = pet["level"] | 0;
  if (petPhase != oldPhase) dirty = true;
  if (moonpet::shouldRefreshPetStatus(displaySummary || title == "Sync unavailable", switched, reviewingPlan)) {
    String heading = petName;
    if (petLevel) heading += String(" Lv ") + petLevel;
    const String summary = responseSummary(response, "Open Moonpet in Telegram to adopt a pet.");
    if (title != heading || message != summary) setMessage(heading, summary);
  }
  return !petId.empty();
}

bool refreshCompanion() {
  if (!paired || screen == companion::Screen::Moonpet) return false;
  JsonDocument request;
  request["screen"] = companion::route(screen);
  request["page"] = companionPage;
  String body;
  serializeJson(request, body);
  const Reply response = postJson("/companion", body);
  if (handleRevocation(response.status)) return false;
  screenNeedsSync = false;
  if (!response.ok() || (response.data["screen"] | String{}) != companion::route(screen)) {
    companionData = {};
    companionAccountAccess = false;
    companionStatus = responseSummary(response, "Unable to sync this screen. Try Sync Now.");
    companionOverlay = CompanionOverlay::None;
    handoff = {};
    answerSource = {};
    dirty = true;
    return false;
  }
  companionData.read(response.data.as<JsonObjectConst>());
  companionAccountAccess = response.data["account_access"] | false;
  const bool privateScreen = screen == companion::Screen::Today || screen == companion::Screen::World;
  if (privateScreen && !companionAccountAccess) {
    companionOverlay = CompanionOverlay::None;
    handoff = {};
  }
  if (companionSelection >= companionData.count) companionSelection = 0;
  if (companionOption >= optionCount()) companionOption = 0;
  if (activity == Activity::Quiet) {
    companionStatus = "";
    if (companionOverlay == CompanionOverlay::None) answerSource = {};
  }
  dirty = true;
  return true;
}

void recheckCompanionAccess() {
  const Reply response = postJson("/pair/status");
  if (handleRevocation(response.status)) return;
  const bool authorized = response.ok() && (response.data["status"] | String{}) == "paired" &&
      (response.data["account_access"] | false);
  if (authorized == companionAccountAccess) return;
  if (!authorized) {
    hideCompanionAccount(response.ok() ? "Allow account access on your phone to sync this screen."
        : "Could not verify account access. Use Sync Now to retry.");
  } else {
    companionAccountAccess = true;
    companionStatus = "Account access enabled. Use Sync Now to refresh.";
    dirty = true;
  }
}

void syncPaired(bool manual = false) {
  if (screen == companion::Screen::Moonpet || view != View::Pet) refreshPet(true);
  if (!paired || screen == companion::Screen::Moonpet) return;
  if (manual || screenNeedsSync) refreshCompanion();
  else recheckCompanionAccess();
}

void syncNow() {
  companionOverlay = CompanionOverlay::None;
  handoff = {};
  answerSource = {};
  companionStatus = "Syncing...";
  if (screen == companion::Screen::Moonpet) setMessage(petName.length() ? petName : "Moonpet", "Syncing...");
  dirty = true;
  draw(millis());
  syncPaired(true);
  nextPoll = millis() + petPollMs;
}

void selectScreen(companion::Screen next, bool always = false) {
  if (!always && next == screen) return;
  screen = next;
  companionPage = companionSelection = 0;
  companionData = {};
  companionStatus = "Syncing...";
  wikiWorld = "";
  companionOverlay = CompanionOverlay::None;
  handoff = {};
  answerSource = {};
  companionAccountAccess = false;
  screenNeedsSync = true;
  nextPoll = millis();
  dirty = true;
}

void changePage() {
  if (!companionData.more && !companionPage) return;
  const unsigned page = companionData.more ? companionPage + 1 : 0;
  selectScreen(screen, true);
  companionPage = page;
}

void openHandoff(unsigned index) {
  if (index >= itemCount()) return;
  if (!answerSource.url.length()) {
    companionSelection = index;
    if (screen == companion::Screen::Wiki) wikiWorld = companionData.items[index].world;
  }
  handoff = companionItem(index);
  companionOverlay = CompanionOverlay::Handoff;
  dirty = true;
}

void closeCompanionOverlay() {
  companionOverlay = CompanionOverlay::None;
  handoff = {};
  dirty = true;
}

void runCompanionOption() {
  if (companionOption < itemCount()) {
    openHandoff(companionOption);
    return;
  }
  unsigned action = companionOption - itemCount();
  closeCompanionOverlay();
  if (companionData.more || companionPage) {
    if (!action) {
      changePage();
      return;
    }
    --action;
  }
  if (!action) syncNow();
}

void showCompanionReply(const String& text, bool spoken = true) {
  setActivity(Activity::Quiet);
  companionStatus = text;
  if (spoken && companionAccountAccess) speak(text, true);
  if (paired) nextPoll = millis() + petPollMs;
}

void sayToday() {
  if (!refreshCompanion() || !companionAccountAccess) return;
  String summary = "Today.";
  for (unsigned i = 0; i < companionData.count; ++i) {
    summary += " ";
    summary += companionData.items[i].title;
    summary += ".";
  }
  if (!companionData.count) summary = companionData.notice.length() ? companionData.notice : "Nothing left to show today.";
  showCompanionReply(summary);
}

void askWiki(const char* transcript) {
  JsonDocument request;
  request["question"] = transcript;
  if (wikiWorld.length()) request["world"] = wikiWorld;
  String body;
  serializeJson(request, body);
  const Reply response = postJson("/wiki-ask", body);
  if (handleRevocation(response.status)) return;
  if (response.status == 403) {
    hideCompanionAccount("Allow account access on your phone to ask the Wiki by voice.");
    setActivity(Activity::Quiet);
    return;
  }
  answerSource = {};
  if (response.ok()) {
    for (JsonObjectConst source : response.data["sources"].as<JsonArrayConst>()) {
      const String url = companion::safeUrl(source["url"]);
      if (url.isEmpty()) continue;
      answerSource = {companion::bounded(source["title"], 100), "", url, ""};
      break;
    }
  }
  if (answerSource.url.isEmpty() && wikiWorld.length() && companionSelection < companionData.count) {
    answerSource = companionData.items[companionSelection];
  }
  if (answerSource.url.isEmpty()) answerSource = {"Search the published Wiki", "", "https://cryptomoonboys.com/search.html", ""};
  const String answer = response.ok() ? companion::bounded(response.data["answer"], 550) : String{};
  showCompanionReply(answer.length() ? answer :
      responseSummary(response, "I could not verify an answer. Open the published Wiki on your phone."));
}

bool startPairing() {
  const Reply response = postJson("/pair/start", "{}", false);
  if (!response.ok()) return false;
  token = response.data["device_token"] | "";
  pairCode = response.data["code"] | "";
  const unsigned expiry = response.data["expires_in"] | 0;
  if (token.length() < 36 || token.length() > 128 || pairCode.length() != 8 || !expiry || expiry > 300) {
    token = "";
    return false;
  }
  pairExpires = millis() + expiry * 1000UL;
  view = View::Pairing;
  setMessage("Pair Moonpet", "");
  return true;
}

void poll() {
  if (paired) {
    syncPaired();
    nextPoll = millis() + (paired ? petPollMs : retryMs);
    return;
  }
  if (token.isEmpty() || moonpet::deadlineReached(millis(), pairExpires)) {
    token = "";
    if (!startPairing()) {
      view = View::Startup;
      setMessage("Pairing unavailable", "Unable to start pairing. Retrying shortly.");
    }
  } else {
    const Reply response = postJson("/pair/status");
    if (response.ok() && (response.data["status"] | String{}) == "paired") {
      paired = true;
      const bool saved = preferencesReady && preferences.putString("device", token);
      syncPaired();
      if (paired && !saved) {
        setMessage("Storage unavailable", "Paired for this power cycle only.");
        companionStatus = "Paired for this power cycle only.";
      }
    } else if (response.status == 401) {
      token = "";
    }
  }
  nextPoll = millis() + (paired ? petPollMs : retryMs);
}

Reply sendRecording() {
  if (!recording || !moonpet::writeWavHeader(recording.get(), recordedSamples)) return {};
  const size_t wavBytes = moonpet::wavHeaderBytes + recordedSamples * 2;
  UploadStream upload(recording.get(), wavBytes);
  return postJsonBytes(screen == companion::Screen::Wiki ? "/companion/transcribe" : "/transcribe",
      nullptr, upload.size(), true, &upload);
}

void requestCare(bool wantsPlan) {
  if (wantsPlan) {
    const std::string displayed = petId;
    if (!refreshPet() || petId != displayed) {
      if (paired && !petId.empty()) setMessage(petName, "The selected pet changed. Ask again for the pet on screen.");
      setActivity(Activity::Quiet);
      return;
    }
  }
  const Reply response = postJson(wantsPlan ? "/plan" : "/remaining");
  if (handleRevocation(response.status)) return;
  if (wantsPlan && response.ok()) {
    const std::string selected = response.data["pet_id"] | "";
    const std::string plan = response.data["plan_id"] | "";
    if (!plan.empty()) {
      if (selected != petId) {
        refreshPet(true);
        if (paired) showReply("The selected pet changed. Ask again for the pet on screen.");
        return;
      }
      approval.planId = plan;
      approval.petId = selected;
      approval.until = millis() + 100000;
    }
  }
  showReply(responseSummary(response, "Could not read daily care. Try again."));
}

void processRecording() {
  board::endMic();
  if (recordedSamples < moonpet::frameSamples * 5) {
    recording.reset();
    if (screen == companion::Screen::Wiki) showCompanionReply("Hold Talk a little longer, then let go.", false);
    else showReply("Hold Talk a little longer, then let go.");
    return;
  }
  setActivity(Activity::Thinking);
  if (screen == companion::Screen::Wiki) companionStatus = "Checking the published Wiki...";
  else setMessage(petName, "Checking your request...");
  draw(millis());
  const Reply response = sendRecording();
  recording.reset();
  if (handleRevocation(response.status)) return;
  if (screen == companion::Screen::Wiki && response.status == 403) {
    hideCompanionAccount("Allow account access on your phone to ask the Wiki by voice.");
    setActivity(Activity::Quiet);
    return;
  }
  const std::string transcript = response.data["text"] | "";
  if (!response.ok() || transcript.empty()) {
    const String summary = responseSummary(response, "I could not hear that. Try again.");
    if (screen == companion::Screen::Wiki) showCompanionReply(summary, false);
    else showReply(summary);
    return;
  }
  if (screen == companion::Screen::Wiki) {
    askWiki(transcript.c_str());
    return;
  }
  switch (moonpet::intentForTranscript(transcript)) {
    case moonpet::Intent::Status:
      if (refreshPet(true)) showReply(message);
      else setActivity(Activity::Quiet);
      break;
    case moonpet::Intent::Remaining: requestCare(false); break;
    case moonpet::Intent::Plan: requestCare(true); break;
    case moonpet::Intent::Unknown: showReply("Ask how I am, what's left today, or for recommended daily care."); break;
  }
}

void beginRecording() {
  approval = {};
  stopSpeech();
  recordingCapacity = psramFound() ? moonpet::maxSamples : moonpet::sampleRate * 3;
  recording = deviceBuffer(moonpet::wavHeaderBytes + recordingCapacity * 2);
  if (!recording || !board::beginMic()) {
    recording.reset();
    if (screen == companion::Screen::Wiki) showCompanionReply("Microphone unavailable. Check the microphone and try again.", false);
    else setMessage("Microphone unavailable", "Check the microphone and try again.");
    return;
  }
  recordedSamples = 0;
  finishRecording = false;
  recordingProgressAt = millis();
  setActivity(Activity::Listening);
  if (screen == companion::Screen::Wiki) companionStatus = "Listening. Release Talk to ask the Wiki.";
  else setMessage(petName, "Listening. Release Talk to send.");
}

void updateRecording(uint32_t now) {
  finishRecording = finishRecording || !talk.down || recordedSamples >= recordingCapacity;
  if (now - recordingProgressAt >= micFrameTimeoutMs) {
    board::endMic();
    recording.reset();
    setActivity(Activity::Quiet);
    if (screen == companion::Screen::Wiki) showCompanionReply("Microphone stopped. Try holding Talk again.", false);
    else setMessage("Microphone stopped", "Try holding Talk again.");
    return;
  }
  if (board::micRecording()) return;
  if (finishRecording) {
    processRecording();
    return;
  }
  auto* samples = reinterpret_cast<int16_t*>(recording.get() + moonpet::wavHeaderBytes);
  if (board::record(samples + recordedSamples, moonpet::frameSamples)) {
    recordedSamples += moonpet::frameSamples;
    recordingProgressAt = now;
  }
}

void confirmCare() {
  const std::string plan = approval.take(petId, millis());
  if (plan.empty()) {
    showReply("Ask for a fresh care plan.");
    return;
  }
  setActivity(Activity::Thinking);
  setMessage(petName, "Saving approved care...");
  draw(millis());
  JsonDocument doc;
  doc["plan_id"] = plan;
  String body;
  serializeJson(doc, body);
  const Reply response = postJson("/confirm", body);
  if (handleRevocation(response.status)) return;
  showReply(responseSummary(response, "Care could not be confirmed. Check your pet before asking again."));
}

void cancelCare() {
  approval = {};
  setMessage(petName, "Care plan cancelled.");
}

void openWifiSetup() {
  stopSpeech();
  if (activity == Activity::Listening) board::endMic();
  recording.reset();
  approval = {};
  selectScreen(screen, true);
  online = false;
  setActivity(Activity::Quiet);
  view = View::Startup;
  setMessage("Wi-Fi setup", "");
  wifi.reconfigure();
}

void startTalk() {
  if (companionOverlay != CompanionOverlay::None) {
    closeCompanionOverlay();
  } else if (screen == companion::Screen::Today) {
    sayToday();
  } else if (screen == companion::Screen::Wiki) {
    if (!companionAccountAccess) {
      if (!refreshCompanion()) return;
      if (!companionAccountAccess) {
        showCompanionReply("Enable account access for this device on your phone to ask the Wiki by voice.", false);
        return;
      }
    }
    beginRecording();
  } else if (screen == companion::Screen::Moonpet && !petId.empty()) {
    beginRecording();
  }
}

bool touchTalkTarget(int x, int y) {
  if (companionOverlay != CompanionOverlay::None) return false;
  if (screen == companion::Screen::Moonpet) return !petId.empty() && y >= controlTop();
  return companionVoice() && y >= board::display.height() - companion::footer(board::display.height()) &&
      x < board::display.width() / companionButtons();
}

void handlePhysicalNavigation(uint32_t now) {
  if (board::hasTouch) return;
  if (cancel.pressed) {
    if (companionOverlay != CompanionOverlay::None) {
      closeCompanionOverlay();
    } else {
      const unsigned previous = (static_cast<unsigned>(screen) + companion::screenCount - 1) % companion::screenCount;
      selectScreen(static_cast<companion::Screen>(previous));
    }
    return;
  }
  if (confirm.pressed) {
    watchConfirm = true;
    confirmStarted = now;
    return;
  }
  if (!confirm.released || !watchConfirm) return;
  watchConfirm = false;
  const bool held = now - confirmStarted >= 650;
  if (companionOverlay == CompanionOverlay::Handoff) {
    closeCompanionOverlay();
  } else if (companionOverlay == CompanionOverlay::Options) {
    if (held) runCompanionOption();
    else {
      companionOption = (companionOption + 1) % optionCount();
      dirty = true;
    }
  } else if (held) {
    if (screen == companion::Screen::Moonpet) syncNow();
    else {
      companionOption = 0;
      companionOverlay = CompanionOverlay::Options;
      dirty = true;
    }
  } else {
    const unsigned next = (static_cast<unsigned>(screen) + 1) % companion::screenCount;
    selectScreen(static_cast<companion::Screen>(next));
  }
}

void handleCompanionTouch(int x, int y, int width, int height) {
  if (companionOverlay != CompanionOverlay::None) {
    closeCompanionOverlay();
    return;
  }
  const int bottom = height - companion::footer(height);
  if (y >= bottom) {
    const unsigned count = companionButtons();
    const unsigned action = x * count / width + (4 - count);
    if (action == 1) syncNow();
    else if (action == 2) changePage();
    else if (action == 3) openHandoff(answerSource.url.length() ? 0 : companionSelection);
  } else if (y >= companion::rowBase(height) && companionStatus.isEmpty()) {
    const unsigned row = (y - companion::rowBase(height)) / companion::rowHeight(height);
    openHandoff(row);
  }
}

void handleTouch() {
  int x, y;
  if (!board::hasTouch || activity != Activity::Quiet || !board::clicked(x, y)) return;
  const int width = board::display.width();
  const int height = board::display.height();
  if (x < 0 || x >= width || y < 0 || y >= height) return;
  const int header = companion::header(height);
  const bool idlePaired = paired && view == View::Pet && approval.planId.empty();
  if (wifi.inPortal()) {
    if (wifi.canRetry() && y < header && x >= width - 45) openWifiSetup();
  } else if (companionOverlay != CompanionOverlay::None) {
    closeCompanionOverlay();
  } else if (y >= controlTop() && view == View::NetworkConfirm) {
    if (x < width / 2) openWifiSetup();
    else {
      view = View::Startup;
      nextPoll = millis();
      setMessage("Moonpet", "Connecting...");
    }
  } else if (y >= controlTop() && view == View::Unlink) {
    if (x < width / 2) {
      const Reply response = postJson("/unlink");
      if (response.ok() || response.status == 401) clearIdentity();
      else setMessage("Unlink unavailable", "Connect to Wi-Fi or unlink from the pairing page.");
    } else {
      view = View::Pet;
      refreshPet(true);
    }
  } else if (y >= controlTop() && view == View::Pet && !approval.planId.empty()) {
    if (x < width / 2) confirmCare();
    else cancelCare();
  } else if (y < header && x >= width - 45 && view != View::Unlink && view != View::NetworkConfirm) {
    approval = {};
    view = View::NetworkConfirm;
    setMessage("Change Wi-Fi?", "Open phone setup while keeping this device paired.");
  } else if (idlePaired && y < header && x >= width - 98 && x < width - 45) {
    view = View::Unlink;
    setMessage("Unlink this device?", "Pair again on your phone to restore access.");
  } else if (idlePaired && online && y >= header && y < header + companion::tabs(height)) {
    selectScreen(static_cast<companion::Screen>(x * companion::screenCount / width));
  } else if (idlePaired && online && screen != companion::Screen::Moonpet) {
    handleCompanionTouch(x, y, width, height);
  } else if (idlePaired && online && y < header && x >= width - 145 && x < width - 98) {
    syncNow();
  }
}

}  // namespace

void setup() {
  board::begin();
  board::display.setTextWrap(true);
  board::update();
  bool forceWifiSetup = false;
  if (!board::talkOnDisplay && board::talkDown()) {
    setMessage("Moonpet", "Keep holding Talk for Wi-Fi setup.");
    draw(millis());
    const uint32_t started = millis();
    while (board::talkDown() && millis() - started < 2000) {
      delay(10);
      board::update();
    }
    forceWifiSetup = board::talkDown();
  }
  preferencesReady = preferences.begin("moonpet", false);
  if (preferencesReady) token = preferences.getString("device");
  paired = token.length() >= 36 && token.length() <= 128;
  if (!paired) token = "";
  setMessage("Connecting", "Waiting for Wi-Fi and a secure clock.");
  wifi.begin(MOONPET_WIFI_SSID, MOONPET_WIFI_PASSWORD);
  if (forceWifiSetup && !wifi.inPortal()) openWifiSetup();
  configTime(0, 0, "time.cloudflare.com", "pool.ntp.org");
}

void loop() {
  board::update();
  uint32_t now = millis();
  wifi.update(now);
  if (wifi.inPortal() != wifiPortalShown || (wifi.inPortal() && wifi.statusText() != wifiStatusShown)) {
    wifiPortalShown = wifi.inPortal();
    wifiStatusShown = wifi.statusText();
    setMessage(wifiPortalShown ? "Wi-Fi setup" : "Connecting", "Waiting for Wi-Fi and a secure clock.");
  }
  int touchX, touchY;
  const bool touched = board::talkOnDisplay && board::touchDown(touchX, touchY);
  const bool releasedTouchTalk = !touched && touchTalk;
  if (touched && !touchWasDown) {
    touchTalk = online && view == View::Pet && activity == Activity::Quiet
      && paired && approval.planId.empty() && touchTalkTarget(touchX, touchY);
  } else if (!touched) {
    touchTalk = false;
  }
  touchWasDown = touched;
  talk.update(board::talkDown() || touchTalk, now);
  confirm.update(board::confirmDown(), now);
  cancel.update(board::cancelDown(), now);
  draw(now);
  const bool connected = wifi.connected() && time(nullptr) >= firstTrustedYear;
  if (online && !connected) {
    stopSpeech();
    if (activity == Activity::Listening) board::endMic();
    recording.reset();
    approval = {};
    selectScreen(screen, true);
    setActivity(Activity::Quiet);
    view = View::Startup;
    if (!wifi.inPortal()) setMessage("Reconnecting", "Waiting for Wi-Fi and a secure clock.");
  }
  if (!online && connected) nextPoll = now;
  online = connected;
  const bool canConfirm = online && view == View::Pet && activity == Activity::Quiet && approval.valid(petId, now);
  if (!online || view != View::Pet || activity != Activity::Quiet || !approval.planId.empty()) watchConfirm = false;
  const bool confirmed = moonpet::confirmButtonPressed(confirmArmed, canConfirm,
      !confirm.pending && !confirm.down, confirm.pressed);
  if (online) {
    if (activity == Activity::Speaking && !board::speaking()) {
      stopSpeech();
    } else if (activity == Activity::Listening) {
      updateRecording(now);
    } else if (activity == Activity::Quiet) {
      if (view != View::Unlink && view != View::NetworkConfirm && moonpet::deadlineReached(now, nextPoll)) poll();
      now = millis();
      if (!approval.planId.empty() && !approval.valid(petId, now)) {
        approval = {};
        setMessage(petName, "Ask for a fresh care plan.");
      }
      if (confirmed) confirmCare();
      else if ((cancel.pressed || (!board::hasTouch && talk.pressed && !board::keyboardControls)) && !approval.planId.empty()) cancelCare();
      else if (talk.pressed && paired && view == View::Pet && approval.planId.empty()) startTalk();
      else if (paired && view == View::Pet && approval.planId.empty() && !board::hasTouch) handlePhysicalNavigation(now);
      else if (!releasedTouchTalk) handleTouch();
    }
  } else if (!releasedTouchTalk) {
    handleTouch();
  }
  delay(5);
}
