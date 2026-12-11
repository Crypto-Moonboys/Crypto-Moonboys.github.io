#pragma once

#include <cstddef>
#include <cstdint>

#include "esp_err.h"

namespace moonpet::s31::hardware {

enum class Page { Today, Moonpet, Games, Wiki, World };
enum class Action {
  TalkStart, Confirm, Cancel, WiFi, Unlink, Today, Moonpet, Games, Wiki, World,
  Sync, Phone, Previous, Next, Back, FirstItem, SecondItem, ThirdItem
};
enum class Screen { Status, Pairing, Setup, Listening, Thinking, Speaking, Approval, Unlink, Companion, Phone, Answer };

struct Item {
  const char* title;
  const char* detail;
  bool link;
  bool selected;
};

struct View {
  Screen screen;
  const char* title;
  const char* message;
  bool talkAvailable;
  bool controlsAvailable;
  bool egg;
  Page page = Page::Moonpet;
  bool navigationAvailable = false;
  const Item* items = nullptr;
  size_t itemCount = 0;
  bool hasPrevious = false;
  bool hasNext = false;
  bool phoneAvailable = false;
  const char* qrUrl = nullptr;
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
