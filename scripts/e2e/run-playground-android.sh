#!/usr/bin/env bash
# Copyright (c) 2026 TikTok Pte. Ltd.
# Licensed under the Apache License Version 2.0 that can be found in the
# LICENSE file in the root directory of this source tree.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PLAYGROUND_DIR="$ROOT_DIR/packages/playground"
ANDROID_DIR="$PLAYGROUND_DIR/android"
APK_PATH="$ANDROID_DIR/app/build/outputs/apk/debug/app-debug.apk"
APP_ID="com.tiktok.sparkling.playground"
LAUNCH_ACTIVITY="com.tiktok.sparkling.playground.SplashActivity"
FLOW_DIR="${E2E_FLOW_DIR:-$ROOT_DIR/e2e/flows/playground}"
ARTIFACTS_DIR="${E2E_ARTIFACTS_DIR:-$ROOT_DIR/.e2e-artifacts/playground-android}"
ABI_FILTERS="${SPARKLING_ABI_FILTERS:-x86_64}"
MAESTRO_BIN="${MAESTRO_BIN:-${HOME}/.maestro/bin/maestro}"

MODE="all"
for arg in "$@"; do
  case "$arg" in
    --build-only) MODE="build" ;;
    --test-only) MODE="test" ;;
    -h|--help)
      echo "Usage: $0 [--build-only | --test-only]"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 2
      ;;
  esac
done

export MAESTRO_CLI_NO_ANALYTICS=1
export MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true

mkdir -p "$ARTIFACTS_DIR"

CLEANUP_FIXTURE_PID=""
CLEANUP_REC_STOP_FLAG=""
CLEANUP_REC_PID=""
CLEANUP_DEVICE_SERIAL=""

cleanup_android_test() {
  if [[ -n "${CLEANUP_FIXTURE_PID:-}" ]]; then
    kill "$CLEANUP_FIXTURE_PID" 2>/dev/null || true
    CLEANUP_FIXTURE_PID=""
  fi
  if [[ -n "${CLEANUP_REC_STOP_FLAG:-}" ]]; then
    rm -f "$CLEANUP_REC_STOP_FLAG" 2>/dev/null || true
    CLEANUP_REC_STOP_FLAG=""
  fi
  if [[ -n "${CLEANUP_REC_PID:-}" ]]; then
    if [[ -n "${CLEANUP_DEVICE_SERIAL:-}" ]]; then
      adb -s "$CLEANUP_DEVICE_SERIAL" shell 'pkill -2 screenrecord' >/dev/null 2>&1 || true
    fi
    kill "$CLEANUP_REC_PID" 2>/dev/null || true
    CLEANUP_REC_PID=""
  fi
}

trap cleanup_android_test EXIT

run_step() {
  local label="$1"
  shift
  local log_file="$ARTIFACTS_DIR/${label}.log"
  echo "==> [e2e:android] Step: $label"
  local status=0
  "$@" 2>&1 | tee "$log_file" || status=${PIPESTATUS[0]}
  if [[ "$status" -ne 0 ]]; then
    local tail_msg
    tail_msg="$(tail -n 20 "$log_file" | tr -s '[:space:]' ' ' | cut -c1-900)"
    echo "::error::[e2e:android] Step '$label' failed (exit $status): $tail_msg"
    exit "$status"
  fi
}

build_android() {
  cd "$ROOT_DIR"
  run_step "build-cli" pnpm --filter sparkling-app-cli build
  run_step "build-playground" pnpm --filter sparkling-playground build

  cd "$PLAYGROUND_DIR"
  run_step "autolink-android" pnpm exec sparkling-app-cli autolink --platform android
  run_step "bundle-copy-android" pnpm exec sparkling-app-cli build --copy

  if [[ ! -f "$ANDROID_DIR/app/src/main/assets/main.lynx.bundle" ]]; then
    echo "::error::Missing bundled Lynx asset at $ANDROID_DIR/app/src/main/assets/main.lynx.bundle"
    exit 1
  fi

  cd "$ANDROID_DIR"
  run_step "gradle-assemble-debug" env SPARKLING_USE_NATIVE_ASSETS=true ./gradlew assembleDebug \
    "-PsparklingAbiFilters=$ABI_FILTERS" \
    --no-daemon

  if [[ ! -f "$APK_PATH" ]]; then
    echo "::error::Built APK not found at $APK_PATH"
    exit 1
  fi
  echo "==> [e2e:android] Built APK: $APK_PATH"
}

