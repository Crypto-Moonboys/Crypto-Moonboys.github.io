#pragma once

#include <M5GFX.h>
#include <lgfx/v1/panel/Panel_ST7789.hpp>

namespace moonpet {
namespace diymore_display {

// External 240x320 ST7789 SPI panel. The application sets rotation 1 for 320x240.
class Display final : public lgfx::LGFX_Device {
 public:
  Display() {
    auto spi = bus_.config();
    spi.spi_host = SPI2_HOST;
    spi.spi_mode = 0;
    spi.pin_sclk = 12;
    spi.pin_mosi = 11;
    spi.pin_miso = -1;
    spi.pin_dc = 9;
    spi.spi_3wire = false;
    bus_.config(spi);

    auto panel = panel_.config();
    panel.pin_cs = 10;
    panel.pin_rst = 14;
    panel.memory_width = panel.panel_width = 240;
    panel.memory_height = panel.panel_height = 320;
    panel.readable = false;
    panel.invert = true;
    panel.bus_shared = false;
    panel_.config(panel);
    panel_.setBus(&bus_);
    setPanel(&panel_);
  }

 private:
  lgfx::Bus_SPI bus_;
  lgfx::Panel_ST7789 panel_;
};

// The reference module's backlight is wired to 3.3 V.
static Display display;

}  // namespace diymore_display
}  // namespace moonpet
