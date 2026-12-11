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

The ESP-IDF build and image generation have been verified. Flashing, touch, audio and phone setup still need a test on the physical board.

## Connect and pair

1. Connect your phone to the temporary **Moonpet** hotspot using the password on the screen. If your phone warns that the hotspot has no internet, stay connected.
2. Open the local address shown on the display. Enter a 2.4 GHz Wi‑Fi network name and password. The device saves a new network after it receives an IP address and then closes the setup hotspot.
3. Put your phone back on its normal network. Open [Pair Moonpet Device](https://cryptomoonboys.com/moonpet-device.html), sign in with the Telegram account that owns your pet, and enter the eight-character device code.
4. Hold **Talk**, say your request and release. The device records at most eight seconds. Ask how your pet is, what is left today, or for recommended daily care. Review the action list and tap **Confirm care** once to approve it.

Use **Wi-Fi** on the screen to reconnect the board to another network. This preserves pairing. Use **Unlink** to revoke the device; you can also remove it from the pairing page. Setting up the device and voice both require the Moonpet API to be reachable over Wi‑Fi.

[Waveshare board and wiring](https://docs.waveshare.com/ESP32-S31-Touch-LCD-4.3C) · [Waveshare ESP-IDF examples and build guide](https://docs.waveshare.com/ESP32-S31-Touch-LCD-4.3C/ESP-IDF)