resolve_maestro() {
  if [[ -x "$MAESTRO_BIN" ]]; then
    echo "$MAESTRO_BIN"
    return 0
  fi
  if command -v maestro >/dev/null 2>&1; then
    command -v maestro
    return 0
  fi
  echo "::error::Maestro CLI not found (checked $MAESTRO_BIN and PATH)" >&2
  return 1
}

resolve_android_device() {
  if [[ -n "${ANDROID_SERIAL:-}" ]]; then
    echo "$ANDROID_SERIAL"
    return 0
  fi
  local serial
  serial="$(adb devices | awk 'NR>1 && $2=="device" {print $1; exit}')"
  if [[ -z "$serial" ]]; then
    echo "::error::No connected Android device or emulator found" >&2
    adb devices >&2 || true
    return 1
  fi
  echo "$serial"
}

test_android() {
  mkdir -p "$ARTIFACTS_DIR"
  local maestro_cmd
  maestro_cmd="$(resolve_maestro)"
  local device_serial
  device_serial="$(resolve_android_device)"

  echo "==> [e2e:android] Using device: $device_serial"
  echo "==> [e2e:android] Using Maestro: $("$maestro_cmd" --version 2>/dev/null || echo "$maestro_cmd")"

  if [[ ! -f "$APK_PATH" ]]; then
    echo "::error::APK not found at $APK_PATH. Run with --build-only first."
    exit 1
  fi

  adb -s "$device_serial" wait-for-device
  adb -s "$device_serial" shell settings put secure anr_show_background 0 >/dev/null 2>&1 || true
  adb -s "$device_serial" shell wm dismiss-keyguard >/dev/null 2>&1 || true
  adb -s "$device_serial" shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
  adb -s "$device_serial" logcat -c || true

  echo "==> [e2e:android] Installing $APK_PATH"
  adb -s "$device_serial" install -r -t -g "$APK_PATH"
  adb -s "$device_serial" shell pm grant "$APP_ID" android.permission.READ_MEDIA_IMAGES >/dev/null 2>&1 || true
  adb -s "$device_serial" shell run-as "$APP_ID" rm -rf cache/ >/dev/null 2>&1 || true
  adb -s "$device_serial" shell rm -rf "/sdcard/Android/data/${APP_ID}/cache" >/dev/null 2>&1 || true

  local fixture_port="${E2E_FIXTURE_PORT:-18923}"
  python3 -u "$ROOT_DIR/scripts/e2e/fixture-server.py" 0.0.0.0 "$fixture_port" \
    > "$ARTIFACTS_DIR/fixture-server.log" 2>&1 &
  CLEANUP_FIXTURE_PID=$!
  CLEANUP_DEVICE_SERIAL="$device_serial"
  sleep 1
  local download_test_url="${DOWNLOAD_TEST_URL:-http://10.0.2.2:${fixture_port}/sample.png}"
  echo "==> [e2e:android] Local fixture server running (PID=$CLEANUP_FIXTURE_PID, url=$download_test_url)"

  echo "==> [e2e:android] Smoke-launching $APP_ID/$LAUNCH_ACTIVITY"
  adb -s "$device_serial" shell am start -W -n "$APP_ID/$LAUNCH_ACTIVITY"
  sleep 5

  local pid
  pid="$(adb -s "$device_serial" shell pidof "$APP_ID" | tr -d '\r' || true)"
  if [[ -z "$pid" ]]; then
    echo "::error::App process $APP_ID is not running after launch"
    adb -s "$device_serial" exec-out screencap -p > "$ARTIFACTS_DIR/launch-failed.png" || true
    adb -s "$device_serial" logcat -d > "$ARTIFACTS_DIR/logcat.txt" || true
    exit 1
  fi
  echo "==> [e2e:android] App process running (PID=$pid)"

  adb -s "$device_serial" exec-out screencap -p > "$ARTIFACTS_DIR/initial-launch.png" || true
  adb -s "$device_serial" shell uiautomator dump /sdcard/window.xml >/dev/null 2>&1 || true
  adb -s "$device_serial" pull /sdcard/window.xml "$ARTIFACTS_DIR/initial-window.xml" >/dev/null 2>&1 || true
  "$maestro_cmd" --no-ansi --platform android --device "$device_serial" hierarchy \
    > "$ARTIFACTS_DIR/initial-maestro-hierarchy.json" 2>&1 || true

  if [[ "${E2E_RECORD_VIDEO:-1}" == "1" ]]; then
    adb -s "$device_serial" shell 'rm -f /sdcard/e2e-recording-*.mp4' >/dev/null 2>&1 || true
    CLEANUP_REC_STOP_FLAG="$(mktemp)"
    (
      seg=1
      while [[ -f "$CLEANUP_REC_STOP_FLAG" && "$seg" -le 10 ]]; do
        adb -s "$device_serial" shell screenrecord \
          --size 720x1600 \
          --bit-rate 1500000 \
          --time-limit 180 \
          "/sdcard/e2e-recording-$(printf '%02d' "$seg").mp4" \
          >"$ARTIFACTS_DIR/screenrecord-seg${seg}.log" 2>&1 || break
        seg=$((seg + 1))
      done
    ) &
    CLEANUP_REC_PID=$!
    echo "==> [e2e:android] Started emulator screen recording (PID=$CLEANUP_REC_PID)"
  fi

  echo "==> [e2e:android] Running Maestro flows from $FLOW_DIR"
  local test_status=0
  "$maestro_cmd" --no-ansi --platform android --device "$device_serial" test \
    -e "APP_ID=$APP_ID" \
    -e "DOWNLOAD_TEST_URL=$download_test_url" \
    --format junit \
    --output "$ARTIFACTS_DIR/report.xml" \
    --test-output-dir "$ARTIFACTS_DIR/maestro-output" \
    --debug-output "$ARTIFACTS_DIR/maestro-debug" \
    "$FLOW_DIR" 2>&1 | tee "$ARTIFACTS_DIR/maestro-stdout.txt" || test_status=${PIPESTATUS[0]}

  if [[ -n "$CLEANUP_REC_PID" ]]; then
    rm -f "$CLEANUP_REC_STOP_FLAG" 2>/dev/null || true
    CLEANUP_REC_STOP_FLAG=""
    adb -s "$device_serial" shell 'pkill -2 screenrecord' >/dev/null 2>&1 || true
    for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do
      kill -0 "$CLEANUP_REC_PID" 2>/dev/null || break
      sleep 0.5
    done
    kill "$CLEANUP_REC_PID" 2>/dev/null || true
    wait "$CLEANUP_REC_PID" 2>/dev/null || true
    CLEANUP_REC_PID=""
    sleep 1
    mkdir -p "$ARTIFACTS_DIR/recordings"
    while IFS= read -r remote_mp4; do
      [[ -n "$remote_mp4" ]] || continue
      adb -s "$device_serial" pull "$remote_mp4" "$ARTIFACTS_DIR/recordings/" >/dev/null 2>&1 || true
    done < <(adb -s "$device_serial" shell 'ls /sdcard/e2e-recording-*.mp4 2>/dev/null' | tr -d '\r' || true)
    adb -s "$device_serial" shell 'rm -f /sdcard/e2e-recording-*.mp4' >/dev/null 2>&1 || true
    find "$ARTIFACTS_DIR/recordings" -type f -name '*.mp4' -empty -delete 2>/dev/null || true
    echo "==> [e2e:android] Recordings captured: $(ls -lh "$ARTIFACTS_DIR/recordings" 2>/dev/null | tr '\n' '; ' || true)"
  fi

  echo "==> [e2e:android] Collecting post-test artifacts into $ARTIFACTS_DIR"
  adb -s "$device_serial" exec-out screencap -p > "$ARTIFACTS_DIR/final-screen.png" || true
  adb -s "$device_serial" shell uiautomator dump /sdcard/window-final.xml >/dev/null 2>&1 || true
  adb -s "$device_serial" pull /sdcard/window-final.xml "$ARTIFACTS_DIR/final-window.xml" >/dev/null 2>&1 || true
  adb -s "$device_serial" logcat -d > "$ARTIFACTS_DIR/logcat.txt" || true

  python3 - "$ARTIFACTS_DIR" <<'PY' || true
import os, shutil, sys
artifacts_dir = sys.argv[1]
maestro_out = os.path.join(artifacts_dir, "maestro-output")
shots_dir = os.path.join(artifacts_dir, "screenshots")
os.makedirs(shots_dir, exist_ok=True)
collected = []
if os.path.isdir(maestro_out):
    for root, _, files in os.walk(maestro_out):
        for fname in sorted(files):
            if not fname.endswith(".png"):
                continue
            src = os.path.join(root, fname)
            if os.path.basename(root) == "takeScreenshot" or os.path.abspath(root) == os.path.abspath(maestro_out):
                dst_name = fname
            else:
                flow = os.path.basename(os.path.dirname(root))
                dst_name = f"{flow}-{fname}" if flow else fname
            shutil.copy2(src, os.path.join(shots_dir, dst_name))
            collected.append(dst_name)
print(f"==> [e2e:android] Collected {len(collected)} Maestro screenshot(s) into {shots_dir}: {', '.join(sorted(collected))}")
PY

  if python3 - "$ARTIFACTS_DIR/logcat.txt" "$APP_ID" <<'PY'
import re
import sys

log_path, app_id = sys.argv[1], sys.argv[2]
with open(log_path, "r", encoding="utf-8", errors="replace") as f:
    lines = f.readlines()

hits = []
for idx, line in enumerate(lines):
    if re.search(r"FATAL EXCEPTION|Fatal signal|ANR in ", line):
        window = "".join(lines[max(0, idx - 2) : min(len(lines), idx + 12)])
        if app_id in window:
            hits.append((idx + 1, window))

if hits:
    print(f"::error::Detected {len(hits)} crash/ANR block(s) for {app_id} in logcat:")
    for line_no, block in hits[:5]:
        print(f"--- logcat line {line_no} ---")
        print(block.rstrip())
    sys.exit(1)
sys.exit(0)
PY
  then
    echo "==> [e2e:android] No crashes or ANRs detected for $APP_ID in logcat"
  else
    if [[ "$test_status" -eq 0 ]]; then
      test_status=1
    fi
  fi

  if [[ "$test_status" -ne 0 ]]; then
    local first_failed_flow=""
    first_failed_flow="$(python3 - "$ARTIFACTS_DIR/report.xml" "$FLOW_DIR" <<'PY' || true
import os, sys, xml.etree.ElementTree as ET
rpath, fdir = sys.argv[1], sys.argv[2]
if os.path.isfile(rpath):
    try:
        for tc in ET.parse(rpath).iter("testcase"):
            if tc.find("failure") is not None:
                name = tc.attrib.get("name", "")
                cand = os.path.join(fdir, f"{name}.yaml")
                if os.path.isfile(cand):
                    print(cand)
                    break
    except Exception:
        pass
PY
)"
    if [[ -n "$first_failed_flow" ]]; then
      echo "==> [e2e:android] Re-running first failed flow ($first_failed_flow) to capture exact failure screen state"
      "$maestro_cmd" --no-ansi --platform android --device "$device_serial" test \
        -e "APP_ID=$APP_ID" \
        -e "DOWNLOAD_TEST_URL=$download_test_url" \
        "$first_failed_flow" >/dev/null 2>&1 || true
      adb -s "$device_serial" exec-out screencap -p > "$ARTIFACTS_DIR/failed-flow-screen.png" || true
      adb -s "$device_serial" shell uiautomator dump /sdcard/window-failed.xml >/dev/null 2>&1 || true
      adb -s "$device_serial" pull /sdcard/window-failed.xml "$ARTIFACTS_DIR/failed-flow-window.xml" >/dev/null 2>&1 || true
      "$maestro_cmd" --no-ansi --platform android --device "$device_serial" hierarchy \
        > "$ARTIFACTS_DIR/failed-flow-maestro-hierarchy.json" 2>&1 || true
      adb -s "$device_serial" logcat -d > "$ARTIFACTS_DIR/logcat.txt" || true
    fi

    python3 - "$ARTIFACTS_DIR" "$device_serial" <<'PY' || true
