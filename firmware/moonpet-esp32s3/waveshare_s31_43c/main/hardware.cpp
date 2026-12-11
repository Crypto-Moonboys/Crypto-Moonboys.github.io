#include "hardware.h"

#include <algorithm>
#include <array>
#include <atomic>
#include <cstdlib>
#include <cstring>
#include <string>

#include "esp_board_manager_includes.h"
#include "esp_codec_dev.h"
#include "esp_heap_caps.h"
#include "esp_lv_adapter.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "lvgl.h"

#include "moonpet_protocol.h"

namespace moonpet::s31::hardware {
namespace {

constexpr unsigned nativeSampleRate = 48000;
constexpr unsigned nativeChannels = 2;
constexpr unsigned rateRatio = nativeSampleRate / moonpet::sampleRate;
constexpr size_t nativeFrameSize = moonpet::frameSamples * rateRatio * nativeChannels;
constexpr size_t nativeFrameBytes = nativeFrameSize * sizeof(int16_t);
constexpr uint16_t displayWidth = 800;
constexpr uint16_t displayHeight = 480;
constexpr uint32_t backdropColor = 0x101720;
constexpr uint32_t panelColor = 0x172530;
constexpr uint32_t textColor = 0xf4f7fa;
constexpr uint32_t mutedColor = 0xa4b7c8;
constexpr uint32_t cyanColor = 0x76e0e7;
constexpr uint32_t coralColor = 0xffaaa2;
constexpr uint32_t limeColor = 0xc5ed99;

// 6.8 kHz low-pass windowed-sinc filter before decimating 48 kHz to 16 kHz.
constexpr std::array<int32_t, 15> micTaps{
    -6, -176, -508, -462, 1010, 4200, 7704, 9244, 7704, 4200, 1010, -462, -508, -176, -6
};
static_assert(rateRatio == 3 && nativeSampleRate % moonpet::sampleRate == 0);

struct QueuedAction {
  Action action;
  uint32_t generation;
};

struct Control {
  Action action;
  lv_obj_t* button = nullptr;
  lv_obj_t* label = nullptr;
  uint32_t pressGeneration = 0;
};

struct AudioDevice {
  explicit AudioDevice(const char* deviceName) : name(deviceName) {}

  const char* name;
  dev_audio_codec_handles_t* handles = nullptr;
  int16_t* buffer = nullptr;
  bool ready = false;
  bool opened = false;

  bool open() {
    if (ready) return false;
    if (esp_board_manager_init_device_by_name(name) != ESP_OK) return false;
    ready = true;
    void* device = nullptr;
    if (esp_board_manager_get_device_handle(name, &device) != ESP_OK || !device) {
      close();
      return false;
    }
    handles = static_cast<dev_audio_codec_handles_t*>(device);
    esp_codec_dev_sample_info_t format{};
    format.sample_rate = nativeSampleRate;
    format.channel = nativeChannels;
    format.bits_per_sample = 16;
    format.mclk_multiple = 256;
    if (!handles->codec_dev || esp_codec_dev_open(handles->codec_dev, &format) != ESP_CODEC_DEV_OK) {
      close();
      return false;
    }
    opened = true;
    buffer = static_cast<int16_t*>(heap_caps_malloc(nativeFrameBytes, MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL));
    if (!buffer) {
      close();
      return false;
    }
    return true;
  }

