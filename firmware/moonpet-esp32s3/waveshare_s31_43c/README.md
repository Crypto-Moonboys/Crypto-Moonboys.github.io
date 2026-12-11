# Desk Moonpet on the Waveshare ESP32-S31-Touch-LCD-4.3C

Use the Waveshare ESP32-S31-Touch-LCD-4.3C with its USB-C UART connector. This project targets the ESP32-S31 board definition with an 800 × 480 touchscreen, GT911 touch controller and ES8389 codec. Connect the matching speaker to the board's speaker header for spoken replies. Check the Waveshare wiring guide for the connector location and speaker rating.

## Build and flash

Install ESP-IDF **v6.1**. The SDK uses its preview target flag for ESP32-S31. From this directory in an activated ESP-IDF shell run:

```sh
python -m pip install esp-bmgr-assist
export IDF_TARGET=esp32s31
idf.py --preview bmgr -b esp32_s31_touch_lcd_4_3c
idf.py --preview build
idf.py --preview -p /dev/ttyUSB0 flash monitor
```

Use the serial port assigned to the board. The first build downloads the board description and managed components. Leave the generated board component and ESP-IDF build outputs out of source control.

Flashing, touch, audio and phone setup require a physical board.

## Connect and pair

1. Connect your phone to the temporary **Moonpet** hotspot using the password on the screen. If your phone warns that the hotspot has no internet, stay connected.
2. Open the local address shown on the display. Enter a 2.4 GHz Wi‑Fi network name and password. The device saves a new network after it receives an IP address and then closes the setup hotspot.
3. Put your phone back on its normal network. Scan the on-screen QR code or open [Pair Moonpet Device](https://cryptomoonboys.com/moonpet-device.html), sign in with Telegram, and enter the eight-character device code.
4. To see Today and My World or use Wiki voice, enable account access for this device on your phone. You can change that setting on the pairing page anytime.

Use **Wi-Fi** on the screen to reconnect the board to another network. This preserves pairing. Use **Unlink** to revoke the device; you can also remove it from the pairing page. Setting up the device and voice both require the Moonpet API to be reachable over Wi‑Fi.

## Use your companion

| Screen | What you can do |
| --- | --- |
| Today | Read recommendations or tap **Read Today** to hear the titles on the current page. |
| Moonpet | See the same pet you use in Telegram. Hold **Talk** for up to eight seconds, ask how your pet is, what is left today, or for recommended daily care, and release. Review the care plan and tap **Confirm care** once to approve it. |
| Games | Browse game recommendations and scan an item's QR code to continue on your phone. |
| Wiki | Browse published pages and ask a question with **Talk**. To ask about one community world, tap its row and return to the list before asking. If an answer has a source, open its QR code to read it on your phone. |
| My World | See your account's Wiki activity and continue setup or editing on your phone. |

Moonpet refreshes every 30 seconds. Other screens refresh every five minutes and check device access every 30 seconds. Tap **Sync now** to fetch the current screen immediately. **Open on phone** shows a QR code for that screen or a verified Wiki source. Tap **Back** to return.

[Waveshare board and wiring](https://docs.waveshare.com/ESP32-S31-Touch-LCD-4.3C) · [Waveshare ESP-IDF examples and build guide](https://docs.waveshare.com/ESP32-S31-Touch-LCD-4.3C/ESP-IDF)
