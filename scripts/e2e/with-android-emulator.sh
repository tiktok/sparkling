#!/usr/bin/env bash
# Copyright (c) 2026 TikTok Pte. Ltd.
# Licensed under the Apache License Version 2.0 that can be found in the
# LICENSE file in the root directory of this source tree.

# Boots a headless Android emulator using the preinstalled Android SDK and runs
# the given command against it. Avoids third-party GitHub Actions that are not
# on the tiktok org's allowed-actions list.

set -euo pipefail

if [[ $# -eq 0 ]]; then
  echo "Usage: $0 <command> [args...]" >&2
  exit 2
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ARTIFACTS_DIR="${E2E_ARTIFACTS_DIR:-$ROOT_DIR/.e2e-artifacts/playground-android}"
API_LEVEL="${ANDROID_API_LEVEL:-34}"
TARGET="${ANDROID_EMU_TARGET:-default}"
ARCH="${ANDROID_EMU_ARCH:-x86_64}"
DEVICE_PROFILE="${ANDROID_EMU_PROFILE:-pixel_6}"
AVD_NAME="${ANDROID_AVD_NAME:-e2e_pixel_6}"
BOOT_TIMEOUT="${ANDROID_EMU_BOOT_TIMEOUT:-300}"
SYS_IMAGE="system-images;android-${API_LEVEL};${TARGET};${ARCH}"

mkdir -p "$ARTIFACTS_DIR"

if [[ -z "${ANDROID_HOME:-}" || ! -d "$ANDROID_HOME" ]]; then
  echo "::error::ANDROID_HOME is not set or does not exist"
  exit 1
fi
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export ANDROID_USER_HOME="${ANDROID_USER_HOME:-$HOME/.android}"
export ANDROID_AVD_HOME="${ANDROID_AVD_HOME:-$ANDROID_USER_HOME/avd}"
mkdir -p "$ANDROID_AVD_HOME"

resolve_sdk_tool() {
  local tool="$1"
  if [[ -x "$ANDROID_HOME/cmdline-tools/latest/bin/$tool" ]]; then
    echo "$ANDROID_HOME/cmdline-tools/latest/bin/$tool"
    return 0
  fi
  local found
  found="$(find "$ANDROID_HOME/cmdline-tools" -maxdepth 3 -type f -name "$tool" 2>/dev/null | head -n 1 || true)"
  if [[ -n "$found" && -x "$found" ]]; then
    echo "$found"
    return 0
  fi
  echo "::error::Android SDK tool '$tool' not found under $ANDROID_HOME/cmdline-tools" >&2
  return 1
}

SDKMANAGER="$(resolve_sdk_tool sdkmanager)"
AVDMANAGER="$(resolve_sdk_tool avdmanager)"
EMULATOR_BIN="$ANDROID_HOME/emulator/emulator"
ADB_BIN="$ANDROID_HOME/platform-tools/adb"

export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"

echo "==> [e2e:emulator] Installing Android SDK packages ($SYS_IMAGE)"
(yes || true) | "$SDKMANAGER" --licenses >/dev/null 2>&1 || true
install_pkgs=("$SYS_IMAGE")
[[ ! -x "$EMULATOR_BIN" ]] && install_pkgs+=("emulator")
[[ ! -x "$ADB_BIN" ]] && install_pkgs+=("platform-tools")
"$SDKMANAGER" --install "${install_pkgs[@]}"

device_args=()
if "$AVDMANAGER" list device -c 2>/dev/null | grep -qx "$DEVICE_PROFILE"; then
  device_args=(--device "$DEVICE_PROFILE")
else
  echo "==> [e2e:emulator] Device profile '$DEVICE_PROFILE' not found; using default AVD hardware profile"
fi

echo "==> [e2e:emulator] Creating AVD '$AVD_NAME' ($SYS_IMAGE) in $ANDROID_AVD_HOME"
"$AVDMANAGER" create avd --force \
  -n "$AVD_NAME" \
  -p "$ANDROID_AVD_HOME/${AVD_NAME}.avd" \
  --package "$SYS_IMAGE" \
  "${device_args[@]}" \
  --abi "$ARCH" <<< "no"

if [[ ! -f "$ANDROID_AVD_HOME/${AVD_NAME}.ini" ]]; then
  echo "::error::[e2e:emulator] AVD ini not found at $ANDROID_AVD_HOME/${AVD_NAME}.ini (available: $("$EMULATOR_BIN" -list-avds 2>/dev/null | tr '\n' ' '))"
  exit 1
fi

AVD_CONFIG="$ANDROID_AVD_HOME/${AVD_NAME}.avd/config.ini"
if [[ -f "$AVD_CONFIG" ]]; then
  python3 - "$AVD_CONFIG" <<'PY'
import sys

cfg_path = sys.argv[1]
overrides = {
    "hw.ramSize": "4096",
    "vm.heapSize": "512",
    "disk.dataPartition.size": "4096M",
    "hw.keyboard": "yes",
    "hw.gpu.enabled": "yes",
    "hw.gpu.mode": "swiftshader_indirect",
}

lines = open(cfg_path, "r", encoding="utf-8").read().splitlines()
seen = set()
out = []
for line in lines:
    if "=" in line:
        k = line.split("=", 1)[0].strip()
        if k in overrides:
            out.append(f"{k}={overrides[k]}")
            seen.add(k)
            continue
    out.append(line)

for k, v in overrides.items():
    if k not in seen:
        out.append(f"{k}={v}")

with open(cfg_path, "w", encoding="utf-8") as f:
    f.write("\n".join(out) + "\n")
PY
fi

ls -la /dev/kvm 2>&1 || true
"$ADB_BIN" start-server

EMU_LOG="$ARTIFACTS_DIR/emulator.log"
EMU_PID=""
cleanup() {
  local rc=$?
  set +e
  if [[ -n "${ANDROID_SERIAL:-}" ]]; then
    "$ADB_BIN" -s "$ANDROID_SERIAL" emu kill >/dev/null 2>&1 || true
  else
    "$ADB_BIN" emu kill >/dev/null 2>&1 || true
  fi
  if [[ -n "$EMU_PID" ]]; then
    kill "$EMU_PID" >/dev/null 2>&1 || true
    wait "$EMU_PID" >/dev/null 2>&1 || true
  fi
  exit "$rc"
}
trap cleanup EXIT

echo "==> [e2e:emulator] Starting emulator '$AVD_NAME'"
"$EMULATOR_BIN" \
  -avd "$AVD_NAME" \
  -no-window \
  -gpu swiftshader_indirect \
  -noaudio \
  -no-boot-anim \
  -camera-back none \
  -no-snapshot-save \
  -memory 4096 \
  >"$EMU_LOG" 2>&1 &
EMU_PID=$!

echo "==> [e2e:emulator] Waiting for emulator boot (timeout=${BOOT_TIMEOUT}s, PID=$EMU_PID)"
deadline=$((SECONDS + BOOT_TIMEOUT))
serial=""
while (( SECONDS < deadline )); do
  if ! kill -0 "$EMU_PID" 2>/dev/null; then
    tail_msg="$(tail -n 30 "$EMU_LOG" 2>/dev/null | tr -s '[:space:]' ' ' | cut -c1-900 || true)"
    echo "::error::[e2e:emulator] Emulator process exited early: $tail_msg"
    exit 1
  fi
  if [[ -z "$serial" ]]; then
    serial="$("$ADB_BIN" devices | awk 'NR>1 && $2=="device" {print $1; exit}' || true)"
  fi
  if [[ -n "$serial" ]]; then
    boot_completed="$("$ADB_BIN" -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)"
    if [[ "$boot_completed" == "1" ]] && "$ADB_BIN" -s "$serial" shell pm path android >/dev/null 2>&1; then
      echo "==> [e2e:emulator] Emulator $serial booted cleanly"
      break
    fi
  fi
  sleep 2
done

if [[ -z "$serial" ]] || [[ "$("$ADB_BIN" -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" != "1" ]]; then
  tail_msg="$(tail -n 30 "$EMU_LOG" 2>/dev/null | tr -s '[:space:]' ' ' | cut -c1-900 || true)"
  echo "::error::[e2e:emulator] Timed out waiting for emulator boot after ${BOOT_TIMEOUT}s: $tail_msg"
  exit 1
fi

export ANDROID_SERIAL="$serial"
sleep 3
"$ADB_BIN" -s "$ANDROID_SERIAL" shell settings put global window_animation_scale 0 >/dev/null 2>&1 || true
"$ADB_BIN" -s "$ANDROID_SERIAL" shell settings put global transition_animation_scale 0 >/dev/null 2>&1 || true
"$ADB_BIN" -s "$ANDROID_SERIAL" shell settings put global animator_duration_scale 0 >/dev/null 2>&1 || true
"$ADB_BIN" -s "$ANDROID_SERIAL" shell input keyevent 82 >/dev/null 2>&1 || true

echo "==> [e2e:emulator] Running command: $*"
"$@"
