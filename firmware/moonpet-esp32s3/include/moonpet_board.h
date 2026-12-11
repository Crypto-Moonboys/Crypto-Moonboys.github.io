#pragma once

#include "moonpet_protocol.h"

#ifdef MOONPET_DIYMORE_N16R8
#include "moonpet_diymore_audio.h"
#include "moonpet_diymore_display.h"
#else
#include <M5Unified.h>
#endif

namespace moonpet {
namespace board {

constexpr unsigned talkPin = 8;

#ifdef MOONPET_DIYMORE_N16R8

constexpr unsigned confirmPin = 13;
constexpr bool hasTouch = false;
static auto& display = diymore_display::display;

inline void begin() {
  display.init();
  display.setRotation(1);
  pinMode(confirmPin, INPUT_PULLUP);
}

inline void update() {}
inline bool clicked(int&, int&) { return false; }
using diymore_audio::beginMic;
using diymore_audio::endMic;
using diymore_audio::micRecording;
using diymore_audio::record;
using diymore_audio::play;
using diymore_audio::speaking;
using diymore_audio::stopSpeech;

#else

constexpr bool hasTouch = true;
static auto& display = M5.Display;

inline void begin() {
  auto config = M5.config();
  config.internal_mic = true;
  config.internal_spk = true;
  M5.begin(config);
  display.setRotation(1);
  M5.Speaker.end();
  M5.Mic.end();
}

inline void update() { M5.update(); }

inline bool clicked(int& x, int& y) {
  if (!M5.Touch.getCount()) return false;
  const auto touch = M5.Touch.getDetail(0);
  if (!touch.wasClicked()) return false;
  x = touch.x;
  y = touch.y;
  return true;
}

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