import json
import os
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

artifacts_dir, serial = sys.argv[1], sys.argv[2]

fpath = os.path.join(artifacts_dir, "fixture-server.log")
if os.path.isfile(fpath):
    flog = re.sub(r"\s+", " ", open(fpath, "r", encoding="utf-8", errors="replace").read()).strip()
    if flog:
        print(f"::warning::Android fixture-server.log: {flog[:900]}")

rpath = os.path.join(artifacts_dir, "report.xml")
if os.path.isfile(rpath):
    try:
        fails = []
        for tc in ET.parse(rpath).iter("testcase"):
            for fl in tc.findall("failure"):
                fails.append(f"{tc.attrib.get('name')}: {(fl.text or fl.attrib.get('message') or '').strip()}")
        if fails:
            print("::warning::Android JUnit failures: " + " || ".join(fails)[:950])
    except Exception:
        pass

try:
    focus = subprocess.check_output(
        ["adb", "-s", serial, "shell", "dumpsys", "window", "displays"],
        text=True,
        stderr=subprocess.DEVNULL,
    )
    focus_lines = [l.strip() for l in focus.splitlines() if "mCurrentFocus" in l or "mFocusedApp" in l][:4]
    if focus_lines:
        print("::warning::Android focused window: " + " | ".join(focus_lines))
