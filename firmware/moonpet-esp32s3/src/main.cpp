#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <esp_heap_caps.h>
#include <mbedtls/base64.h>
#include <memory>
#include <time.h>

#include "moonpet_board.h"
#include "moonpet_roots.h"

#if __has_include("moonpet_wifi.h")
#include "moonpet_wifi.h"
#else
#define MOONPET_WIFI_SSID ""
#define MOONPET_WIFI_PASSWORD ""
#endif

namespace {

namespace board = moonpet::board;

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

struct PsramDeleter {
  void operator()(uint8_t* bytes) const { heap_caps_free(bytes); }
};
using Buffer = std::unique_ptr<uint8_t[], PsramDeleter>;

Buffer psramBuffer(size_t size) {
  return Buffer(static_cast<uint8_t*>(heap_caps_malloc(size, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT)));
}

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
  explicit Button(unsigned gpio) : pin(gpio) {}

  unsigned pin;
  bool pending = false;
  bool down = false;
  bool pressed = false;
  uint32_t lastEdge = 0;

  void update(uint32_t now) {
    pressed = false;
    const bool sample = digitalRead(pin) == LOW;
    if (sample != pending) {
      pending = sample;
      lastEdge = now;
    }
    if (pending != down && now - lastEdge >= 25) {
      down = pending;
      pressed = down;
    }
  }
};

enum class View { Startup, Pairing, Pet, Unlink };
enum class Activity { Quiet, Listening, Thinking, Speaking };

Preferences preferences;
Button talk(board::talkPin);
#ifdef MOONPET_DIYMORE_N16R8
Button confirm(board::confirmPin);
bool confirmArmed = false;
#endif
View view = View::Startup;
Activity activity = Activity::Quiet;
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
uint32_t recordingProgressAt = 0;
uint32_t pairExpires = 0;
uint32_t nextPoll = 0;
uint32_t nextFrame = 0;
bool dirty = true;
bool preferencesReady = false;
bool paired = false;
bool online = false;
bool finishRecording = false;

int post(const char* route, const uint8_t* payload, size_t size, ResponseBuffer& response,
         bool audio = false, bool authenticated = true) {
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
  const int status = http.POST(const_cast<uint8_t*>(payload), size);
  const bool correctAudio = http.header("Content-Type").startsWith("application/octet-stream") &&
      http.header("X-Moonpet-Sample-Rate") == "16000";
  if (status > 0 && (!audio || status == 200)) {
    if ((audio && !correctAudio) || http.writeToStream(&response) < 0) return 0;
  }
  return status;
}

