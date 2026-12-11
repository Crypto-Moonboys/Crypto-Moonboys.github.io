#pragma once

#include <cstddef>
#include <cstdint>
#include <cstring>
#include <string>

namespace moonpet {

constexpr size_t wavHeaderBytes = 44;
constexpr unsigned sampleRate = 16000;
constexpr unsigned frameSamples = 320;
constexpr unsigned recordSeconds = 8;
constexpr unsigned maxSamples = sampleRate * recordSeconds;
constexpr size_t maxReplyBytes = 640 * 1024;

inline void writeLittleEndian(uint8_t* bytes, uint32_t value, unsigned count) {
  for (unsigned i = 0; i < count; ++i) {
    bytes[i] = static_cast<uint8_t>(value >> (8 * i));
  }
}

inline bool writeWavHeader(uint8_t* out, size_t samples) {
  if (samples == 0 || samples > maxSamples) return false;
  const uint32_t bytes = static_cast<uint32_t>(2 * samples);
  std::memcpy(out, "RIFF", 4);
  writeLittleEndian(out + 4, 36 + bytes, 4);
  std::memcpy(out + 8, "WAVEfmt ", 8);
  writeLittleEndian(out + 16, 16, 4);
  writeLittleEndian(out + 20, 1, 2);
  writeLittleEndian(out + 22, 1, 2);
  writeLittleEndian(out + 24, sampleRate, 4);
  writeLittleEndian(out + 28, sampleRate * 2, 4);
  writeLittleEndian(out + 32, 2, 2);
  writeLittleEndian(out + 34, 16, 2);
  std::memcpy(out + 36, "data", 4);
  writeLittleEndian(out + 40, bytes, 4);
  return true;
}

inline bool validSpeech(size_t size) {
  return size > 0 && size <= maxReplyBytes && size % 2 == 0;
}

// Emit the same Transcribe JSON as a buffered base64 encoder without keeping
// a second audio-sized allocation on boards without PSRAM.
constexpr char wavJsonPrefix[] = "{\"mime_type\":\"audio/wav\",\"audio_base64\":\"";
class WavJson {
 public:
  WavJson(const uint8_t* bytes, size_t length) : bytes_(bytes), length_(length) {}

  size_t size() const { return prefixSize + 4 * ((length_ + 2) / 3) + 2; }
  size_t remaining() const { return size() - position_; }
  int peek() const {
    if (position_ >= size()) return -1;
    if (position_ < prefixSize) return wavJsonPrefix[position_];
    if (position_ == size() - 2) return '"';
    if (position_ == size() - 1) return '}';
    const size_t index = position_ - prefixSize;
    const size_t first = (index / 4) * 3;
    const size_t slot = index % 4;
    if ((slot == 2 && first + 1 >= length_) || (slot == 3 && first + 2 >= length_)) return '=';
    const uint32_t bits = (uint32_t(bytes_[first]) << 16)
      | (first + 1 < length_ ? uint32_t(bytes_[first + 1]) << 8 : 0)
      | (first + 2 < length_ ? uint32_t(bytes_[first + 2]) : 0);
    return "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"[(bits >> (18 - 6 * slot)) & 63];
  }
  int read() {
    const int value = peek();
    if (value >= 0) ++position_;
    return value;
  }

 private:
  static constexpr size_t prefixSize = sizeof(wavJsonPrefix) - 1;
  const uint8_t* bytes_;
  size_t length_;
  size_t position_ = 0;
};

enum class Intent { Unknown, Status, Remaining, Plan };

inline Intent intentForTranscript(const std::string& text) {
  std::string words = " ";
  for (const unsigned char c : text) {
    if (c >= 'A' && c <= 'Z') words += static_cast<char>(c + 'a' - 'A');
    else if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) words += static_cast<char>(c);
    else if (words.back() != ' ') words += ' ';
  }
  if (words.back() != ' ') words += ' ';
  const auto contains = [&words](const char* phrase) { return words.find(phrase) != std::string::npos; };
  if ((contains(" left ") || contains(" remaining ")) && (contains(" today ") || contains(" care "))) {
    return Intent::Remaining;
  }
  if (contains(" do not ") || contains(" don t ") || contains(" never ") || contains(" cancel ")) return Intent::Unknown;
  if (contains(" daily care ") || contains(" daily chores ") || contains(" care routine ") ||
      (contains(" recommended ") && (contains(" care ") || contains(" tasks ")))) return Intent::Plan;
  if (contains(" how ") || contains(" status ") || contains(" hello ") || contains(" hi ")) return Intent::Status;
  return Intent::Unknown;
}

inline bool deadlineReached(uint32_t now, uint32_t deadline) {
  return static_cast<int32_t>(now - deadline) >= 0;
}

inline bool shouldRefreshPetStatus(bool displayRequested, bool petChanged, bool reviewingPlan) {
  return petChanged || (displayRequested && !reviewingPlan);
}

// Arm only after the button is released while an approval is visible and ready.
// A press that began during speech, a request or startup cannot confirm a plan.
inline bool confirmButtonPressed(bool& armed, bool eligible, bool released, bool pressed) {
  if (!eligible || pressed) {
    const bool accepted = eligible && armed && pressed;
    armed = false;
    return accepted;
  }
  if (released) armed = true;
  return false;
}

// The board never interprets a transcript as permission to execute a plan.
struct Approval {
  std::string planId;
  std::string petId;
  uint32_t until = 0;

  bool valid(const std::string& currentPet, uint32_t now) const {
    return !planId.empty() && petId == currentPet && !deadlineReached(now, until);
  }

  std::string take(const std::string& currentPet, uint32_t now) {
    std::string result = valid(currentPet, now) ? planId : std::string{};
    *this = {};
    return result;
  }
};

}  // namespace moonpet