except Exception:
    pass

for fname in ("failed-flow-window.xml", "final-window.xml"):
    fpath = os.path.join(artifacts_dir, fname)
    if not os.path.isfile(fpath):
        continue
    try:
        tree = ET.parse(fpath)
        items = []
        for elem in tree.iter("node"):
            txt = (elem.attrib.get("text") or "").strip()
            desc = (elem.attrib.get("content-desc") or "").strip()
            cls = (elem.attrib.get("class") or "").split(".")[-1]
            rid = (elem.attrib.get("resource-id") or "").split("/")[-1]
            b = elem.attrib.get("bounds") or ""
            if txt or desc:
                items.append(f"{cls}({rid}){b}:text={txt!r},desc={desc!r}")
        print(f"::warning::Android {fname} nodes ({len(items)}, tail): " + " ; ".join(items[-20:])[:950])
    except Exception as e:
        print(f"::warning::Failed parsing {fname}: {e}")

for hname in ("failed-flow-maestro-hierarchy.json", "initial-maestro-hierarchy.json"):
    hpath = os.path.join(artifacts_dir, hname)
    if not os.path.isfile(hpath):
        continue
    raw = open(hpath, "r", encoding="utf-8", errors="replace").read().strip()
    try:
        data = json.loads(raw)
        texts = []
        def walk(n):
            attrs = n.get("attributes") or {}
            t = (attrs.get("text") or "").strip()
            a = (attrs.get("accessibilityText") or "").strip()
            if t or a:
                texts.append(t if t == a or not a else (a if not t else f"{t}|{a}"))
            for c in n.get("children") or []:
                walk(c)
        walk(data)
        print(f"::warning::Android {hname} texts ({len(texts)}): " + " ; ".join(texts[:50])[:950])
    except Exception:
        print(f"::warning::Android {hname} ({len(raw)}B): " + re.sub(r"\s+", " ", raw)[:900])

