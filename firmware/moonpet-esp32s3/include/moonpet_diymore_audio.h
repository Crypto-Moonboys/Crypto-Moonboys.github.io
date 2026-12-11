#pragma once

#include <Arduino.h>
#include <driver/gpio.h>
#include <driver/i2s.h>
#include <esp_rom_gpio.h>
#include <soc/gpio_sig_map.h>

#include "moonpet_protocol.h"

namespace moonpet {
namespace diymore_audio {
namespace detail {

constexpr i2s_port_t port = I2S_NUM_0;
constexpr int bitClock = 4;
constexpr int wordSelect = 5;
constexpr int micData = 6;
constexpr gpio_num_t speakerData = GPIO_NUM_7;
constexpr size_t channels = 2;
constexpr int dmaBufferCount = 6;
constexpr size_t dmaFrames = sampleRate / 100;  // 10 ms at the protocol sample rate.
constexpr uint32_t drainMs = (dmaBufferCount + 1) * 10;
constexpr uint32_t transmitTimeoutMs = 250;

enum class Mode { Idle, Listening, Speaking };

struct Audio {
  Mode mode = Mode::Idle;
  bool micPrimed = false;
  int32_t micFrame[frameSamples * channels]{};
  size_t micBytes = 0;
  const int16_t* source = nullptr;
  size_t remaining = 0;
  int32_t speakerFrame[dmaFrames * channels]{};
  size_t speakerBytes = sizeof(speakerFrame);
  uint32_t lastWrite = 0;
};

inline Audio& audio() {
  static Audio state;
  return state;
}

inline void silenceSpeakerInput() {
  // With shared clocks, this keeps MAX98357A fed with zeros while RX is active.
  gpio_set_level(speakerData, 0);
  esp_rom_gpio_connect_out_signal(speakerData, SIG_GPIO_OUT_IDX, false, false);
  gpio_set_direction(speakerData, GPIO_MODE_OUTPUT);
}

inline void closePort() {
  Audio& state = audio();
  if (state.mode == Mode::Idle) return;
  silenceSpeakerInput();
  i2s_driver_uninstall(port);
  state.mode = Mode::Idle;
  state.source = nullptr;
  state.remaining = 0;
  state.micBytes = 0;
  state.speakerBytes = sizeof(state.speakerFrame);
}

inline bool openPort(Mode mode) {
  closePort();
  silenceSpeakerInput();
  const bool receive = mode == Mode::Listening;
  i2s_config_t config{};
  config.mode = static_cast<i2s_mode_t>(I2S_MODE_MASTER | (receive ? I2S_MODE_RX : I2S_MODE_TX));
  config.sample_rate = sampleRate;
  // INMP441 needs 64 BCLK cycles per stereo frame, even when its data is unused.
  config.bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT;
  config.channel_format = I2S_CHANNEL_FMT_RIGHT_LEFT;
  config.communication_format = I2S_COMM_FORMAT_STAND_I2S;
  config.dma_buf_count = dmaBufferCount;
  config.dma_buf_len = dmaFrames;
  config.tx_desc_auto_clear = true;
  if (i2s_driver_install(port, &config, 0, nullptr) != ESP_OK) return false;

  audio().mode = mode;
  i2s_pin_config_t pins{};
  pins.mck_io_num = I2S_PIN_NO_CHANGE;
  pins.bck_io_num = bitClock;
  pins.ws_io_num = wordSelect;
  pins.data_out_num = receive ? I2S_PIN_NO_CHANGE : speakerData;
  pins.data_in_num = receive ? micData : I2S_PIN_NO_CHANGE;
  if (i2s_set_pin(port, &pins) == ESP_OK) return true;
  closePort();
  return false;
}

inline int16_t microphoneSample(int32_t input) {
  // Take the high sixteen bits with modest fixed gain and saturate speech peaks.
  const int32_t amplified = input / 8192;
  if (amplified > INT16_MAX) return INT16_MAX;
  if (amplified < INT16_MIN) return INT16_MIN;
  return static_cast<int16_t>(amplified);
}

}  // namespace detail

inline bool beginMic() {
  using namespace detail;
  if (!openPort(Mode::Listening)) return false;
  Audio& state = audio();
  // TDK specifies 2^18 clocks at initial power-up and 2^14 after standby.
  const uint32_t warmup = state.micPrimed ? 20 : 270;
  const uint32_t started = millis();
  do {
    size_t discarded = 0;
    i2s_read(port, state.micFrame, sizeof(state.micFrame), &discarded, 0);
    delay(5);
  } while (millis() - started < warmup);
  // Drop the last DMA frames that were queued before the mic was ready.
  size_t discarded = 0;
  i2s_read(port, state.micFrame, sizeof(state.micFrame), &discarded, 0);
  state.micPrimed = true;
  return true;
}

inline void endMic() {
  if (detail::audio().mode == detail::Mode::Listening) detail::closePort();
}

// Capture is polled; no DMA operation retains the caller's destination buffer.
inline bool micRecording() { return false; }

inline bool record(int16_t* samples, size_t count) {
  using namespace detail;
  Audio& state = audio();
  if (state.mode != Mode::Listening || count != frameSamples) return false;
  auto* next = reinterpret_cast<uint8_t*>(state.micFrame) + state.micBytes;
  size_t bytesRead = 0;
  if (i2s_read(port, next, sizeof(state.micFrame) - state.micBytes, &bytesRead, 0) != ESP_OK) {
    state.micBytes = 0;
    return false;
  }
  state.micBytes += bytesRead;
  if (state.micBytes != sizeof(state.micFrame)) return false;
  for (size_t i = 0; i < count; ++i) samples[i] = microphoneSample(state.micFrame[i * channels]);
  state.micBytes = 0;
  return true;
}

inline bool play(const int16_t* samples, size_t count) {
  using namespace detail;
  if (!samples || count == 0 || !openPort(Mode::Speaking)) return false;
  Audio& state = audio();
  state.source = samples;
  state.remaining = count;
  state.lastWrite = millis();
  return true;
}

inline bool speaking() {
  using namespace detail;
  Audio& state = audio();
  if (state.mode != Mode::Speaking) return false;
  const uint32_t now = millis();
  if (state.speakerBytes == sizeof(state.speakerFrame)) {
    if (!state.remaining) return now - state.lastWrite < drainMs;
    for (size_t i = 0; i < dmaFrames; ++i) {
      // Drive both slots and limit level to half scale for the external amp.
      const int32_t word = state.remaining ? static_cast<int32_t>(*state.source++) * 32768 : 0;
      if (state.remaining) --state.remaining;
      state.speakerFrame[i * channels] = word;
      state.speakerFrame[i * channels + 1] = word;
    }
    state.speakerBytes = 0;
  }

  const auto* next = reinterpret_cast<const uint8_t*>(state.speakerFrame) + state.speakerBytes;
  size_t bytesWritten = 0;
  if (i2s_write(port, next, sizeof(state.speakerFrame) - state.speakerBytes, &bytesWritten, 0) != ESP_OK) return false;
  state.speakerBytes += bytesWritten;
  if (bytesWritten) state.lastWrite = now;
  return now - state.lastWrite < transmitTimeoutMs;
}

inline void stopSpeech() {
  if (detail::audio().mode == detail::Mode::Speaking) detail::closePort();
}

}  // namespace diymore_audio
}  // namespace moonpet
