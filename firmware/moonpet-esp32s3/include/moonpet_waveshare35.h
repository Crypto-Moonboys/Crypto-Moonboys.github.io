#pragma once

#include <Arduino.h>
#include <M5GFX.h>
#include <Wire.h>
#include <driver/i2s.h>
#include <lgfx/v1/panel/Panel_LCD.hpp>

#include "moonpet_protocol.h"

namespace moonpet {
namespace waveshare35 {

// Waveshare ESP32-S3-Touch-LCD-3.5 (SKU 30733), V1 and V2.
// Hardware constants follow Waveshare's Arduino display and ES8311 examples.
constexpr uint8_t expander = 0x20;
constexpr uint8_t touchController = 0x38;
constexpr uint8_t codec = 0x18;
constexpr int lcdWidth = 320;
constexpr int lcdHeight = 480;

inline bool writeRegister(uint8_t chip, uint8_t reg, uint8_t value) {
  Wire.beginTransmission(chip);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

inline bool readRegisters(uint8_t chip, uint8_t reg, uint8_t* bytes, uint8_t size) {
  Wire.beginTransmission(chip);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0 || Wire.requestFrom(chip, size) != size) return false;
  for (unsigned i = 0; i < size; ++i) bytes[i] = Wire.read();
  return true;
}

class Display final : public lgfx::LGFX_Device {
 public:
  Display() {
    auto spi = bus_.config();
    spi.spi_host = SPI2_HOST;
    spi.spi_mode = 0;
    spi.freq_write = 40000000;
    spi.pin_sclk = 5;
    spi.pin_mosi = 1;
    spi.pin_miso = 2;
    spi.pin_dc = 3;
    spi.spi_3wire = false;
    bus_.config(spi);
    auto panel = panel_.config();
    panel.panel_width = panel.memory_width = lcdWidth;
    panel.panel_height = panel.memory_height = lcdHeight;
    panel.pin_cs = -1;  // The single LCD is continuously selected.
    panel.pin_rst = -1;  // TCA9554 output 1 resets the LCD.
    panel.invert = true;
    panel.rgb_order = false;
    panel.readable = false;
    panel.bus_shared = false;
    panel_.config(panel);
    panel_.setBus(&bus_);
    setPanel(&panel_);
  }