lpath = os.path.join(artifacts_dir, "logcat.txt")
if os.path.isfile(lpath):
    media_hits = []
    media_pat = re.compile(r"OkHttp|DownloadFileMethod|SaveDataURLMethod|BridgeAPIRequestUtils|media\.downloadFile|media\.saveDataURL|AppNetworkDepend|18923", re.I)
    for line in open(lpath, "r", encoding="utf-8", errors="replace"):
        if media_pat.search(line):
            media_hits.append(line.strip())
    if media_hits:
        print(f"::warning::Android media/network logcat ({len(media_hits)} hits, last 15): " + " || ".join(media_hits[-15:])[:950])
    hits = []
    pat = re.compile(r"Lynx|Sparkling|Hybrid|UnsatisfiedLink|dlopen|Template|lynx\.bundle|sparkling\.playground|AndroidRuntime|ERROR|Exception", re.I)
    for line in open(lpath, "r", encoding="utf-8", errors="replace"):
        if pat.search(line):
            hits.append(line.strip())
    if hits:
        print(f"::warning::Android logcat highlights ({len(hits)} hits, last 12): " + " || ".join(hits[-12:])[:950])
PY
    if [[ -f "$ARTIFACTS_DIR/maestro-stdout.txt" ]]; then
      python3 - "$ARTIFACTS_DIR/maestro-stdout.txt" "$ARTIFACTS_DIR/report.xml" "${GITHUB_STEP_SUMMARY:-}" <<'PY' || true
