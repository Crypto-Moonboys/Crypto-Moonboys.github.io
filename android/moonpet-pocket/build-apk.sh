#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 1 || ( "$1" != preview && "$1" != release ) ]]; then
  printf 'Usage: %s preview|release\n' "$0" >&2
  exit 2
fi

project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
sdk_dir="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
: "${sdk_dir:?Set ANDROID_HOME to the Android SDK}"
sdk_platform="$sdk_dir/platforms/android-36/android.jar"
build_tools="$sdk_dir/build-tools/35.0.0"
app_source="$project_dir/app/src/main"
profile="$1"
package_id=com.cryptomoonboys.moonpet
app_label="Moonpet Pocket"
version=1.0.0

temp_dir="$(mktemp -d)"
trap 'rm -rf -- "$temp_dir"' EXIT
mkdir -p "$temp_dir/classes" "$temp_dir/dex" "$temp_dir/res/values" "$temp_dir/res/drawable"
cp "$app_source/res/drawable/moonpet_icon.xml" "$temp_dir/res/drawable/"
output_dir="$project_dir/build/$profile"
mkdir -p "$output_dir"

if [[ "$profile" == preview ]]; then
  package_id+=.preview
  app_label+=" Preview"
  version+=-preview
  output_name=moonpet-pocket-preview.apk
  keystore="$temp_dir/preview.p12"
  alias=moonpet-preview
  export MOONPET_ANDROID_STORE_PASSWORD
  MOONPET_ANDROID_STORE_PASSWORD="$(openssl rand -hex 24)"
  export MOONPET_ANDROID_KEY_PASSWORD="$MOONPET_ANDROID_STORE_PASSWORD"
  keytool -genkeypair -keystore "$keystore" -storetype PKCS12 -alias "$alias" \
    -keyalg RSA -keysize 2048 -validity 3650 -dname 'CN=Moonpet Pocket Preview' \
    -storepass:env MOONPET_ANDROID_STORE_PASSWORD -keypass:env MOONPET_ANDROID_KEY_PASSWORD
else
  : "${MOONPET_ANDROID_KEYSTORE:?Set MOONPET_ANDROID_KEYSTORE to your release keystore path}"
  : "${MOONPET_ANDROID_KEY_ALIAS:?Set MOONPET_ANDROID_KEY_ALIAS to the release key alias}"
  : "${MOONPET_ANDROID_STORE_PASSWORD:?Export the release keystore password}"
  : "${MOONPET_ANDROID_KEY_PASSWORD:?Export the release key password}"
  keystore="$MOONPET_ANDROID_KEYSTORE"
  alias="$MOONPET_ANDROID_KEY_ALIAS"
  output_name=moonpet-pocket.apk
fi

printf '<resources><string name="app_name">%s</string></resources>\n' "$app_label" \
  > "$temp_dir/res/values/strings.xml"
"$build_tools/aapt2" compile --dir "$temp_dir/res" -o "$temp_dir/resources.zip"
"$build_tools/aapt2" link --manifest "$app_source/AndroidManifest.xml" \
  --rename-manifest-package "$package_id" --min-sdk-version 24 --target-sdk-version 36 \
  --version-code 1 --version-name "$version" -I "$sdk_platform" \
  -o "$temp_dir/unsigned.apk" "$temp_dir/resources.zip"

javac --release 8 -encoding UTF-8 -Xlint:all -Werror -classpath "$sdk_platform" \
  -d "$temp_dir/classes" "$app_source/java/com/cryptomoonboys/moonpet/PocketLauncher.java"
jar cf "$temp_dir/classes.jar" -C "$temp_dir/classes" .
"$build_tools/d8" --release --min-api 24 --lib "$sdk_platform" --output "$temp_dir/dex" "$temp_dir/classes.jar"
jar uf "$temp_dir/unsigned.apk" -C "$temp_dir/dex" classes.dex
"$build_tools/zipalign" -f -P 16 4 "$temp_dir/unsigned.apk" "$temp_dir/aligned.apk"
"$build_tools/apksigner" sign --out "$temp_dir/signed.apk" \
  --ks "$keystore" --ks-key-alias "$alias" \
  --ks-pass env:MOONPET_ANDROID_STORE_PASSWORD --key-pass env:MOONPET_ANDROID_KEY_PASSWORD \
  "$temp_dir/aligned.apk"
"$build_tools/apksigner" verify --verbose --print-certs "$temp_dir/signed.apk"
"$build_tools/zipalign" -c -P 16 4 "$temp_dir/signed.apk"
"$build_tools/aapt2" dump badging "$temp_dir/signed.apk"

cp "$temp_dir/signed.apk" "$output_dir/$output_name"
printf 'Signed APK: %s\n' "$output_dir/$output_name"
