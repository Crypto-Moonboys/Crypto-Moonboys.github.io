#pragma once

#include <cstddef>
#include <cstdint>

#include "esp_err.h"

namespace moonpet::s31::hardware {

enum class Action { TalkStart, Confirm, Cancel, WiFi, Unlink };
enum class Screen { Status, Pairing, Setup, Listening, Thinking, Speaking, Approval, Unlink };

struct View {
  Screen screen;
  const char* title;
  const char* message;
  bool talkAvailable;
  bool controlsAvailable;
  bool egg;
};

esp_err_t begin();
void show(const View& view);
bool readAction(Action& action);
bool talkHeld();
bool beginMic();
bool readMic(int16_t* mono, size_t samples);
void endMic();
bool play(const int16_t* mono, size_t samples);

}  // namespace moonpet::s31::hardware