import os, re, sys, xml.etree.ElementTree as ET
stdout_path, report_path, summary_path = sys.argv[1], sys.argv[2], sys.argv[3]
lines = open(stdout_path, "r", encoding="utf-8", errors="replace").read().splitlines()
tail = re.sub(r"\s+", " ", " ".join(lines[-30:])).strip()
print(f"::error::Android Maestro output tail: {tail[:900]}")
if summary_path:
    with open(summary_path, "a", encoding="utf-8") as sf:
        sf.write("\n### Android E2E Diagnostics\n\n```\n" + "\n".join(lines[-40:]) + "\n```\n")
        if os.path.isfile(report_path):
            sf.write("\n#### JUnit Report\n")
            try:
                for tc in ET.parse(report_path).iter("testcase"):
                    fl = tc.find("failure")
                    status = "FAIL" if fl is not None else "PASS"
                    msg = f" — {(fl.text or fl.attrib.get('message') or '').strip()}" if fl is not None else ""
                    sf.write(f"- [{status}] `{tc.attrib.get('name')}`{msg}\n")
            except Exception as e:
                sf.write(f"- Failed to parse report.xml: {e}\n")
PY
    fi
    echo "::error::Android Playground E2E failed (exit $test_status). Artifacts: $ARTIFACTS_DIR"
    exit "$test_status"
  fi

  if [[ -n "${GITHUB_STEP_SUMMARY:-}" && -f "$ARTIFACTS_DIR/report.xml" ]]; then
    python3 - "$ARTIFACTS_DIR/report.xml" "$ARTIFACTS_DIR" "$GITHUB_STEP_SUMMARY" <<'PY' || true
import glob, os, sys, xml.etree.ElementTree as ET
report_path, artifacts_dir, summary_path = sys.argv[1], sys.argv[2], sys.argv[3]
shots = sorted(glob.glob(os.path.join(artifacts_dir, "screenshots", "*.png")))
recs = sorted(glob.glob(os.path.join(artifacts_dir, "recordings", "*.mp4")))
shot_desc = ", ".join(f"{os.path.basename(p)} ({os.path.getsize(p)//1024}KB)" for p in shots) or "none"
rec_desc = ", ".join(f"{os.path.basename(p)} ({os.path.getsize(p)/(1024*1024):.1f}MB)" for p in recs) or "none"
print(f"::notice::[e2e:android] Visual artifacts — screenshots({len(shots)}): {shot_desc} | recordings({len(recs)}): {rec_desc}")
with open(summary_path, "a", encoding="utf-8") as sf:
    sf.write("\n### Android E2E Results (Passed)\n")
    for tc in ET.parse(report_path).iter("testcase"):
        sf.write(f"- [PASS] `{tc.attrib.get('name')}` ({tc.attrib.get('time', '?')}s)\n")
    sf.write("\n#### Visual Artifacts (`e2e-playground-android`)\n")
    if shots:
        sf.write(f"- Per-flow screenshots ({len(shots)}): " + ", ".join(f"`screenshots/{os.path.basename(p)}` ({os.path.getsize(p)//1024} KB)" for p in shots) + "\n")
    if recs:
        sf.write(f"- Screen recordings ({len(recs)}): " + ", ".join(f"`recordings/{os.path.basename(p)}` ({os.path.getsize(p)/(1024*1024):.1f} MB)" for p in recs) + "\n")
    sf.write("- Download the `e2e-playground-android` artifact at the bottom of this workflow run to inspect all screenshots, recordings, and logs.\n")
PY
  fi

  echo "==> [e2e:android] Android Playground E2E passed!"
}

case "$MODE" in
  build) build_android ;;
  test) test_android ;;
  all)
    build_android
    test_android
    ;;
esac