  void close() {
    if (opened) esp_codec_dev_close(handles->codec_dev);
    if (ready) esp_board_manager_deinit_device_by_name(name);
    std::free(buffer);
    handles = nullptr;
    buffer = nullptr;
    opened = false;
    ready = false;
  }
};

QueueHandle_t actions = nullptr;
std::atomic<uint32_t> generation{1};
std::atomic<uint32_t> held{0};
Screen screen = Screen::Status;
bool talkAvailable = false;
bool controlsAvailable = false;
bool navigationAvailable = false;
bool hasPrevious = false;
bool hasNext = false;
bool phoneAvailable = false;
bool immediateTalk = false;
bool egg = false;
std::array<bool, 3> itemLinks{};

lv_obj_t* heading = nullptr;
lv_obj_t* message = nullptr;
lv_obj_t* notice = nullptr;
lv_obj_t* hint = nullptr;
lv_obj_t* face = nullptr;
lv_obj_t* leftEye = nullptr;
lv_obj_t* rightEye = nullptr;
lv_obj_t* mouth = nullptr;
lv_obj_t* crack = nullptr;
lv_obj_t* petPanel = nullptr;
lv_obj_t* content = nullptr;
lv_obj_t* qr = nullptr;
std::string qrValue;
Control talk{Action::TalkStart};
Control approve{Action::Confirm};
Control cancel{Action::Cancel};
Control wifi{Action::WiFi};
Control unlink{Action::Unlink};
Control sync{Action::Sync};
Control phone{Action::Phone};
Control previous{Action::Previous};
Control next{Action::Next};
Control back{Action::Back};
std::array<Control, 5> tabs{{{Action::Today}, {Action::Moonpet}, {Action::Games}, {Action::Wiki}, {Action::World}}};
std::array<Control, 3> rows{{{Action::FirstItem}, {Action::SecondItem}, {Action::ThirdItem}}};
std::array<lv_obj_t*, 3> details{};

AudioDevice microphone{"audio_adc"};
std::array<int32_t, micTaps.size()> micHistory{};
size_t micCursor = 0;

lv_obj_t* block(lv_obj_t* parent, int x, int y, int width, int height, int radius, uint32_t color) {
  auto* obj = lv_obj_create(parent);
  lv_obj_remove_style_all(obj);
  lv_obj_clear_flag(obj, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_clear_flag(obj, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_set_pos(obj, x, y);
  lv_obj_set_size(obj, width, height);
  lv_obj_set_style_radius(obj, radius, 0);
  lv_obj_set_style_bg_color(obj, lv_color_hex(color), 0);
  lv_obj_set_style_bg_opa(obj, LV_OPA_COVER, 0);
  return obj;
}

lv_obj_t* label(lv_obj_t* parent, const lv_font_t* font, uint32_t color) {
  auto* obj = lv_label_create(parent);
  lv_obj_set_style_text_font(obj, font, 0);
  lv_obj_set_style_text_color(obj, lv_color_hex(color), 0);
  return obj;
}

void visible(lv_obj_t* obj, bool show) {
  if (show) lv_obj_remove_flag(obj, LV_OBJ_FLAG_HIDDEN);
  else lv_obj_add_flag(obj, LV_OBJ_FLAG_HIDDEN);
}

bool interactive(Action action) {
  switch (action) {
    case Action::TalkStart: return talkAvailable && (screen == Screen::Status || screen == Screen::Companion);
    case Action::Confirm: return controlsAvailable && (screen == Screen::Approval || screen == Screen::Unlink);
    case Action::Cancel: return controlsAvailable &&
        (screen == Screen::Approval || screen == Screen::Unlink || screen == Screen::Setup);
    case Action::WiFi: return controlsAvailable &&
        (screen == Screen::Status || screen == Screen::Pairing || screen == Screen::Companion);
    case Action::Unlink: return controlsAvailable && navigationAvailable;
    case Action::Today: case Action::Moonpet: case Action::Games: case Action::Wiki: case Action::World:
      return navigationAvailable;
    case Action::Sync: return navigationAvailable && controlsAvailable;
    case Action::Phone: return phoneAvailable && controlsAvailable;
    case Action::Previous: return screen == Screen::Companion && hasPrevious;
    case Action::Next: return screen == Screen::Companion && hasNext;
    case Action::Back: return screen == Screen::Phone || screen == Screen::Answer;
    case Action::FirstItem: return screen == Screen::Companion && itemLinks[0];
    case Action::SecondItem: return screen == Screen::Companion && itemLinks[1];
    case Action::ThirdItem: return screen == Screen::Companion && itemLinks[2];
  }
  return false;
}

bool queueAction(Action action, uint32_t currentGeneration) {
  const QueuedAction pending{action, currentGeneration};
  return xQueueSend(actions, &pending, 0) == pdPASS;
}

void touchControl(lv_event_t* event) {
  auto& control = *static_cast<Control*>(lv_event_get_user_data(event));
  const auto code = lv_event_get_code(event);
  const auto current = generation.load();
  if (control.action == Action::TalkStart && !immediateTalk) {
    if (code == LV_EVENT_PRESSED && interactive(control.action) && !held.exchange(1)) {
      if (!queueAction(control.action, current)) held.store(0);
    } else if (code == LV_EVENT_RELEASED || code == LV_EVENT_PRESS_LOST ||
               code == LV_EVENT_CANCEL || code == LV_EVENT_INDEV_RESET) {
      held.store(0);
    }
    return;
  }
  if (code == LV_EVENT_PRESSED) {
    control.pressGeneration = interactive(control.action) ? current : 0;
  } else if (code == LV_EVENT_CLICKED) {
    if (control.pressGeneration == current && interactive(control.action)) queueAction(control.action, current);
    control.pressGeneration = 0;
  } else if (code == LV_EVENT_PRESS_LOST || code == LV_EVENT_CANCEL || code == LV_EVENT_INDEV_RESET) {
    control.pressGeneration = 0;
  }
}

void addControl(lv_obj_t* parent, Control& control, int x, int y, int width, int height,
                const char* text, uint32_t bg, uint32_t fg) {
  control.button = lv_button_create(parent);
  lv_obj_remove_style_all(control.button);
  lv_obj_set_pos(control.button, x, y);
  lv_obj_set_size(control.button, width, height);
  lv_obj_set_style_radius(control.button, 12, 0);
  lv_obj_set_style_bg_opa(control.button, LV_OPA_COVER, 0);
  lv_obj_set_style_bg_color(control.button, lv_color_hex(bg), 0);
  lv_obj_set_style_bg_opa(control.button, LV_OPA_80, LV_STATE_PRESSED);
  control.label = label(control.button, &lv_font_montserrat_16, fg);
  lv_label_set_text(control.label, text);
  lv_obj_center(control.label);
  lv_obj_add_event_cb(control.button, touchControl, LV_EVENT_ALL, &control);
  visible(control.button, false);
}

void animate(lv_timer_t*) {
  const auto now = lv_tick_get();
  const bool blink = now % 4200 < 160;
  const bool listening = screen == Screen::Listening;
  const bool speaking = screen == Screen::Speaking;
  const int bob = (speaking || listening) && (now / 180) % 2 ? 7 : 0;
  lv_obj_set_y(face, egg ? 118 - bob : 126 - bob);
  lv_obj_set_height(leftEye, blink ? 5 : 19);
  lv_obj_set_height(rightEye, blink ? 5 : 19);
  lv_obj_set_height(mouth, speaking && bob ? 17 : 5);
}

void createUi() {
  auto* root = lv_screen_active();
  lv_obj_clear_flag(root, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_set_style_bg_color(root, lv_color_hex(backdropColor), 0);
  lv_obj_set_style_bg_opa(root, LV_OPA_COVER, 0);

  block(root, 20, 20, 760, 64, 14, panelColor);
  heading = label(root, &lv_font_montserrat_28, textColor);
  lv_obj_set_pos(heading, 40, 36);
  lv_obj_set_width(heading, 530);
  lv_label_set_long_mode(heading, LV_LABEL_LONG_DOT);
  lv_label_set_text(heading, "Moonpet");
  notice = label(root, &lv_font_montserrat_14, mutedColor);
  lv_obj_set_pos(notice, 36, 84);
  lv_obj_set_width(notice, 720);
  lv_label_set_long_mode(notice, LV_LABEL_LONG_DOT);
  visible(notice, false);

  petPanel = block(root, 20, 100, 250, 234, 18, panelColor);
  face = block(root, 67, 126, 156, 137, 36, cyanColor);
  leftEye = block(face, 42, 57, 16, 19, 6, backdropColor);
  rightEye = block(face, 98, 57, 16, 19, 6, backdropColor);
  mouth = block(face, 63, 92, 30, 5, 2, backdropColor);
  crack = block(face, 41, 59, 30, 26, 0, cyanColor);
  lv_obj_set_style_bg_opa(crack, LV_OPA_TRANSP, 0);
  block(crack, 12, 0, 6, 25, 2, backdropColor);
  block(crack, 0, 9, 30, 6, 2, backdropColor);
  visible(crack, false);

  hint = label(root, &lv_font_montserrat_16, mutedColor);
  lv_obj_align_to(hint, face, LV_ALIGN_OUT_BOTTOM_MID, 0, 35);
  lv_label_set_text(hint, "Your Moonpet");

  qr = lv_qrcode_create(root);
  lv_qrcode_set_size(qr, 210);
  lv_qrcode_set_dark_color(qr, lv_color_hex(0x101720));
  lv_qrcode_set_light_color(qr, lv_color_white());
  lv_qrcode_set_quiet_zone(qr, true);
  lv_obj_set_pos(qr, 40, 112);
  visible(qr, false);

  content = block(root, 286, 100, 494, 234, 18, panelColor);
  message = label(content, &lv_font_montserrat_16, textColor);
  lv_label_set_long_mode(message, LV_LABEL_LONG_WRAP);
  lv_obj_set_style_text_line_space(message, 6, 0);
  lv_obj_set_pos(message, 22, 24);
  lv_obj_set_width(message, 450);
  lv_label_set_text(message, "Starting Moonpet");

  addControl(root, talk, 200, 349, 400, 54, "Hold to talk", cyanColor, backdropColor);
  addControl(root, approve, 112, 370, 270, 84, "Confirm care", limeColor, backdropColor);
  addControl(root, cancel, 418, 370, 270, 84, "Cancel", panelColor, textColor);
  addControl(root, unlink, 580, 30, 80, 44, "Unlink", backdropColor, mutedColor);
  addControl(root, wifi, 670, 30, 94, 44, "Wi-Fi", backdropColor, textColor);
  addControl(root, sync, 449, 349, 122, 54, "Sync now", panelColor, textColor);
  addControl(root, phone, 585, 349, 195, 54, "Open on phone", panelColor, textColor);
  addControl(root, previous, 20, 349, 105, 54, "Previous", panelColor, textColor);
  addControl(root, next, 136, 349, 105, 54, "Next", panelColor, textColor);
  addControl(root, back, 20, 349, 105, 54, "Back", panelColor, textColor);

  constexpr const char* tabNames[] = {"Today", "Moonpet", "Games", "Wiki", "My World"};
  for (size_t index = 0; index < tabs.size(); ++index) {
    addControl(root, tabs[index], 20 + 154 * index, 416, 145, 47, tabNames[index], panelColor, textColor);
  }
  for (size_t index = 0; index < rows.size(); ++index) {
    auto& row = rows[index];
    addControl(content, row, 16, 12 + 72 * index, 728, 66, "", backdropColor, textColor);
    lv_obj_set_align(row.label, LV_ALIGN_TOP_LEFT);
    lv_obj_set_pos(row.label, 15, 7);
    lv_obj_set_width(row.label, 692);
    lv_obj_set_height(row.label, 20);
    lv_label_set_long_mode(row.label, LV_LABEL_LONG_DOT);
    details[index] = label(row.button, &lv_font_montserrat_14, mutedColor);
    lv_obj_set_pos(details[index], 15, 32);
    lv_obj_set_width(details[index], 692);
    lv_obj_set_height(details[index], 24);
    lv_label_set_long_mode(details[index], LV_LABEL_LONG_DOT);
  }
  lv_timer_create(animate, 80, nullptr);
}

// Waveshare's comprehensive test shows the ES8389 capture clock coefficients.
// The beta codec driver can select 64fs with DAC reference disabled on this board.
bool configureMicClock(const dev_audio_codec_handles_t* adc) {
  if (!adc->codec_if || !adc->data_if || !adc->data_if->get_bus_info) return false;
  const auto& hardware = adc->codec_if->hw_base;
  if (!hardware.get_reg || !hardware.set_reg) return false;
  esp_codec_dev_bus_info_t bus{};
  if (adc->data_if->get_bus_info(adc->data_if, ESP_CODEC_DEV_TYPE_IN, &bus) != ESP_CODEC_DEV_OK ||
      bus.mode != ESP_CODEC_DEV_I2S_MODE_STD_PHILIPS || bus.sample_rate != nativeSampleRate ||
      bus.total_slot != nativeChannels || bus.slot_bit != 16 || bus.total_frame_bits != 32) return false;

  int source = 0, reference = 0;
  if (hardware.get_reg(&hardware, 0x02, &source) != ESP_CODEC_DEV_OK ||
      hardware.get_reg(&hardware, 0x23, &reference) != ESP_CODEC_DEV_OK) return false;
  if ((source & 0xc0) != 0x40 || (reference & 0x80) != 0) return false;

  constexpr uint8_t registers[][2] = {{0x05, 0x45}, {0x06, 0xa4}, {0x07, 0xd0}, {0x09, 0xd1}};
  for (const auto& reg : registers) {
    int value = 0;
    if (hardware.get_reg(&hardware, reg[0], &value) != ESP_CODEC_DEV_OK) return false;
    if (value != reg[1] &&
        (hardware.set_reg(&hardware, reg[0], reg[1]) != ESP_CODEC_DEV_OK ||
         hardware.get_reg(&hardware, reg[0], &value) != ESP_CODEC_DEV_OK || value != reg[1])) return false;
  }
  return true;
}

}  // namespace

esp_err_t begin() {
  actions = xQueueCreate(8, sizeof(QueuedAction));
  if (!actions) return ESP_ERR_NO_MEM;
  for (const char* name : {"display_lcd", "lcd_touch", "lcd_brightness"}) {
    const auto code = esp_board_manager_init_device_by_name(name);
    if (code != ESP_OK) return code;
  }
  void* lcdHandle = nullptr;
  void* lcdConfig = nullptr;
  void* touchHandle = nullptr;
  if (esp_board_manager_get_device_handle("display_lcd", &lcdHandle) != ESP_OK || !lcdHandle ||
      esp_board_manager_get_device_config("display_lcd", &lcdConfig) != ESP_OK || !lcdConfig ||
      esp_board_manager_get_device_handle("lcd_touch", &touchHandle) != ESP_OK || !touchHandle) {
    return ESP_ERR_INVALID_STATE;
  }
  const auto* lcd = static_cast<const dev_display_lcd_handles_t*>(lcdHandle);
  const auto* config = static_cast<const dev_display_lcd_config_t*>(lcdConfig);
  const auto* touch = static_cast<const dev_lcd_touch_handles_t*>(touchHandle);
  if (config->lcd_width != displayWidth || config->lcd_height != displayHeight) return ESP_ERR_INVALID_STATE;

  esp_lv_adapter_config_t adapter{};
  adapter.task_priority = 4;
  adapter.task_stack_size = ESP_LV_ADAPTER_DEFAULT_STACK_SIZE;
  adapter.task_core_id = ESP_LV_ADAPTER_DEFAULT_TASK_CORE_ID;
  adapter.tick_period_ms = 5;
  adapter.task_min_delay_ms = ESP_LV_ADAPTER_DEFAULT_TASK_MIN_DELAY_MS;
  adapter.task_max_delay_ms = ESP_LV_ADAPTER_DEFAULT_TASK_MAX_DELAY_MS;
  adapter.auto_sleep.mode = ESP_LV_ADAPTER_AUTO_SLEEP_MODE_DISABLED;
  adapter.auto_sleep.idle_timeout_ms = ESP_LV_ADAPTER_DEFAULT_AUTO_SLEEP_TIMEOUT_MS;
  if (const auto code = esp_lv_adapter_init(&adapter); code != ESP_OK) return code;
  esp_lv_adapter_display_config_t displayConfig{};
  displayConfig.panel = lcd->panel_handle;
  displayConfig.panel_io = lcd->io_handle;
  displayConfig.profile = {
      ESP_LV_ADAPTER_DISPLAY_PROFILE_RGB_DEFAULT_CONFIG(displayWidth, displayHeight, ESP_LV_ADAPTER_ROTATE_0)
  };
  displayConfig.profile.buffer_height = 80;
  displayConfig.profile.use_psram = true;
  displayConfig.profile.require_double_buffer = true;
  displayConfig.tear_avoid_mode = ESP_LV_ADAPTER_TEAR_AVOID_MODE_DOUBLE_DIRECT;
  displayConfig.te_sync.gpio_num = -1;
  auto* display = esp_lv_adapter_register_display(&displayConfig);
  if (!display) return ESP_FAIL;
  esp_lv_adapter_touch_config_t touchConfig{};
  touchConfig.disp = display;
  touchConfig.handle = touch->touch_handle;
  touchConfig.scale = {1.0f, 1.0f};
  touchConfig.multi_touch = {ESP_LV_ADAPTER_TOUCH_MODE_SINGLE, 1};
  if (!esp_lv_adapter_register_touch(&touchConfig)) return ESP_FAIL;
  if (const auto code = esp_lv_adapter_start(); code != ESP_OK) return code;
  if (const auto code = esp_lv_adapter_lock(-1); code != ESP_OK) return code;
  createUi();
  esp_lv_adapter_unlock();
  return ESP_OK;
}

void show(const View& view) {
  if (!heading || esp_lv_adapter_lock(-1) != ESP_OK) return;

  // A release from an earlier view must never activate a different item or
  // confirm an approval that appeared while the screen was being held.
  generation.fetch_add(1);
  screen = view.screen;
  talkAvailable = view.talkAvailable;
  controlsAvailable = view.controlsAvailable;
  navigationAvailable = view.navigationAvailable;
  hasPrevious = view.hasPrevious;
  hasNext = view.hasNext;
  phoneAvailable = view.phoneAvailable;
  immediateTalk = view.page == Page::Today;
  egg = view.egg;
  const bool listening = screen == Screen::Listening;
  const bool speaking = screen == Screen::Speaking;
  const bool companion = screen == Screen::Companion;
  const bool fullContent = companion || screen == Screen::Answer;
  const bool hasQr = view.qrUrl && view.qrUrl[0];
  bool showQr = hasQr;
  if (hasQr && qrValue != view.qrUrl) {
    showQr = lv_qrcode_update(qr, view.qrUrl, strlen(view.qrUrl)) == LV_RESULT_OK;
    qrValue = showQr ? view.qrUrl : "";
  }
  if (!interactive(Action::TalkStart) && !listening) held.store(0);

  lv_obj_set_x(content, fullContent ? 20 : 286);
  lv_obj_set_width(content, fullContent ? 760 : 494);
  if (screen == Screen::Answer || screen == Screen::Speaking) lv_obj_add_flag(content, LV_OBJ_FLAG_SCROLLABLE);
  else lv_obj_clear_flag(content, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_scroll_to_y(content, 0, LV_ANIM_OFF);
  lv_obj_set_width(message, fullContent ? 716 : 450);
  lv_label_set_text(heading, view.title ? view.title : "Moonpet");
  lv_label_set_text(message, view.message ? view.message : "");
  visible(message, !companion || view.itemCount == 0);
  lv_label_set_text(notice, view.message ? view.message : "");
  visible(notice, companion && view.itemCount > 0 && view.message && view.message[0]);

  visible(petPanel, !fullContent);
  visible(face, !fullContent && !showQr);
  visible(hint, !fullContent && !showQr);
  visible(qr, showQr);
  lv_obj_set_style_bg_color(face, lv_color_hex(listening ? coralColor : speaking ? limeColor : cyanColor), 0);
  lv_obj_set_size(face, egg ? 113 : 156, egg ? 157 : 137);
  lv_obj_set_x(face, egg ? 89 : 67);
  lv_obj_set_style_radius(face, egg ? 56 : 36, 0);
  visible(crack, egg);
  visible(leftEye, !egg);
  visible(rightEye, !egg);
  visible(mouth, !egg);
  lv_label_set_text(hint, listening ? "Listening" : speaking ? "Speaking" :
                          screen == Screen::Thinking ? "Checking your request" :
                          screen == Screen::Pairing ? "Pair your Moonpet" : "Your Moonpet");

  constexpr std::array<Page, 5> pages{Page::Today, Page::Moonpet, Page::Games, Page::Wiki, Page::World};
  for (size_t index = 0; index < tabs.size(); ++index) {
    auto& tab = tabs[index];
    const bool selected = view.page == pages[index];
    visible(tab.button, navigationAvailable);
    lv_obj_set_style_bg_color(tab.button, lv_color_hex(selected ? cyanColor : panelColor), 0);
    lv_obj_set_style_text_color(tab.label, lv_color_hex(selected ? backdropColor : textColor), 0);
  }
  for (size_t index = 0; index < rows.size(); ++index) {
    const bool present = companion && view.items && index < view.itemCount;
    auto& row = rows[index];
    itemLinks[index] = present && view.items[index].link;
    visible(row.button, present);
    if (present) {
      lv_label_set_text(row.label, view.items[index].title);
      lv_label_set_text(details[index], view.items[index].detail);
      const auto color = view.items[index].selected ? limeColor : itemLinks[index] ? cyanColor : textColor;
      lv_obj_set_style_text_color(row.label, lv_color_hex(color), 0);
    }
  }

  const bool petTalk = view.page == Page::Moonpet;
  lv_obj_set_width(talk.button, petTalk ? 400 : 159);
  lv_obj_set_x(talk.button, petTalk ? 200 : 263);
  lv_label_set_text(talk.label, listening ? "Release to send" : view.page == Page::Today ? "Read Today" : "Hold to talk");
  lv_obj_set_x(sync.button, petTalk ? 657 : 449);
  const bool petHome = petTalk && screen == Screen::Status;
  lv_obj_set_x(phone.button, petHome ? 20 : 585);
  lv_obj_set_width(phone.button, petHome ? 165 : 195);
  lv_label_set_text(approve.label, screen == Screen::Unlink ? "Confirm unlink" : "Confirm care");
  visible(talk.button, interactive(Action::TalkStart) || listening);
  visible(approve.button, interactive(Action::Confirm));
  visible(cancel.button, interactive(Action::Cancel));
  visible(wifi.button, interactive(Action::WiFi));
  visible(unlink.button, interactive(Action::Unlink));
  visible(sync.button, interactive(Action::Sync));
  visible(phone.button, interactive(Action::Phone));
  visible(previous.button, interactive(Action::Previous));
  visible(next.button, interactive(Action::Next));
  visible(back.button, interactive(Action::Back));
  lv_obj_set_x(cancel.button, screen == Screen::Setup ? 265 : 418);
  esp_lv_adapter_unlock();
}

bool readAction(Action& action) {
  if (!actions) return false;
  QueuedAction pending{};
  while (xQueueReceive(actions, &pending, 0) == pdPASS) {
    if (pending.generation != generation.load()) continue;
    action = pending.action;
    return true;
  }
  return false;
}

bool talkHeld() { return held.load() != 0; }

bool beginMic() {
  if (!microphone.open()) return false;
  if (!configureMicClock(microphone.handles) ||
      esp_codec_dev_set_in_gain(microphone.handles->codec_dev, 30.0f) != ESP_CODEC_DEV_OK) {
    microphone.close();
    return false;
  }
  micHistory.fill(0);
  micCursor = 0;
  return true;
}

bool readMic(int16_t* mono, size_t samples) {
  if (!microphone.opened || !mono || !samples || samples > moonpet::frameSamples) return false;
  const size_t stereoFrames = samples * rateRatio;
  if (esp_codec_dev_read(microphone.handles->codec_dev, microphone.buffer,
                        stereoFrames * nativeChannels * sizeof(int16_t)) != ESP_CODEC_DEV_OK) return false;
  for (size_t frame = 0; frame < stereoFrames; ++frame) {
    const auto left = static_cast<int32_t>(microphone.buffer[frame * 2]);
    const auto right = static_cast<int32_t>(microphone.buffer[frame * 2 + 1]);
    micHistory[micCursor] = (left + right) / 2;
    micCursor = (micCursor + 1) % micHistory.size();
    if (frame % rateRatio != rateRatio - 1) continue;
    int32_t sample = 0;
    for (size_t k = 0; k < micTaps.size(); ++k) sample += micTaps[k] * micHistory[(micCursor + k) % micHistory.size()];
    mono[frame / rateRatio] = static_cast<int16_t>(std::clamp<int32_t>(sample / 32768, INT16_MIN, INT16_MAX));
  }
  return true;
}

void endMic() { microphone.close(); }

bool play(const int16_t* mono, size_t samples) {
  if (!mono || !samples || microphone.opened) return false;
  AudioDevice speaker{"audio_dac"};
  if (!speaker.open()) return false;
  bool ok = esp_codec_dev_set_out_vol(speaker.handles->codec_dev, 45) == ESP_CODEC_DEV_OK;
  for (size_t offset = 0; offset < samples && ok; offset += moonpet::frameSamples) {
    const size_t frames = std::min<size_t>(moonpet::frameSamples, samples - offset);
    for (size_t i = 0; i < frames; ++i) {
      const int32_t current = mono[offset + i];
      const int32_t next = offset + i + 1 < samples ? mono[offset + i + 1] : 0;
      for (size_t phase = 0; phase < rateRatio; ++phase) {
        const auto value = static_cast<int16_t>(current + (next - current) * static_cast<int32_t>(phase) / 3);
        const auto index = (i * rateRatio + phase) * nativeChannels;
        speaker.buffer[index] = speaker.buffer[index + 1] = value;
      }
    }
    ok = esp_codec_dev_write(speaker.handles->codec_dev, speaker.buffer,
                             frames * rateRatio * nativeChannels * sizeof(int16_t)) == ESP_CODEC_DEV_OK;
  }
  if (ok) {
    // Keep the amplifier running while the final DMA buffers drain.
    std::memset(speaker.buffer, 0, nativeFrameBytes);
    for (unsigned frame = 0; frame < 6 && ok; ++frame) {
      ok = esp_codec_dev_write(speaker.handles->codec_dev, speaker.buffer, nativeFrameBytes) == ESP_CODEC_DEV_OK;
    }
  }
  speaker.close();
  return ok;
}

}  // namespace moonpet::s31::hardware
