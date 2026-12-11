# Moonpet on ESP32-S3

This firmware targets the **M5Stack CoreS3 (K128)** with its built-in screen, microphone and speaker. It uses your existing Telegram-linked pet, refreshes the selected pet every 30 seconds, and shows a compact animated face and the pet’s live name, level and care status. Voice uses the Moonpet service over Wi-Fi.

## Hardware

- M5Stack CoreS3 (K128), USB-C data cable, and 2.4 GHz Wi-Fi.
- A normally open, momentary **Talk** switch. Connect it between **Port B GPIO8 (white)** and **GND (black)**. Leave the red 5 V and yellow GPIO9 leads disconnected. The firmware uses an internal pull-up. [CoreS3 pin map](https://docs.m5stack.com/en/core/CoreS3)
- The CoreS3 has a 320×240 touchscreen and supports half-duplex audio. This firmware stops its microphone before playing replies. [CoreS3 audio example](https://docs.m5stack.com/en/arduino/m5cores3/mic)

## Build and flash

Install [PlatformIO Core](https://docs.platformio.org/en/latest/core/installation/index.html). From the repository root, run:

```sh
cd firmware/moonpet-esp32s3
cp include/moonpet_wifi.example.h include/moonpet_wifi.h
```

Set your Wi-Fi name and password in `include/moonpet_wifi.h`. Git ignores this file. Keep both the file and your configured firmware binary private because the binary contains your Wi-Fi settings.

```sh
pio run
pio run --target upload
```

If the CoreS3 does not enter download mode, press and hold its reset button until the green LED lights, then release it and retry upload. [CoreS3 Arduino setup](https://docs.m5stack.com/en/arduino/m5cores3/program)

## Pair and talk

1. Power on the CoreS3. It shows an eight-character pairing code after connecting to the network.
2. Open the pairing page on your phone and sign in with the Telegram account that owns your pet. Enter the code on the screen. [Pair Moonpet Device](https://cryptomoonboys.com/moonpet-device.html)
3. Wait for the pet to appear. The board stores its device token locally and retrieves the same live pet when it boots again.
4. Hold **Talk** for up to eight seconds and release to send the recording. Try **“How are you?”**, **“What’s left today?”**, or **“Do my recommended daily care.”**
5. A care request previews the eligible Feed, Play, Clean and Daily Cache actions. After the reply finishes, tap **Confirm care** once to approve the shown plan, or tap **Cancel**. Asking what is left today only reads the save.

To revoke a device, choose **Unlink** on its screen and confirm, or remove the device on the pairing page. Erasing local flash alone only removes the device token from that board. Use the pairing page to revoke server access for an offline or lost board.

## Local release and verification

Before connecting a board to production, review migration **144** under the existing D1 migration runbook. Verify the pending migration list, apply the reviewed migration from your local deployment machine, and deploy the updated `moonboys-api` Worker from the same revision. Publish the website containing the pairing page. [D1 migration runbook](../../docs/D1_MIGRATION_RUNBOOK.md) · [Worker deployment](../../docs/worker-deployment-provenance.md)

For the first hardware check, pair a board with your own test account, power it off and on, and check that it reopens the selected pet. Ask what is left today to exercise the mic and speaker. Preview a care plan and confirm it once, then check the same care in Telegram. Switch pets in Telegram and wait for the board’s next refresh. Verify that the board refuses an old care plan after a switch and shows a fresh pairing code after revocation.

Run the host-side protocol tests from the repository root:

```sh
g++ -std=c++11 -Wall -Wextra -Werror -I firmware/moonpet-esp32s3/include \
  firmware/moonpet-esp32s3/test/protocol.cpp -o /tmp/moonpet-esp32s3-protocol
/tmp/moonpet-esp32s3-protocol
```
