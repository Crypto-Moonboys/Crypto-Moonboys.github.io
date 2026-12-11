#pragma once

#include <M5Unified.h>

namespace moonpet {
namespace cardputer_keys {

// The ADV keyboard uses a TCA8418 with seven rows and eight columns.
// Matrix numbers are from M5Stack's Cardputer keyboard mapping.
constexpr uint8_t address = 0x34;
constexpr uint8_t statusReg = 0x02;
constexpr uint8_t countReg = 0x03;
constexpr uint8_t eventReg = 0x04;
constexpr uint8_t overflow = 0x08;
constexpr uint32_t busHz = 100000;

struct Keys {
  bool talk = false;
  bool confirm = false;
  bool cancel = false;
};

inline Keys& state() {
  static Keys keys;
  return keys;
}

inline bool& available() {
  static bool ready = false;
  return ready;
}

inline bool read(uint8_t reg, uint8_t& value) {
  return M5.In_I2C.readRegister(address, reg, &value, 1, busHz);
}

inline bool write(uint8_t reg, uint8_t value) {
  return M5.In_I2C.writeRegister8(address, reg, value, busHz);
}

inline void update() {
  if (!available()) return;
  uint8_t status;
  uint8_t count;
  if (!read(statusReg, status) || !read(countReg, count)) {
    state() = {};
    return;
  }
  Keys next = status & overflow ? Keys{} : state();
  for (unsigned pending = count & 0x0f; pending; --pending) {
    uint8_t event;
    if (!read(eventReg, event)) {
      state() = {};
      return;
    }
    if (status & overflow) continue;
    const bool down = event & 0x80;
    switch (event & 0x7f) {
      case 68: next.talk = down; break;      // Space.
      case 67: next.confirm = down; break;   // Enter.
      case 65: next.cancel = down; break;    // Backspace.
    }
  }
  if (status) write(statusReg, status);
  state() = next;
}

inline void begin() {
  // Only initialise this matrix on the ADV identified by M5Unified.
  state() = {};
  available() = M5.getBoard() == m5::board_t::board_M5CardputerADV
      && write(0x01, 0)       // Polling requires no keypad interrupt.
      && write(0x1d, 0x7f)    // ROW0–ROW6.
      && write(0x1e, 0xff)    // COL0–COL7.
      && write(0x1f, 0x00);
  // The startup Wi-Fi gesture can already be held when keypad scanning begins.
  if (available()) delay(50);
  update();
}

}  // namespace cardputer_keys
}  // namespace moonpet
