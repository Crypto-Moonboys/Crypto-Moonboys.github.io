#!/usr/bin/env bash
set -euo pipefail

apk="${1:-android/moonpet-pocket/artifacts/moonpet-pocket-preview.apk}"
sdk="${MOONPET_BUILD_SDK:-${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}}"
: "${sdk:?Set ANDROID_HOME to the Android SDK}"
tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-36/android.jar"
adb="${ADB:-adb}"
temp_dir="$(mktemp -d)"
trap 'rm -rf -- "$temp_dir"' EXIT

preview="com.cryptomoonboys.moonpet.preview"
receiver="com.cryptomoonboys.moonpetsmoke"
launcher="com.cryptomoonboys.moonpet.PocketLauncher"
target_url='https://cryptomoonboys.com/moonpet-game.html?mode=pocket'
tag="MoonpetSmokeHandler"

# Use an isolated emulator where this test can safely set the default browser.
serial="$("$adb" get-serialno)"
[[ "$serial" == emulator-* ]] || { echo 'A dedicated Android emulator is required.' >&2; exit 1; }
[[ "$("$adb" shell getprop sys.boot_completed | tr -d '\r')" == 1 ]] || { echo 'Android is still starting.' >&2; exit 1; }

mkdir -p "$temp_dir/classes" "$temp_dir/dex"
cat > "$temp_dir/AndroidManifest.xml" <<'MANIFEST'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.cryptomoonboys.moonpetsmoke">
  <application android:label="Moonpet Smoke Handler">
    <activity android:name=".Capture" android:exported="true">
      <intent-filter>
        <action android:name="android.intent.action.VIEW"/>
        <category android:name="android.intent.category.DEFAULT"/>
        <category android:name="android.intent.category.BROWSABLE"/>
        <data android:scheme="http"/>
        <data android:scheme="https"/>
      </intent-filter>
    </activity>
  </application>
</manifest>
MANIFEST
cat > "$temp_dir/Capture.java" <<'JAVA'
package com.cryptomoonboys.moonpetsmoke;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;

public final class Capture extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Intent intent = getIntent();
        Log.i("MoonpetSmokeHandler",
                intent.getAction() + " " + intent.getDataString()
                + " browsable=" + intent.hasCategory(Intent.CATEGORY_BROWSABLE)
                + " customtabs=" + intent.hasExtra("android.support.customtabs.extra.SESSION"));
        finish();
    }
}
JAVA

"$tools/aapt2" link --manifest "$temp_dir/AndroidManifest.xml" --min-sdk-version 29 --target-sdk-version 30 \
  -I "$platform" -o "$temp_dir/receiver.apk"
javac --release 8 -encoding UTF-8 -Xlint:all -Werror -classpath "$platform" \
  -d "$temp_dir/classes" "$temp_dir/Capture.java"
jar cf "$temp_dir/classes.jar" -C "$temp_dir/classes" .
"$tools/d8" --release --min-api 29 --lib "$platform" --output "$temp_dir/dex" "$temp_dir/classes.jar"
jar uf "$temp_dir/receiver.apk" -C "$temp_dir/dex" classes.dex
"$tools/zipalign" -f 4 "$temp_dir/receiver.apk" "$temp_dir/aligned.apk"
export MOONPET_SMOKE_KEY_PASS
MOONPET_SMOKE_KEY_PASS="$(openssl rand -hex 24)"
keytool -genkeypair -keystore "$temp_dir/test.p12" -storetype PKCS12 -alias smoke -keyalg RSA -keysize 2048 \
  -validity 1 -dname 'CN=Moonpet Smoke Handler' -storepass:env MOONPET_SMOKE_KEY_PASS -keypass:env MOONPET_SMOKE_KEY_PASS
"$tools/apksigner" sign --out "$temp_dir/test.apk" --ks "$temp_dir/test.p12" --ks-key-alias smoke \
  --ks-pass env:MOONPET_SMOKE_KEY_PASS --key-pass env:MOONPET_SMOKE_KEY_PASS "$temp_dir/aligned.apk"

"$tools/apksigner" verify "$apk"
"$adb" install "$temp_dir/test.apk"
"$adb" shell cmd role add-role-holder android.app.role.BROWSER "$receiver"
"$adb" shell cmd package resolve-activity --brief -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "$target_url" \
  | grep -F "$receiver/"
"$adb" install "$apk"
"$adb" shell cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER "$preview" \
  | grep -F "$preview/$launcher"
"$adb" logcat -c
timeout 20s "$adb" shell am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n "$preview/$launcher"
for attempt in {1..30}; do
  if "$adb" logcat -d -s "$tag:I" | grep -F "android.intent.action.VIEW $target_url browsable=true customtabs=true"; then
    echo 'Installed the signed preview and confirmed its native launch intent.'
    exit 0
  fi
  sleep 1
done
"$adb" logcat -d -s "$tag:I" 'AndroidRuntime:E'
echo 'The launch intent was not received.' >&2
exit 1
