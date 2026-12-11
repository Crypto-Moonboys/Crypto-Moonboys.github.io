# Moonpet Pocket for Android

Moonpet Pocket opens [Moonpet OS in Pocket Mode](https://cryptomoonboys.com/moonpet-game.html?mode=pocket) in an Android Custom Tab. Sign in through the website with the Telegram account that owns the pet. The browser manages the session and the game reads the live save. Browsers without Custom Tabs open the same page as a regular browser tab.

## Install the signed preview

The signed preview is in `artifacts/moonpet-pocket-preview.apk`. Install on Android 7.0 or newer. To install with USB debugging enabled, run:

```sh
adb install android/moonpet-pocket/artifacts/moonpet-pocket-preview.apk
```

The preview opens the live website, so the Pocket Mode page needs to be published for the new layout and sync controls to appear. The preview package is `com.cryptomoonboys.moonpet.preview`. Each preview build uses a disposable signing key. Uninstall a preview signed by a different key before installing the replacement. Your pet save stays with your Telegram account.

## Build from source

Install JDK 17 and the Android command-line SDK on Linux or macOS. Set `ANDROID_HOME`, then run:

```sh
sdkmanager 'platforms;android-36' 'build-tools;35.0.0'
bash android/moonpet-pocket/build-apk.sh preview
```

The build compiles the launcher with warnings treated as errors, signs the APK, verifies its signature and alignment, and prints package metadata. The manual **Moonpet Pocket APK** workflow produces the preview as an Actions artifact.

For a release, store the Android release keystore outside the checkout. Set `MOONPET_ANDROID_KEYSTORE` to the keystore path, `MOONPET_ANDROID_KEY_ALIAS` to the alias, and export `MOONPET_ANDROID_STORE_PASSWORD` and `MOONPET_ANDROID_KEY_PASSWORD` from your secret store. Run `bash android/moonpet-pocket/build-apk.sh release` to build and verify `android/moonpet-pocket/build/release/moonpet-pocket.apk` for package `com.cryptomoonboys.moonpet`. Keep the same release key for subsequent updates.

## Talk to your pet on Android or Raspberry Pi

Open Pocket Mode and sign in with the Telegram account that owns your pet. On Android, grant microphone access to the browser when prompted. Tap **Talk to pet**, speak, then tap **Finish talking**. Recording stops after 12 seconds. The text field also works with the microphone off.

Ask **“How are you?”** for a status reply. **“What's left today?”** reads unfinished daily care and reports any cooldowns without changing the save. Say **“Do my recommended daily care”** to preview eligible Feed, Play, Clean and Daily Cache tasks. Tap **Confirm care** or record **“Confirm care”** once the plan appears. Each action uses the same live save and existing game rules. The result lists what saved or was skipped. Use **Sync Now** to refresh on either device.

Pocket sends each finished recording to the Moonboys API for transcription. The browser speaks the reply when it has an English voice. Otherwise, Pocket requests audio from the Moonboys API. Text replies remain available if voice is unavailable.

## Pi Desk Mode

On a Pi 4 with Raspberry Pi OS, connect a display, mic and speaker. Open [Pocket Mode](https://cryptomoonboys.com/moonpet-game.html?mode=pocket) in Chromium and sign in once. Select **Pi Desk Mode** for the full-screen pet display. Use **Talk** to record and **Finish talking** to send the clip. Your pet reacts as it listens and speaks. **Mute voice** turns off spoken replies for this browser, and written replies stay visible. **Exit Desk Mode** returns to Pocket.

For a dedicated desk display, launch the same Chromium profile in kiosk mode with the Desk Mode URL.

```sh
chromium --kiosk 'https://cryptomoonboys.com/moonpet-game.html?mode=pocket&desk=1'
```

For boot-to-Pocket, follow the [Raspberry Pi kiosk setup](https://www.raspberrypi.com/tutorials/how-to-use-a-raspberry-pi-in-kiosk-mode/) with that URL. Keep a keyboard or touchscreen available for the first Telegram sign-in and microphone permission prompt.
