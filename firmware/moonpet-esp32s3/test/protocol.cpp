#include "moonpet_protocol.h"

#include <array>
#include <cassert>
#include <iostream>

namespace {

uint32_t valueAt(const std::array<uint8_t, moonpet::wavHeaderBytes>& data, size_t offset, unsigned size) {
  uint32_t result = 0;
  for (unsigned i = 0; i < size; ++i) result |= uint32_t(data[offset + i]) << (8 * i);
  return result;
}

void audioTest() {
  std::array<uint8_t, moonpet::wavHeaderBytes> header{};
  assert(!moonpet::writeWavHeader(header.data(), 0));
  assert(!moonpet::writeWavHeader(header.data(), moonpet::maxSamples + 1));
  assert(moonpet::writeWavHeader(header.data(), 320));
  assert(std::memcmp(header.data(), "RIFF", 4) == 0);
  assert(std::memcmp(header.data() + 8, "WAVEfmt ", 8) == 0);
  assert(std::memcmp(header.data() + 36, "data", 4) == 0);
  assert(valueAt(header, 4, 4) == 676);
  assert(valueAt(header, 16, 4) == 16);
  assert(valueAt(header, 20, 2) == 1);
  assert(valueAt(header, 22, 2) == 1);
  assert(valueAt(header, 24, 4) == 16000);
  assert(valueAt(header, 28, 4) == 32000);
  assert(valueAt(header, 32, 2) == 2);
  assert(valueAt(header, 34, 2) == 16);
  assert(valueAt(header, 40, 4) == 640);
  assert(moonpet::validSpeech(640));
  assert(!moonpet::validSpeech(0));
  assert(!moonpet::validSpeech(641));
  assert(!moonpet::validSpeech(moonpet::maxReplyBytes + 2));
}

void audioUploadTest() {
  const uint8_t data[] = {0x00, 0xEF, 0xEF, 0xFF};
  const char* encoded[] = {"", "AA==", "AO8=", "AO/v", "AO/v/w=="};
  for (size_t length = 0; length <= sizeof(data); ++length) {
    moonpet::WavJson json(data, length);
    const size_t size = json.size();
    std::string output;
    for (size_t i = 0; i < size; ++i) {
      assert(json.remaining() == size - i);
      const int expected = json.peek();
      assert(expected >= 0);
      assert(json.read() == expected);
      output += static_cast<char>(expected);
    }
    assert(json.remaining() == 0);
    assert(json.read() == -1);
    assert(output == std::string(moonpet::wavJsonPrefix) + encoded[length] + "\"}");
  }
}

void intentTest() {
  using moonpet::Intent;
  assert(moonpet::intentForTranscript("How are you?") == Intent::Status);
  assert(moonpet::intentForTranscript("What’s left today?") == Intent::Remaining);
  assert(moonpet::intentForTranscript("What's still remaining today?") == Intent::Remaining);
  assert(moonpet::intentForTranscript("Do the recommended daily care tasks") == Intent::Plan);
  assert(moonpet::intentForTranscript("Do all recommended game tasks today.") == Intent::Plan);
  assert(moonpet::intentForTranscript("Don't do daily care") == Intent::Unknown);
  assert(moonpet::intentForTranscript("confirm care") == Intent::Unknown);
  assert(moonpet::intentForTranscript("yes do it") == Intent::Unknown);
}

void approvalTest() {
  moonpet::Approval approval;
  assert(approval.take("pet-A", 1).empty());
  approval.planId = "proof";
  approval.petId = "pet-A";
  approval.until = 5000;
  assert(approval.valid("pet-A", 4999));
  assert(approval.take("pet-A", 4999) == "proof");
  assert(!approval.valid("pet-A", 4999));
  assert(approval.take("pet-A", 4999).empty());

  approval.planId = "expired";
  approval.petId = "pet-A";
  approval.until = 5000;
  assert(approval.take("pet-A", 5000).empty());

  approval.planId = "another-pet";
  approval.petId = "pet-A";
  approval.until = 5000;
  assert(approval.take("pet-B", 4999).empty());
  assert(approval.take("pet-A", 4999).empty());

  constexpr uint32_t beforeWrap = UINT32_MAX - 20;
  assert(!moonpet::deadlineReached(beforeWrap, 20));
  assert(moonpet::deadlineReached(21, 20));
}

void physicalConfirmationTest() {
  bool armed = false;
  using moonpet::confirmButtonPressed;
  assert(!confirmButtonPressed(armed, false, true, false));
  assert(!confirmButtonPressed(armed, false, false, false));   // Press began while speaking.
  assert(!confirmButtonPressed(armed, true, false, true));     // Debounce completes after speech.
  assert(!confirmButtonPressed(armed, true, false, false));
  assert(!confirmButtonPressed(armed, true, true, false));     // Release before another press.
  assert(confirmButtonPressed(armed, true, false, true));
  assert(!confirmButtonPressed(armed, true, false, true));     // One approval per fresh press.
  assert(!confirmButtonPressed(armed, true, true, false));
  assert(!confirmButtonPressed(armed, false, false, true));    // Plan expired before the press.
}

void petStatusRefreshTest() {
  using moonpet::shouldRefreshPetStatus;
  moonpet::Approval preview;
  constexpr bool poll = true;
  constexpr bool samePet = false;
  assert(shouldRefreshPetStatus(poll, samePet, preview.valid("pet-A", 1000)));
  assert(!shouldRefreshPetStatus(false, samePet, false));  // Keep the voice request message during an internal read.

  preview.planId = "reviewed-care";
  preview.petId = "pet-A";
  preview.until = 2000;
  assert(!shouldRefreshPetStatus(poll, samePet, preview.valid("pet-A", 1999)));
  assert(shouldRefreshPetStatus(poll, samePet, preview.valid("pet-A", 2000)));
  assert(shouldRefreshPetStatus(false, true, preview.valid("pet-B", 1000)));
}

}  // namespace

int main() {
  audioTest();
  audioUploadTest();
  intentTest();
  approvalTest();
  physicalConfirmationTest();
  petStatusRefreshTest();
  std::cout << "Moonpet ESP32-S3 WAV, intent and one-use approval checks passed\n";
}
