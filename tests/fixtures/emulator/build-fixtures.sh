#!/usr/bin/env bash
set -euo pipefail
sdk="${ANDROID_HOME:?Android SDK is required}"
tools="$sdk/build-tools/35.0.0"
jar="$sdk/platforms/android-35/android.jar"
if [[ ! -f "$jar" || ! -x "$tools/d8" ]]; then
  sdkmanager "platforms;android-35" "build-tools;35.0.0"
fi
out="${RUNNER_TEMP:?Use a disposable runner}/android-agent-fixture"
fixture="tests/fixtures/emulator"
mkdir -p "$out"
keytool -genkeypair -keystore "$out/fixture.p12" -storetype PKCS12 -storepass android -keypass android -alias fixture -keyalg RSA -keysize 2048 -validity 2 -dname 'CN=Ephemeral CI fixture'
build_fixture() {
  local name="$1" increment="$2" build="$out/$1"
  mkdir -p "$build/classes" "$build/dex"
  printf 'package me.efcode.mcpfixture; final class FixtureVariant { static final int INCREMENT = %d; }\n' \
    "$increment" > "$build/FixtureVariant.java"
  javac --release 8 -classpath "$jar" -d "$build/classes" "$fixture/MainActivity.java" "$build/FixtureVariant.java"
  "$tools/d8" --lib "$jar" --min-api 26 --output "$build/dex" "$build/classes"/me/efcode/mcpfixture/*.class
  "$tools/aapt2" link -I "$jar" --manifest "$fixture/AndroidManifest.xml" -o "$build/unsigned.apk"
  zip -q -j "$build/unsigned.apk" "$build/dex/classes.dex"
  "$tools/zipalign" -f 4 "$build/unsigned.apk" "$build/aligned.apk"
  "$tools/apksigner" sign --ks "$out/fixture.p12" --ks-pass pass:android --out "$out/$name.apk" "$build/aligned.apk"
  "$tools/apksigner" verify "$out/$name.apk"
}
build_fixture baseline 1
build_fixture seeded 2
