# Moonboys companion on ESP32

Pair a Telegram account to open Today, Moonpet, Games, Wiki and My World. A pet is optional. If you have one, the Moonpet screen refreshes the selected pet every 30 seconds and shows its animated face, level and care status. Voice uses the Moonboys service over Wi-Fi.

| Board | PlatformIO target | Controls |
| --- | --- | --- |
| M5Stack CoreS3 (K128) | `cores3` | External Talk button and the built-in touchscreen |
| Diymore ESP32-S3 DevKitC-1 with an `ESP32-S3-WROOM-1-N16R8` module | `diymore_n16r8` | External screen, microphone, speaker, Talk and Confirm buttons |
| Waveshare ESP32-S3-Touch-LCD-3.5 (SKU 30733) | `waveshare_s3_35` | Hold the touchscreen Talk button. Tap Confirm care or Cancel |
| M5Stack Cardputer-Adv (K132-Adv) | `cardputer_adv` | Hold Space to talk, Enter to confirm, Backspace to cancel |
| Waveshare ESP32-S31-Touch-LCD-4.3C | [Separate ESP-IDF project](waveshare_s31_43c/) | Touchscreen Talk, Confirm care and Cancel |

## Waveshare 3.5 and Cardputer-Adv hardware

- **Waveshare ESP32-S3-Touch-LCD-3.5:** use SKU 30733 and fit the speaker to the speaker connector if it came loose in the kit. Power the board through USB-C. [Board layout and download mode](https://docs.waveshare.com/ESP32-S3-Touch-LCD-3.5)
- **Cardputer-Adv:** use the K132-Adv version. The keyboard, mic, speaker and battery are built in. Moonpet fits the 240×135 screen and records up to three seconds per Talk press. [Cardputer-Adv hardware and flashing](https://docs.m5stack.com/en/core/Cardputer-Adv)
- **Waveshare ESP32-S31-Touch-LCD-4.3C:** follow its board-specific [ESP-IDF build and flashing instructions](waveshare_s31_43c/).

## CoreS3 hardware

- M5Stack CoreS3 (K128), USB-C data cable, and 2.4 GHz Wi-Fi.
- A normally open, momentary **Talk** switch. Connect it between **Port B GPIO8 (white)** and **GND (black)**. Leave the red 5 V and yellow GPIO9 leads disconnected. The firmware uses an internal pull-up. [CoreS3 pin map](https://docs.m5stack.com/en/core/CoreS3)
- The CoreS3 has a 320×240 touchscreen and supports half-duplex audio. This firmware stops its microphone before playing replies. [CoreS3 audio example](https://docs.m5stack.com/en/arduino/m5cores3/mic)

## Diymore N16R8 hardware

Check the module marking for **N16R8** (16 MB flash and 8 MB PSRAM). Use the GPIO labels printed on the development board. Use a 2-inch 240×320 SPI ST7789 breakout with a 3.3 V-compatible backlight circuit, an INMP441 microphone breakout, a MAX98357A I²S amplifier breakout, an 8 Ω speaker rated for at least 2 W, and two normally open, momentary buttons. [DevKitC-1 pinout](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html) · [WROOM-1 data sheet](https://www.espressif.com/sites/default/files/documentation/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf)

| Part | Part pin | Connection |
| --- | --- | --- |
| ST7789 screen | CLK / SCK | GPIO12 |
| ST7789 screen | DIN / MOSI | GPIO11 |
| ST7789 screen | CS | GPIO10 |
| ST7789 screen | DC | GPIO9 |
| ST7789 screen | RST / RES | GPIO14 |
| ST7789 screen | VCC, GND | 3V3, GND |
| ST7789 screen | BL / BLK | 3V3 on a breakout with a 3.3 V backlight input |
| INMP441 microphone | SCK / BCLK, WS / LRCLK | GPIO4, GPIO5 |
| INMP441 microphone | SD / DOUT | GPIO6 |
| INMP441 microphone | L/R, VDD, GND | GND to select the left channel, 3V3, GND |
| MAX98357A amplifier | BCLK, LRC / LRCLK | GPIO4, GPIO5 |
| MAX98357A amplifier | DIN | GPIO7 |
| MAX98357A amplifier | VIN, GND | Regulated 5 V supply, common GND |
| MAX98357A amplifier | SPK+, SPK− | One lead of the speaker to each output |
| Talk button | Switch terminals | GPIO8 and GND |
| Confirm button | Switch terminals | GPIO13 and GND |

The screen uses the full 240×320 panel in landscape. Wire only the SPI display pins. Leave any touch or SD card pins disconnected. Add a 100 kΩ resistor from microphone SD to GND if the breakout does not already include it. Leave the amplifier’s shutdown and gain pins at their breakout defaults. Power the Diymore board over USB and connect the separate amplifier supply’s ground to board GND. Keep the amplifier’s 5 V line separate from the board’s USB power. Connect the speaker only across SPK+ and SPK−. [ST7789 breakout](https://www.waveshare.com/2inch-LCD-Module.htm) · [INMP441 data sheet](https://invensense.tdk.com/wp-content/uploads/2015/02/INMP441.pdf) · [MAX98357A wiring](https://learn.adafruit.com/adafruit-max98357-i2s-class-d-mono-amp/pinouts)

## Build and flash

Install [PlatformIO Core](https://docs.platformio.org/en/latest/core/installation/index.html) for the four ESP32-S3 targets. From the repository root, run:

```sh
cd firmware/moonpet-esp32s3
pio run -e waveshare_s3_35 --target upload
```

Replace `waveshare_s3_35` with the target for your board. Omit `--target upload` to compile without a connected board. On Diymore, connect to USB-to-UART. If upload stalls, hold BOOT, press and release RST, then release BOOT and retry. Use each board’s hardware guide for its download mode.

The optional `include/moonpet_wifi.h` still supports builds with preconfigured Wi-Fi. The phone setup flow works with a plain build. Keep preconfigured binaries private because they contain the network password.

## Set up Wi-Fi and pair

1. Flash and power on your board. When **Wi-Fi setup** appears, join the network shown on the pet screen from your phone. Use the password on that same screen.
2. With your phone still on the board’s Wi-Fi, open **http://192.168.4.1** and enter your 2.4 GHz network details. Stay connected to the setup network if your phone says it has no internet.
3. The board tests the Wi-Fi settings before saving them. After it connects, open the pairing page and sign in with your Telegram account. Enter the eight-character code from the board. Select **Allow My Moonboy on this device** for Today, saved Arcade scores and My World. You can change this for an existing board under Paired devices. [Pair Moonpet Device](https://cryptomoonboys.com/moonpet-device.html)
4. The board stores its pairing token locally and reconnects to the same account at boot.

To change Wi-Fi on the ESP32-S3 targets, tap **Wi-Fi**, then **Set up Wi-Fi** on a touchscreen board. You can also hold the physical **Talk** button on CoreS3 or Diymore, or **Space** on Cardputer-Adv, while powering on. Wi-Fi setup keeps the board paired to the same account. Restart if the setup window expires and you still need to connect.

## Open the five screens

- **Today** shows up to three recommended actions from the same account sources as My Moonboy. Use **Sync Now** for a fresh read.
- **Moonpet** shows the selected Telegram pet and its care controls.
- **Games** lists browser and Telegram games. Open a card’s phone link to play. Signed Arcade results appear when they have synced and account access is enabled.
- **Wiki** lists published worlds. Ask about published pages with Talk and follow a source on your phone.
- **My World** shows the five pages linked through your verified GitHub account and whether they have published. In [Desk Mode](https://cryptomoonboys.com/moonpet-game.html?mode=pocket&desk=1), use My World to dictate a draft, then review it in the existing GitHub edit flow.

## Talk and approve care

Hold the board’s Talk control and release it to send. Try **“How are you?”**, **“What’s left today?”** or **“Do my daily care.”** The ESP32-S3 targets with PSRAM record for up to eight seconds. Cardputer-Adv records for up to three seconds.

A care request previews the eligible Feed, Play, Clean and Daily Cache actions. Read them, then confirm once using the control in the table. The board reports which actions saved or were skipped. Asking what is left today reads the save.

To revoke a board, remove the device on the pairing page. Touchscreen ESP32-S3 targets also offer **Unlink** on the pet screen. A device that detects revocation returns to pairing.

## Local release and verification

For an existing production install, apply D1 migration **148** before deploying the new **moonboys-api** Worker. The Wiki screens and assistant use the index generated by the Pages release. Flash the updated firmware after the API is available. New installations also need the original device tables from migration **144** and the Community Wiki tables from **147**. [D1 migration runbook](../../docs/D1_MIGRATION_RUNBOOK.md) · [Worker deployment](../../docs/worker-deployment-provenance.md)

For the first hardware check, pair a board with your own test account, power it off and on, and check that it reopens the selected pet. Ask what is left today to exercise the mic and speaker. Preview a care plan and confirm it once, then check the same care in Telegram. Switch pets in Telegram and wait for the board’s next refresh. Verify that the board refuses an old care plan after a switch and shows a fresh pairing code after revocation.

Run the host-side protocol tests from the repository root:

```sh
g++ -std=c++11 -Wall -Wextra -Werror -I firmware/moonpet-esp32s3/include \
  firmware/moonpet-esp32s3/test/protocol.cpp -o /tmp/moonpet-esp32s3-protocol
/tmp/moonpet-esp32s3-protocol
```
