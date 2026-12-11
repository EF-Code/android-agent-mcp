#!/usr/bin/env bash
set -euo pipefail
sdk="${ANDROID_HOME:?Android SDK is required}"
tools="$sdk/build-tools/35.0.0"
jar="$sdk/platforms/android-35/android.jar"
if [[ ! -f "$jar" || ! -x "$tools/d8" ]]; then
  sdkmanager "platforms;android-35" "build-tools;35.0.0"
fi
out="${RUNNER_TEMP:?Use a disposable runner}/chess-bench"
fixture="tests/fixtures/chess"
mkdir -p "$out/classes" "$out/dex"
{
  echo 'package me.efcode.chessbench; final class GameLine { static final String[] MOVES = {'
  for move in $(cat "$fixture/immortal.uci"); do
    [[ "$move" =~ ^[a-h][1-8][a-h][1-8]$ ]]
    printf '"%s",\n' "$move"
  done
  echo '}; }'
} > "$out/GameLine.java"
javac --release 8 -classpath "$jar" -d "$out/classes" "$fixture/MainActivity.java" "$out/GameLine.java"
"$tools/d8" --lib "$jar" --min-api 26 --output "$out/dex" "$out/classes"/me/efcode/chessbench/*.class
"$tools/aapt2" link -I "$jar" --manifest "$fixture/AndroidManifest.xml" -o "$out/unsigned.apk"
zip -q -j "$out/unsigned.apk" "$out/dex/classes.dex"
"$tools/zipalign" -f 4 "$out/unsigned.apk" "$out/aligned.apk"
keytool -genkeypair -keystore "$out/fixture.p12" -storetype PKCS12 -storepass android -keypass android -alias fixture -keyalg RSA -keysize 2048 -validity 2 -dname 'CN=Ephemeral CI chess fixture'
"$tools/apksigner" sign --ks "$out/fixture.p12" --ks-pass pass:android --out "$out/fixture.apk" "$out/aligned.apk"
"$tools/apksigner" verify "$out/fixture.apk"