 private:
  struct ST7796 final : lgfx::Panel_LCD {
    const uint8_t* getInitCommands(uint8_t list) const override {
      // ST7796 power, porch, and gamma values for the Waveshare IPS panel.
      static constexpr uint8_t commands[] = {
        CMD_SWRESET, CMD_INIT_DELAY, 120,
        0xf0, 1, 0xc3,
        0xf0, 1, 0x96,
        0xb4, 1, 0x01,
        0xb6, 3, 0x80, 0x22, 0x3b,
        0xe8, 8, 0x40, 0x8a, 0, 0, 0x29, 0x19, 0xa5, 0x33,
        0xc1, 1, 0x06,
        0xc2, 1, 0xa7,
        0xc5, 1, 0x18,
        0xe0, 14, 0xf0, 0x09, 0x0b, 0x06, 0x04, 0x15, 0x2f, 0x54, 0x42, 0x3c, 0x17, 0x14, 0x18, 0x1b,
        0xe1, 14, 0xe0, 0x09, 0x0b, 0x06, 0x04, 0x03, 0x2b, 0x43, 0x42, 0x3b, 0x16, 0x14, 0x17, 0x1b,
        0xf0, 1, 0x3c,
        0xf0, 1, 0x69,
        CMD_SLPOUT, CMD_INIT_DELAY, 120,
        CMD_IDMOFF, 0,
        CMD_DISPON, CMD_INIT_DELAY, 120,
        0xff, 0xff,
      };
      return list == 0 ? commands : nullptr;
    }
  };
  lgfx::Bus_SPI bus_;
  ST7796 panel_;
};

static Display display;

inline void beginDisplay() {
  Wire.begin(8, 7, 400000);
  Wire.setTimeOut(15);
  uint8_t output;
  uint8_t direction;
  constexpr uint8_t resetBit = 0x02;
  if (readRegisters(expander, 0x01, &output, 1) && readRegisters(expander, 0x03, &direction, 1)) {
    writeRegister(expander, 0x01, output | resetBit);
    writeRegister(expander, 0x03, direction & ~resetBit);
    delay(10);
    writeRegister(expander, 0x01, output & ~resetBit);
    delay(10);
    writeRegister(expander, 0x01, output | resetBit);
    delay(200);
  }
  display.init();
  display.setRotation(1);
  pinMode(6, OUTPUT);  // LCD backlight.
  digitalWrite(6, HIGH);
}

struct Touch {
  bool down = false;
  bool clicked = false;
  int x = 0;
  int y = 0;
  int startX = 0;
  int startY = 0;
};

inline Touch& touch() {
  static Touch current;
  return current;
}

inline void updateTouch() {
  Touch& state = touch();
  uint8_t report[5];
  state.clicked = false;
  if (!readRegisters(touchController, 0x02, report, sizeof(report))) {
    state.down = false;
    return;
  }
  const unsigned points = report[0] & 0x0f;
  if (points != 1) {
    state.clicked = points == 0 && state.down &&
        abs(state.x - state.startX) <= 18 && abs(state.y - state.startY) <= 18;
    state.down = false;
    return;
  }
  const int rawX = ((report[1] & 0x0f) << 8) | report[2];
  const int rawY = ((report[3] & 0x0f) << 8) | report[4];
  if (rawX >= lcdWidth || rawY >= lcdHeight) {
    state.down = false;
    return;
  }
  // Convert native portrait coordinates to M5GFX rotation 1.
  state.x = rawY;
  state.y = lcdWidth - 1 - rawX;
  if (!state.down) {
    state.startX = state.x;
    state.startY = state.y;
  }
  state.down = true;
}

inline bool touchDown(int& x, int& y) {
  x = touch().x;
  y = touch().y;
  return touch().down;
}

inline bool clicked(int& x, int& y) {
  x = touch().x;
  y = touch().y;
  return touch().clicked;
}

constexpr i2s_port_t port = I2S_NUM_0;
constexpr unsigned channels = 2;
constexpr unsigned dmaBuffers = 6;
constexpr unsigned dmaFrames = sampleRate / 100;
constexpr uint32_t drainMs = (dmaBuffers + 1) * 10;
constexpr uint32_t transmitTimeoutMs = 250;
enum class Mode { Idle, Listening, Speaking };

struct Audio {
  Mode mode = Mode::Idle;
  int16_t input[frameSamples * channels]{};
  size_t inputBytes = 0;
  int16_t output[dmaFrames * channels]{};
  size_t outputBytes = sizeof(output);
  const int16_t* source = nullptr;
  size_t remaining = 0;
  uint32_t lastWrite = 0;
};

inline Audio& audio() {
  static Audio state;
  return state;
}

inline void closeAudio() {
  Audio& state = audio();
  if (state.mode == Mode::Idle) return;
  writeRegister(codec, 0x31, 0x60);  // Mute before stopping I2S clocks.
  i2s_driver_uninstall(port);
  state.mode = Mode::Idle;
  state.inputBytes = 0;
  state.outputBytes = sizeof(state.output);
  state.source = nullptr;
  state.remaining = 0;
}

inline bool configureCodec(bool listening) {
  static_assert(sampleRate == 16000, "ES8311 clock coefficients require 16 kHz");
  if (!writeRegister(codec, 0x00, 0x1f)) return false;
  delay(20);
  // ES8311 slave, I2S stereo slots, 16-bit samples and external 4.096 MHz MCLK.
  const uint8_t settings[][2] = {
    {0x00, 0x00}, {0x00, 0x80}, {0x01, 0x3f}, {0x02, 0x00},
    {0x03, 0x10}, {0x04, 0x10}, {0x05, 0x00}, {0x06, 0x03}, {0x07, 0x00}, {0x08, 0xff},
    {0x09, 0x0c}, {0x0a, 0x0c}, {0x0d, 0x01}, {0x0e, 0x02}, {0x12, 0x00}, {0x13, 0x10},
    {0x14, 0x1a}, {0x17, 0xc8}, {0x1c, 0x6a}, {0x32, 0xb2}, {0x37, 0x08},
  };
  for (const auto& setting : settings) {
    if (!writeRegister(codec, setting[0], setting[1])) return false;
  }
  return writeRegister(codec, 0x31, listening ? 0x60 : 0x00);
}

inline bool openAudio(Mode mode) {
  closeAudio();
  const bool listening = mode == Mode::Listening;
  i2s_config_t config{};
  config.mode = static_cast<i2s_mode_t>(I2S_MODE_MASTER | (listening ? I2S_MODE_RX : I2S_MODE_TX));
  config.sample_rate = sampleRate;
  config.bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT;
  config.channel_format = I2S_CHANNEL_FMT_RIGHT_LEFT;
  config.communication_format = I2S_COMM_FORMAT_STAND_I2S;
  config.dma_buf_count = dmaBuffers;
  config.dma_buf_len = dmaFrames;
  config.tx_desc_auto_clear = true;
  config.mclk_multiple = I2S_MCLK_MULTIPLE_256;
  if (i2s_driver_install(port, &config, 0, nullptr) != ESP_OK) return false;
  audio().mode = mode;
  i2s_pin_config_t pins{};
  pins.mck_io_num = 12;
  pins.bck_io_num = 13;
  pins.ws_io_num = 15;
  pins.data_out_num = listening ? I2S_PIN_NO_CHANGE : 16;
  pins.data_in_num = listening ? 14 : I2S_PIN_NO_CHANGE;
  if (i2s_set_pin(port, &pins) == ESP_OK && configureCodec(listening)) return true;
  closeAudio();
  return false;
}

inline bool beginMic() { return openAudio(Mode::Listening); }
inline void endMic() { if (audio().mode == Mode::Listening) closeAudio(); }
inline bool micRecording() { return false; }

inline bool record(int16_t* samples, size_t count) {
  Audio& state = audio();
  if (state.mode != Mode::Listening || count != frameSamples) return false;
  auto* next = reinterpret_cast<uint8_t*>(state.input) + state.inputBytes;
  size_t received = 0;
  if (i2s_read(port, next, sizeof(state.input) - state.inputBytes, &received, 0) != ESP_OK) {
    state.inputBytes = 0;
    return false;
  }
  state.inputBytes += received;
  if (state.inputBytes != sizeof(state.input)) return false;
  for (size_t i = 0; i < count; ++i) samples[i] = state.input[i * channels];
  state.inputBytes = 0;
  return true;
}

inline bool play(const int16_t* samples, size_t count) {
  if (!samples || !count || !openAudio(Mode::Speaking)) return false;
  audio().source = samples;
  audio().remaining = count;
  audio().lastWrite = millis();
  return true;
}

inline bool speaking() {
  Audio& state = audio();
  if (state.mode != Mode::Speaking) return false;
  const uint32_t now = millis();
  if (state.outputBytes == sizeof(state.output)) {
    if (!state.remaining) return now - state.lastWrite < drainMs;
    for (size_t i = 0; i < dmaFrames; ++i) {
      const int16_t sample = state.remaining ? *state.source++ / 2 : 0;
      if (state.remaining) --state.remaining;
      state.output[i * channels] = sample;
      state.output[i * channels + 1] = sample;
    }
    state.outputBytes = 0;
  }
  const auto* next = reinterpret_cast<const uint8_t*>(state.output) + state.outputBytes;
  size_t written = 0;
  if (i2s_write(port, next, sizeof(state.output) - state.outputBytes, &written, 0) != ESP_OK) return false;
  state.outputBytes += written;
  if (written) state.lastWrite = now;
  return now - state.lastWrite < transmitTimeoutMs;
}

inline void stopSpeech() { if (audio().mode == Mode::Speaking) closeAudio(); }

}  // namespace waveshare35
}  // namespace moonpet