Reply postJsonBytes(const char* route, const uint8_t* payload, size_t length, bool authenticated = true) {
  auto bytes = psramBuffer(jsonLimit);
  Reply result;
  if (!bytes) return result;
  ResponseBuffer stream(bytes.get(), jsonLimit);
  result.status = post(route, payload, length, stream, false, authenticated);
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

void option(int x, const char* text, uint16_t color) {
  board::display.fillRoundRect(x + 3, 209, 154, 28, 5, color);
  board::display.setTextColor(shade);
  board::display.setTextSize(2);
  board::display.drawCenterString(text, x + 80, 215);
}

void draw(uint32_t now) {
  if (!dirty && (activity == Activity::Quiet || !moonpet::deadlineReached(now, nextFrame))) return;
  if (dirty) {
    board::display.fillScreen(shade);
    board::display.fillRect(0, 0, 320, 25, 0x120A);
    board::display.setTextSize(2);
    board::display.setTextColor(softWhite);
    board::display.setCursor(8, 5);
    board::display.print(title.substring(0, 21));
    if (board::hasTouch && paired && view == View::Pet && activity == Activity::Quiet && approval.planId.empty()) {
      board::display.setTextSize(1);
      board::display.setTextColor(cyan);
      board::display.drawCenterString("UNLINK", 287, 8);
    }
    if (view == View::Pairing) {
      board::display.setTextSize(3);
      board::display.setTextColor(lime);
      board::display.drawCenterString(pairCode, 160, 50);
      board::display.setTextSize(1);
      board::display.setTextColor(softWhite);
      board::display.drawCenterString("Enter this code on your phone", 160, 112);
      board::display.drawCenterString(pairingSite, 160, 129);
      board::display.drawCenterString("Sign in with the Telegram account for your pet.", 160, 155);
    } else {
      board::display.setTextColor(softWhite);
      board::display.setCursor(8, view == View::Pet ? 94 : 43);
      board::display.setTextSize(message.length() > 140 ? 1 : 2);
      board::display.print(message);
      if (view == View::Unlink || (activity == Activity::Quiet && !approval.planId.empty())) {
        if (board::hasTouch) {
          option(0, view == View::Unlink ? "Unlink" : "Confirm care", lime);
          option(160, "Cancel", coral);
        } else {
          option(0, "Confirm care", lime);
          option(160, "Hold Talk", coral);
        }
      } else if (view == View::Pet && petId.size()) {
        if (activity == Activity::Quiet) {
          board::display.setTextSize(1);
          board::display.setTextColor(cyan);
          board::display.drawCenterString("Hold Talk to speak. Release to send.", 160, 221);
        }
      }
    }
  }
  if (view == View::Pet && petId.size()) {
    // Only redraw the avatar region each frame. The controls and care plan stay readable.
    board::display.fillRect(130, 28, 60, 61, shade);
    const bool blink = (now % 4200) < 140;
    const int bob = activity == Activity::Speaking ? (now / 115) % 2 * 4 : 0;
    const int tilt = activity == Activity::Listening ? 2 + (now / 190) % 2 : 0;
    const uint16_t accent = activity == Activity::Listening ? coral : activity == Activity::Speaking ? lime : cyan;
    if (petPhase == "egg") {
      board::display.fillEllipse(160 + tilt, 58 - bob, 17, 23, accent);
      board::display.fillRect(152 + tilt, 57 - bob, 16, 3, shade);
      board::display.fillRect(163 + tilt, 60 - bob, 4, 4, shade);
    } else {
      board::display.fillRoundRect(138 + tilt, 38 - bob, 44, 41, 10, accent);
      board::display.fillRect(146 + tilt, 51 - bob + (blink ? 5 : 0), 7, blink ? 2 : 9, shade);
      board::display.fillRect(167 + tilt, 51 - bob + (blink ? 5 : 0), 7, blink ? 2 : 9, shade);
      board::display.fillRoundRect(153 + tilt, 66 - bob, 14, activity == Activity::Speaking && bob ? 8 : 3, 2, shade);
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

void clearIdentity() {
  stopSpeech();
  approval = {};
  token = "";
  pairCode = "";
  petId.clear();
  petName = "";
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

void speak(const String& text) {
  if (!paired || text.isEmpty()) return;
  auto pcm = psramBuffer(moonpet::maxReplyBytes);
  if (!pcm) return;
  JsonDocument doc;
  doc["text"] = text;
  String body;
  serializeJson(doc, body);
  ResponseBuffer stream(pcm.get(), moonpet::maxReplyBytes);
  const int status = post("/speak", reinterpret_cast<const uint8_t*>(body.c_str()), body.length(), stream, true);
  if (handleRevocation(status)) return;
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
  if (!response.ok()) {
    approval = {};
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
  view = View::Pet;
  if (moonpet::shouldRefreshPetStatus(displaySummary || title == "Sync unavailable", switched, reviewingPlan)) {
    String heading = petName;
    if (petLevel) heading += String(" Lv ") + petLevel;
    const String summary = responseSummary(response, "Open Moonpet in Telegram to adopt a pet.");
    if (title != heading || message != summary) setMessage(heading, summary);
  }
  return !petId.empty();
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
    refreshPet(true);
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
      refreshPet(true);
      if (paired && !saved) setMessage("Storage unavailable", "Paired for this power cycle only.");
    } else if (response.status == 401) {
      token = "";
    }
  }
  nextPoll = millis() + (paired ? petPollMs : retryMs);
}

Reply sendRecording() {
  moonpet::writeWavHeader(recording.get(), recordedSamples);
  const size_t wavBytes = moonpet::wavHeaderBytes + recordedSamples * 2;
  constexpr char jsonStart[] = "{\"mime_type\":\"audio/wav\",\"audio_base64\":\"";
  constexpr size_t prefix = sizeof(jsonStart) - 1;
  const size_t base64Bytes = 4 * ((wavBytes + 2) / 3);
  auto payload = psramBuffer(prefix + base64Bytes + 2);
  if (!payload) return {};
  memcpy(payload.get(), jsonStart, prefix);
  size_t written = 0;
  if (mbedtls_base64_encode(payload.get() + prefix, base64Bytes + 1, &written, recording.get(), wavBytes) ||
      written != base64Bytes) return {};
  payload[prefix + written] = '"';
  payload[prefix + written + 1] = '}';
  return postJsonBytes("/transcribe", payload.get(), prefix + written + 2);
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
    showReply("Hold Talk a little longer, then let go.");
    return;
  }
  setActivity(Activity::Thinking);
  setMessage(petName, "Checking your request...");
  draw(millis());
  const Reply response = sendRecording();
  if (handleRevocation(response.status)) return;
  const std::string transcript = response.data["text"] | "";
  if (!response.ok() || transcript.empty()) {
    showReply(responseSummary(response, "I could not hear that. Try again."));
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
  if (!recording || !board::beginMic()) {
    setMessage("Microphone unavailable", "Check the CoreS3 microphone and try again.");
    return;
  }
  recordedSamples = 0;
  finishRecording = false;
  recordingProgressAt = millis();
  setActivity(Activity::Listening);
  setMessage(petName, "Listening. Release Talk to send.");
}

void updateRecording(uint32_t now) {
  finishRecording = finishRecording || !talk.down || recordedSamples >= moonpet::maxSamples;
  if (now - recordingProgressAt >= micFrameTimeoutMs) {
    board::endMic();
    setActivity(Activity::Quiet);
    setMessage("Microphone stopped", "Try holding Talk again.");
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

#ifndef MOONPET_DIYMORE_N16R8
void handleTouch() {
  int x, y;
  if (activity != Activity::Quiet || !board::clicked(x, y)) return;
  if (y >= 205 && view == View::Unlink) {
    if (x < 160) {
      const Reply response = postJson("/unlink");
      if (response.ok() || response.status == 401) clearIdentity();
      else setMessage("Unlink unavailable", "Connect to Wi-Fi or unlink from the pairing page.");
    } else {
      view = View::Pet;
      refreshPet(true);
    }
  } else if (y >= 205 && view == View::Pet && !approval.planId.empty()) {
    if (x < 160) confirmCare();
    else {
      approval = {};
      setMessage(petName, "Care plan cancelled.");
    }
  } else if (view == View::Pet && approval.planId.empty() && y < 26 && x >= 254) {
    view = View::Unlink;
    setMessage("Unlink this device?", "Pair again on your phone to restore access.");
  }
}
#endif

}  // namespace

void setup() {
  board::begin();
  board::display.setTextWrap(true);
  pinMode(board::talkPin, INPUT_PULLUP);
  recording = psramBuffer(moonpet::wavHeaderBytes + moonpet::maxSamples * 2);
  preferencesReady = preferences.begin("moonpet", false);
  if (preferencesReady) token = preferences.getString("device");
  paired = token.length() >= 36 && token.length() <= 128;
  if (!paired) token = "";
  if (!strlen(MOONPET_WIFI_SSID)) {
    setMessage("Wi-Fi setup required", "Add your Wi-Fi settings and flash the firmware again.");
    return;
  }
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(MOONPET_WIFI_SSID, MOONPET_WIFI_PASSWORD);
  configTime(0, 0, "time.cloudflare.com", "pool.ntp.org");
}

void loop() {
  board::update();
  uint32_t now = millis();
  talk.update(now);
#ifdef MOONPET_DIYMORE_N16R8
  confirm.update(now);
  const bool canConfirm = online && view == View::Pet && activity == Activity::Quiet && approval.valid(petId, now);
  const bool confirmed = moonpet::confirmButtonPressed(confirmArmed, canConfirm,
      !confirm.pending && !confirm.down, confirm.pressed);
#endif
  draw(now);
  if (!strlen(MOONPET_WIFI_SSID)) {
    delay(50);
    return;
  }
  const bool connected = WiFi.status() == WL_CONNECTED && time(nullptr) >= firstTrustedYear;
  if (online && !connected) {
    stopSpeech();
    if (activity == Activity::Listening) board::endMic();
    approval = {};
    setActivity(Activity::Quiet);
    view = View::Startup;
    setMessage("Reconnecting", "Waiting for Wi-Fi and a secure clock.");
  }
  if (!online && connected) nextPoll = now;
  online = connected;
  if (online) {
    if (activity == Activity::Speaking && !board::speaking()) {
      // Render the confirmation controls on the next frame before accepting touch.
      stopSpeech();
    } else if (activity == Activity::Listening) {
      updateRecording(now);
    } else if (activity == Activity::Quiet) {
      if (view != View::Unlink && moonpet::deadlineReached(now, nextPoll)) poll();
      now = millis();
      if (!approval.planId.empty() && !approval.valid(petId, now)) {
        approval = {};
        setMessage(petName, "Ask for a fresh care plan.");
      }
      if (talk.pressed && paired && view == View::Pet && !petId.empty()) beginRecording();
      else {
#ifdef MOONPET_DIYMORE_N16R8
        if (confirmed) confirmCare();
#else
        handleTouch();
#endif
      }
    }
  }
  delay(5);
}
