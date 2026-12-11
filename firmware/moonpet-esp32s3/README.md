# Moonpet on ESP32-S3

Moonpet uses your existing Telegram-linked pet, refreshes the selected pet every 30 seconds, and shows a compact animated face and the pet’s live name, level and care status. Voice uses the Moonpet service over Wi-Fi.

| Board | PlatformIO target | Controls |
| --- | --- | --- |
| M5Stack CoreS3 (K128) | `cores3` | External Talk button and the built-in touchscreen |
| Diymore ESP32-S3 DevKitC-1 with an `ESP32-S3-WROOM-1-N16R8` module | `diymore_n16r8` | External screen, microphone, speaker, Talk and Confirm buttons |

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

Install [PlatformIO Core](https://docs.platformio.org/en/latest/core/installation/index.html). From the repository root, run:

```sh
cd firmware/moonpet-esp32s3
cp include/moonpet_wifi.example.h include/moonpet_wifi.h
```

Set your Wi-Fi name and password in `include/moonpet_wifi.h`. Git ignores this file. Keep both the file and your configured firmware binary private because the binary contains your Wi-Fi settings.

```sh
pio run -e cores3
pio run -e cores3 --target upload
```

If the CoreS3 does not enter download mode, press and hold its reset button until the green LED lights, then release it and retry upload. [CoreS3 Arduino setup](https://docs.m5stack.com/en/arduino/m5cores3/program)

For Diymore, connect the USB-to-UART port with a data cable and select its target.

```sh
pio run -e diymore_n16r8
pio run -e diymore_n16r8 --target upload
```

If upload stalls at **Connecting**, hold **BOOT**, press and release **RST**, then release **BOOT** and retry. [DevKitC-1 download mode](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html)

## Pair and talk

1. Power on the board. It shows an eight-character pairing code after connecting to the network.
2. Open the pairing page on your phone and sign in with the Telegram account that owns your pet. Enter the code on the screen. [Pair Moonpet Device](https://cryptomoonboys.com/moonpet-device.html)
3. Wait for the pet to appear. The board stores its device token locally and retrieves the same live pet when it boots again.
4. Hold **Talk** for up to eight seconds and release to send the recording. Try **“How are you?”**, **“What’s left today?”**, or **“Do my recommended daily care.”**
5. A care request previews the eligible Feed, Play, Clean and Daily Cache actions. After the reply finishes, tap **Confirm care** on the CoreS3 screen or press the physical **Confirm** button on Diymore once to approve the shown plan. To dismiss it, tap **Cancel** on CoreS3. On Diymore, hold **Talk** to ask something else or wait for the plan to expire. Asking what is left today only reads the save.

To revoke either board, remove the device on the pairing page. The CoreS3 also has an **Unlink** button on its screen. The device returns to pairing after it next detects revocation. Use the pairing page to revoke server access for an offline or lost board.

## Local release and verification

Before connecting a board to production, review migration **144** under the existing D1 migration runbook. Verify the pending migration list, apply the reviewed migration from your local deployment machine, and deploy the updated `moonboys-api` Worker from the same revision. Publish the website containing the pairing page. [D1 migration runbook](../../docs/D1_MIGRATION_RUNBOOK.md) · [Worker deployment](../../docs/worker-deployment-provenance.md)

For the first hardware check, pair a board with your own test account, power it off and on, and check that it reopens the selected pet. Ask what is left today to exercise the mic and speaker. Preview a care plan and confirm it once, then check the same care in Telegram. Switch pets in Telegram and wait for the board’s next refresh. Verify that the board refuses an old care plan after a switch and shows a fresh pairing code after revocation.

Run the host-side protocol tests from the repository root:

```sh
g++ -std=c++11 -Wall -Wextra -Werror -I firmware/moonpet-esp32s3/include \
  firmware/moonpet-esp32s3/test/protocol.cpp -o /tmp/moonpet-esp32s3-protocol
/tmp/moonpet-esp32s3-protocol
```
