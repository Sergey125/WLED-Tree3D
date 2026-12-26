#!/usr/bin/env bash
set -euo pipefail
project=$(cd "$(dirname "$0")" && pwd)
root=$(dirname "$project")
sdk=${ANDROID_SDK_ROOT:-${ANDROID_HOME:-"$HOME/Library/Android/sdk"}}
platform=${ELKA_ANDROID_PLATFORM:-android-35}
tools="$sdk/build-tools/${ELKA_ANDROID_BUILD_TOOLS:-35.0.0}"
jdk=${JAVA_HOME:-"/Applications/Android Studio.app/Contents/jbr/Contents/Home"}
jar="$sdk/platforms/$platform/android.jar"
out="$project/build"
src="$project/app/src/main"
mkdir -p "$out"
work=$(mktemp -d "$out/work.XXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/classes" "$work/generated" "$work/dex" "$work/assets/scan" "$out/deps"
opencv="$out/deps/opencv-4.12.0.aar"
opencv_sha=f71846a313388d9da667a59be1e921669fcf792d1ba264b3898253ca789bc3f0
if [[ ! -f "$opencv" ]]; then
  curl -fsSL --retry 2 -o "$work/opencv.aar" 'https://repo.maven.apache.org/maven2/org/opencv/opencv/4.12.0/opencv-4.12.0.aar'
  printf '%s  %s\n' "$opencv_sha" "$work/opencv.aar" | shasum -a 256 -c
  mv "$work/opencv.aar" "$opencv"
fi
printf '%s  %s\n' "$opencv_sha" "$opencv" | shasum -a 256 -c
unzip -p "$opencv" classes.jar > "$work/opencv.jar"
unzip -q "$opencv" 'jni/*/*.so' -d "$work"
mv "$work/jni" "$work/lib"
cp "$root/map.json" "$root/web/viewer.html" "$project/OpenCV-LICENSE.txt" "$work/assets/"
cp "$root/web/index.html" "$root/web/camera.js" "$root/web/decode.js" "$work/assets/scan/"
"$tools/aapt2" compile --dir "$src/res" -o "$work/res.zip"
"$tools/aapt2" link -I "$jar" --manifest "$src/AndroidManifest.xml" --java "$work/generated" \
  -A "$work/assets" -o "$work/app-unsigned.apk" "$work/res.zip"
find "$src/java" "$work/generated" -name '*.java' -print0 | \
  xargs -0 "$jdk/bin/javac" --release 11 -classpath "$jar:$work/opencv.jar" -d "$work/classes"
"$jdk/bin/jar" cf "$work/classes.jar" -C "$work/classes" .
JAVA_HOME="$jdk" "$tools/d8" --lib "$jar" --min-api 29 --output "$work/dex" "$work/classes.jar" "$work/opencv.jar"
(cd "$work/dex" && zip -q "$work/app-unsigned.apk" classes*.dex)
(cd "$work" && zip -q -0 -r "$work/app-unsigned.apk" lib)
"$tools/zipalign" -P 16 -f 4 "$work/app-unsigned.apk" "$work/app-aligned.apk"
key=${ELKA_ANDROID_KEYSTORE:-"$out/debug.keystore"}
if [[ ! -f "$key" ]]; then
  "$jdk/bin/keytool" -genkeypair -keystore "$key" -storepass android -keypass android \
    -alias androiddebugkey -dname 'CN=Android Debug,O=Elka,C=US' -keyalg RSA -keysize 2048 -validity 3650
fi
JAVA_HOME="$jdk" "$tools/apksigner" sign --ks "$key" --ks-key-alias androiddebugkey \
  --ks-pass pass:android --key-pass pass:android --out "$out/elka-debug.apk" "$work/app-aligned.apk"
JAVA_HOME="$jdk" "$tools/apksigner" verify "$out/elka-debug.apk"
printf '%s\n' "$out/elka-debug.apk"
