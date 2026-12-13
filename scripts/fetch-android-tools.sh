#!/bin/sh
set -eu
ROOT="${1:-/tmp/branches-android}"
mkdir -p "$ROOT"
cd "$ROOT"
if [ ! -x "$ROOT/android-14/aapt2" ]; then
  curl -fsSL -o build-tools.zip https://dl.google.com/android/repository/build-tools_r34-linux.zip
  unzip -q -o build-tools.zip
  rm build-tools.zip
fi
if [ ! -f "$ROOT/android-34/android.jar" ]; then
  curl -fsSL -o platform.zip https://dl.google.com/android/repository/platform-34-ext7_r03.zip
  unzip -q -o platform.zip
  rm platform.zip
fi
echo "Android tools ready in $ROOT"
