#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include <utility>

namespace moonpet {
namespace companion {

enum class Screen { Today, Moonpet, Games, Wiki, World };
constexpr unsigned screenCount = 5;
constexpr unsigned maxItems = 3;
constexpr uint16_t background = 0x08A4;
constexpr uint16_t panel = 0x120A;
constexpr uint16_t ink = 0xEFFF;
constexpr uint16_t dim = 0xAD94;
constexpr uint16_t accent = 0x669F;
constexpr uint16_t select = 0xAF64;

inline const char* label(Screen screen) {
  static const char* const labels[] = {"Today", "Moonpet", "Games", "Wiki", "My World"};
  return labels[static_cast<unsigned>(screen)];
}

inline const char* route(Screen screen) {
  static const char* const routes[] = {"today", "", "games", "wiki", "world"};
  return routes[static_cast<unsigned>(screen)];
}

inline String safeUrl(JsonVariantConst field) {
  const String url = field | "";
  if (url.length() > 160 || url.indexOf(' ') >= 0 || url.indexOf('\r') >= 0 || url.indexOf('\n') >= 0) return "";
  if (url.startsWith("https://cryptomoonboys.com/") || url.startsWith("https://www.cryptomoonboys.com/") ||
      url.startsWith("https://github.com/Crypto-Moonboys/") || url.startsWith("https://waxpblockchain.com/")) return url;
  return "";
}

inline String bounded(JsonVariantConst field, size_t length) {
  String text = field | "";
  text.replace("’", "'");
  text.replace("—", "-");
  text.replace("…", "...");
  return text.substring(0, length);
}

struct Item {
  String title;
  String detail;
  String url;
  String world;
};

struct Data {
  Item items[maxItems];
  unsigned count = 0;
  bool more = false;
  String notice;

  void read(JsonObjectConst result) {
    *this = {};
    notice = bounded(result["notice"], 160);
    more = result["more"] | false;
    for (JsonObjectConst row : result["items"].as<JsonArrayConst>()) {
      if (count == maxItems) break;
      Item item{bounded(row["title"], 100), bounded(row["detail"], 180), safeUrl(row["url"]), bounded(row["world"], 80)};
      if (item.title.length()) items[count++] = std::move(item);
    }
  }
};

inline int header(int height) { return height < 160 ? 18 : 25; }
inline int tabs(int height) { return height < 160 ? 18 : 26; }
inline int footer(int height) { return height < 160 ? 23 : height >= 300 ? 44 : 30; }
inline int rowBase(int height) { return header(height) + tabs(height) + 2; }
inline int rowHeight(int height) { return (height - footer(height) - rowBase(height)) / maxItems; }

inline String fit(const String& text, unsigned columns) {
  if (text.length() <= columns) return text;
  return text.substring(0, columns > 3 ? columns - 3 : 0) + "...";
}

template <typename Display>
void drawParagraph(Display& lcd, String text, int x, int y, unsigned columns, unsigned lines, int lineHeight) {
  while (text.length() && lines) {
    const unsigned end = text.length() <= columns ? text.length() : columns;
    unsigned split = end;
    const int space = text.lastIndexOf(' ', end);
    if (text.length() > columns && space > 0) split = space;
    lcd.setCursor(x, y);
    lcd.print(lines == 1 ? fit(text, columns) : text.substring(0, split));
    text.remove(0, split);
    text.trim();
    y += lineHeight;
    --lines;
  }
}

template <typename Display>
void drawTabs(Display& lcd, Screen active) {
  const int top = header(lcd.height());
  const int height = tabs(lcd.height());
  const int width = lcd.width();
  lcd.setTextSize(width >= 400 ? 2 : 1);
  for (unsigned i = 0; i < screenCount; ++i) {
    const Screen screen = static_cast<Screen>(i);
    const int x = width * i / screenCount;
    const int w = width * (i + 1) / screenCount - x;
    lcd.fillRect(x, top, w, height - 1, screen == active ? accent : panel);
    lcd.setTextColor(screen == active ? background : ink);
    lcd.drawCenterString(label(screen), x + w / 2, top + (width >= 400 ? 5 : 4));
  }
}

template <typename Display>
void drawRows(Display& lcd, const Data& data, unsigned selected, const String& overlay) {
  const int width = lcd.width();
  const int height = lcd.height();
  if (overlay.length() || !data.count) {
    const int font = width >= 400 ? 2 : 1;
    const int y = rowBase(height) + 8;
    lcd.setTextSize(font);
    lcd.setTextColor(ink);
    drawParagraph(lcd, overlay.length() ? overlay : data.notice.length() ? data.notice : "Nothing to show here yet.",
        8, y, (width - 16) / (6 * font), (height - footer(height) - y) / (10 * font), 10 * font);
    return;
  }
  const int row = rowHeight(height);
  const bool large = width >= 400;
  for (unsigned i = 0; i < data.count; ++i) {
    const int y = rowBase(height) + i * row;
    lcd.fillRoundRect(4, y + 1, width - 8, row - 2, 4, panel);
    if (i == selected) lcd.fillRect(4, y + 4, 2, row - 8, select);
    lcd.setTextSize(large ? 2 : 1);
    lcd.setTextColor(ink);
    lcd.setCursor(10, y + (height < 160 ? 3 : 6));
    lcd.print(fit(data.items[i].title, (width - 20) / (large ? 12 : 6)));
    lcd.setTextSize(height >= 300 ? 2 : 1);
    lcd.setTextColor(dim);
    lcd.setCursor(10, y + (height < 160 ? 12 : large ? 28 : 20));
    lcd.print(fit(data.items[i].detail, (width - 20) / (height >= 300 ? 12 : 6)));
  }
}

template <typename Display>
void drawHandoff(Display& lcd, const Item& item) {
  const int width = lcd.width();
  const int height = lcd.height();
  const int top = header(height) + (height < 160 ? 1 : 5);
  const int size = height < 160 ? 92 : height < 300 ? 132 : 164;
  const int textX = item.url.length() ? 12 + size : 8;
  if (item.url.length()) {
    lcd.setTextColor(TFT_BLACK, TFT_WHITE);
    lcd.qrcode(item.url.c_str(), 5, top, size, 1, true);
  }
  lcd.setTextColor(ink);
  lcd.setTextSize(width >= 400 ? 2 : 1);
  lcd.setCursor(textX, top + 4);
  lcd.setTextWrap(false);
  lcd.print(fit(item.title, (width - textX - 6) / (width >= 400 ? 12 : 6)));
  lcd.setTextWrap(true);
  lcd.setTextSize(1);
  lcd.setCursor(textX, top + (width >= 400 ? 25 : 17));
  if (item.url.length()) {
    lcd.print("Scan with your phone");
    lcd.setTextColor(accent);
    lcd.setCursor(textX, top + (width >= 400 ? 43 : 29));
    const int end = item.url.indexOf('/', 8);
    lcd.print(item.url.substring(8, end));
    lcd.setTextColor(ink);
  }
  if (item.detail.length()) {
    const int detailsY = top + (item.url.length() ? (width >= 400 ? 62 : 45) : 20);
    drawParagraph(lcd, item.detail, textX, detailsY, (width - textX - 7) / 6,
        (height - footer(height) - detailsY) / 10, 10);
  }
}

}  // namespace companion
}  // namespace moonpet
