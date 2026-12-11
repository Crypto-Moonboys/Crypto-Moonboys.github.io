#pragma once

#include "moonpet_protocol.h"

#ifdef MOONPET_DIYMORE_N16R8
#include "moonpet_diymore_audio.h"
#include "moonpet_diymore_display.h"
#elif defined(MOONPET_WAVESHARE_35)
#include "moonpet_waveshare35.h"
#elif defined(MOONPET_CARDPUTER_ADV)
#include "moonpet_cardputer_adv_keys.h"
#else
#include <M5Unified.h>
#endif

namespace moonpet {
namespace board {

#ifdef MOONPET_DIYMORE_N16R8

constexpr unsigned talkPin = 8;
constexpr unsigned confirmPin = 13;
constexpr bool hasTouch = false;
constexpr bool talkOnDisplay = false;
constexpr bool keyboardControls = false;
static auto& display = diymore_display::display;

inline void begin() {
  display.init();
  display.setRotation(1);
  pinMode(talkPin, INPUT_PULLUP);
  pinMode(confirmPin, INPUT_PULLUP);
}

inline void update() {}
inline bool talkDown() { return digitalRead(talkPin) == LOW; }
inline bool confirmDown() { return digitalRead(confirmPin) == LOW; }
inline bool cancelDown() { return false; }
inline bool touchDown(int&, int&) { return false; }
inline bool clicked(int&, int&) { return false; }
using diymore_audio::beginMic;
using diymore_audio::endMic;
using diymore_audio::micRecording;
using diymore_audio::record;
using diymore_audio::play;
using diymore_audio::speaking;
using diymore_audio::stopSpeech;

#elif defined(MOONPET_WAVESHARE_35)

constexpr bool hasTouch = true;
constexpr bool talkOnDisplay = true;
constexpr bool keyboardControls = false;
static auto& display = waveshare35::display;

inline void begin() { waveshare35::beginDisplay(); }
inline void update() { waveshare35::updateTouch(); }
inline bool talkDown() { return false; }
inline bool confirmDown() { return false; }
inline bool cancelDown() { return false; }
using waveshare35::touchDown;
using waveshare35::clicked;
using waveshare35::beginMic;
using waveshare35::endMic;
using waveshare35::micRecording;
using waveshare35::record;
using waveshare35::play;
using waveshare35::speaking;
using waveshare35::stopSpeech;

#else

#ifdef MOONPET_CARDPUTER_ADV
constexpr bool hasTouch = false;
constexpr bool keyboardControls = true;
#else
constexpr unsigned talkPin = 8;
constexpr bool hasTouch = true;
constexpr bool keyboardControls = false;
#endif
constexpr bool talkOnDisplay = false;
static auto& display = M5.Display;

inline void begin() {
  auto config = M5.config();
  config.internal_mic = true;
  config.internal_spk = true;
  M5.begin(config);
  display.setRotation(1);
#ifdef MOONPET_CARDPUTER_ADV
  cardputer_keys::begin();
#else
  pinMode(talkPin, INPUT_PULLUP);
#endif
  M5.Speaker.end();
  M5.Mic.end();
}

inline void update() {
  M5.update();
#ifdef MOONPET_CARDPUTER_ADV
  cardputer_keys::update();
#endif
}

#ifdef MOONPET_CARDPUTER_ADV
inline bool talkDown() { return cardputer_keys::state().talk; }
inline bool confirmDown() { return cardputer_keys::state().confirm; }
inline bool cancelDown() { return cardputer_keys::state().cancel; }
inline bool touchDown(int&, int&) { return false; }
inline bool clicked(int&, int&) { return false; }
#else
inline bool talkDown() { return digitalRead(talkPin) == LOW; }
inline bool confirmDown() { return false; }
inline bool cancelDown() { return false; }

inline bool touchDown(int& x, int& y) {
  if (!M5.Touch.getCount()) return false;
  const auto touch = M5.Touch.getDetail(0);
  if (!touch.isPressed()) return false;
  x = touch.x;
  y = touch.y;
  return true;
}

inline bool clicked(int& x, int& y) {
  if (!M5.Touch.getCount()) return false;
  const auto touch = M5.Touch.getDetail(0);
  if (!touch.wasClicked()) return false;
  x = touch.x;
  y = touch.y;
  return true;
}
#endif

inline bool beginMic() { return M5.Mic.begin(); }
inline void endMic() { M5.Mic.end(); }
inline bool micRecording() { return M5.Mic.isRecording(); }
inline bool record(int16_t* samples, size_t count) { return M5.Mic.record(samples, count, sampleRate, false); }

inline bool play(const int16_t* samples, size_t count) {
  if (!M5.Speaker.begin()) return false;
  M5.Speaker.setVolume(120);
  if (M5.Speaker.playRaw(samples, count, sampleRate, false)) return true;
  M5.Speaker.end();
  return false;
}

inline bool speaking() { return M5.Speaker.isPlaying(); }
inline void stopSpeech() {
  M5.Speaker.stop();
  M5.Speaker.end();
}

#endif

}  // namespace board
}  // namespace moonpet
