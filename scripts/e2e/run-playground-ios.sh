#!/usr/bin/env bash
# Copyright (c) 2026 TikTok Pte. Ltd.
# Licensed under the Apache License Version 2.0 that can be found in the
# LICENSE file in the root directory of this source tree.

set -Eeuo pipefail

CURRENT_STAGE="init"
LAST_ERR_LINE="0"
ERROR_EMITTED="0"
CLEANUP_MARKER_FILE=""
CLEANUP_FIXTURE_PID=""
CLEANUP_RECORDER_PID=""
CLEANUP_PBX_BACKUP=""
CLEANUP_PBX_ORIG=""

on_err() {
  LAST_ERR_LINE="${BASH_LINENO[0]:-$LINENO}"
}

on_exit() {
  local rc=$?
  set +e
  if [[ -n "$CLEANUP_RECORDER_PID" ]]; then
    kill -INT "$CLEANUP_RECORDER_PID" 2>/dev/null || true
    sleep 1
    kill -TERM "$CLEANUP_RECORDER_PID" 2>/dev/null || true
  fi
  if [[ -n "$CLEANUP_PBX_BACKUP" && -f "$CLEANUP_PBX_BACKUP" && -n "$CLEANUP_PBX_ORIG" ]]; then
    cp "$CLEANUP_PBX_BACKUP" "$CLEANUP_PBX_ORIG" 2>/dev/null || true
    rm -f "$CLEANUP_PBX_BACKUP" 2>/dev/null || true
  fi
  if [[ -n "$CLEANUP_MARKER_FILE" ]]; then
    rm -f "$CLEANUP_MARKER_FILE" 2>/dev/null || true
  fi
  if [[ -n "$CLEANUP_FIXTURE_PID" ]]; then
    kill "$CLEANUP_FIXTURE_PID" 2>/dev/null || true
  fi
  if [[ "$rc" -ne 0 && "$ERROR_EMITTED" != "1" ]]; then
    local log_tail=""
    if [[ -n "${ARTIFACTS_DIR:-}" && -d "${ARTIFACTS_DIR:-}" ]]; then
      log_tail="$(python3 - "$ARTIFACTS_DIR" <<'PY' 2>/dev/null || true
import glob, os, re, sys
d = sys.argv[1]
files = sorted(
    glob.glob(os.path.join(d, "*.log")) + glob.glob(os.path.join(d, "*.txt")),
    key=lambda p: os.path.getmtime(p),
    reverse=True,
)
parts = []
for p in files[:3]:
    try:
        lines = open(p, "r", encoding="utf-8", errors="replace").read().splitlines()
        tail = " | ".join(l.strip() for l in lines[-12:] if l.strip())
        tail = re.sub(r"[^\x20-\x7e]+", " ", tail)
        tail = re.sub(r"\s+", " ", tail).strip()
        parts.append(f"{os.path.basename(p)}({len(lines)}L): {tail[:260]}")
    except Exception:
        pass
print(" ; ".join(parts)[:850])
PY
)"
    fi
    echo "::error::[e2e:ios] Exited with code $rc at stage '$CURRENT_STAGE' (line $LAST_ERR_LINE). Logs: $log_tail"
  fi
}

trap on_err ERR
trap on_exit EXIT

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PLAYGROUND_DIR="$ROOT_DIR/packages/playground"
IOS_DIR="$PLAYGROUND_DIR/ios"
DERIVED_DATA="${IOS_DERIVED_DATA:-$IOS_DIR/build}"
SCHEME="${SPARKLING_IOS_SCHEME:-SparklingGoInHouse}"
APP_PATH="$DERIVED_DATA/Build/Products/Debug-iphonesimulator/${SCHEME}.app"
APP_ID="com.sparkling.playground"
FLOW_DIR="${E2E_FLOW_DIR:-$ROOT_DIR/e2e/flows/playground}"
ARTIFACTS_DIR="${E2E_ARTIFACTS_DIR:-$ROOT_DIR/.e2e-artifacts/playground-ios}"
MAESTRO_BIN="${MAESTRO_BIN:-${HOME}/.maestro/bin/maestro}"
BUNDLE_GEMFILE="${BUNDLE_GEMFILE:-$IOS_DIR/Gemfile}"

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
export MAESTRO_DRIVER_STARTUP_TIMEOUT="${MAESTRO_DRIVER_STARTUP_TIMEOUT:-180000}"
export COCOAPODS_DISABLE_STATS=1

mkdir -p "$ARTIFACTS_DIR"

run_step() {
  local label="$1"
  local timeout_sec="$2"
  shift 2
  CURRENT_STAGE="step:$label"
  local log_file="$ARTIFACTS_DIR/${label}.log"
  echo "==> [e2e:ios] Step: $label (timeout=${timeout_sec}s)"
  local status=0
  python3 - "$timeout_sec" "$log_file" "$@" <<'PY' || status=$?
import os
import signal
import subprocess
import sys

timeout_sec = int(sys.argv[1])
log_path = sys.argv[2]
cmd = sys.argv[3:]

with open(log_path, "wb") as lf:
    proc = subprocess.Popen(
        cmd,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
    import threading

    def pump():
        assert proc.stdout is not None
        for chunk in iter(lambda: proc.stdout.read(4096), b""):
            lf.write(chunk)
            lf.flush()
            sys.stdout.buffer.write(chunk)
            sys.stdout.buffer.flush()

    t = threading.Thread(target=pump, daemon=True)
    t.start()
    try:
        rc = proc.wait(timeout=timeout_sec)
        t.join(timeout=5)
        sys.exit(rc)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except OSError:
            pass
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except OSError:
                pass
        t.join(timeout=5)
        msg = f"\n[e2e:ios] Step timed out after {timeout_sec}s\n".encode()
        lf.write(msg)
        lf.flush()
        sys.stdout.buffer.write(msg)
        sys.stdout.buffer.flush()
        sys.exit(124)
PY
  if [[ "$status" -ne 0 ]]; then
    local err_summary=""
    local tail_summary=""
    err_summary="$(python3 - "$log_file" <<'PY' 2>/dev/null || true
import re, sys
lines = open(sys.argv[1], "r", encoding="utf-8", errors="replace").read().splitlines()
err_pat = re.compile(r"(?:\berror:|fatal error:|BUILD FAILED|Bad CPU type|Undefined symbols|Command .* failed|No such file|Permission denied|sandbox is not in sync)", re.I)
hits = [l.strip() for l in lines if err_pat.search(l)]
selected = hits[-15:] if hits else [l.strip() for l in lines[-25:]]
out = re.sub(r"[^\x20-\x7e]+", " ", " | ".join(selected))
print(re.sub(r"\s+", " ", out).strip()[:900])
PY
)"
    tail_summary="$(python3 - "$log_file" <<'PY' 2>/dev/null || true
import re, sys
lines = [l.strip() for l in open(sys.argv[1], "r", encoding="utf-8", errors="replace").read().splitlines() if l.strip()]
out = re.sub(r"[^\x20-\x7e]+", " ", " | ".join(lines[-20:]))
print(re.sub(r"\s+", " ", out).strip()[:900])
PY
)"
    ERROR_EMITTED="1"
    echo "::warning::[e2e:ios] Step '$label' log tail: $tail_summary"
    echo "::error::[e2e:ios] Step '$label' failed (exit $status): $err_summary"
    exit "$status"
  fi
}

ensure_sparkling_macro_host_arch() {
  local macro_dir="$ROOT_DIR/packages/sparkling-sdk/ios/SparklingMacro"
  local macro_bin="$macro_dir/Release/SparklingMacro"
  local host_arch
  host_arch="$(uname -m)"

  if [[ ! -f "$macro_bin" ]]; then
    return 0
  fi

  if lipo -archs "$macro_bin" 2>/dev/null | tr ' ' '\n' | grep -qx "$host_arch"; then
    echo "==> [e2e:ios] SparklingMacro binary already supports $host_arch"
    return 0
  fi

  local cached_bin="$DERIVED_DATA/SparklingMacro-${host_arch}"
  if [[ -x "$cached_bin" ]] && lipo -archs "$cached_bin" 2>/dev/null | tr ' ' '\n' | grep -qx "$host_arch"; then
    cp "$cached_bin" "$macro_bin"
    chmod +x "$macro_bin"
    echo "==> [e2e:ios] Restored cached $host_arch SparklingMacro binary from $cached_bin"
    return 0
  fi

  echo "==> [e2e:ios] Rebuilding SparklingMacro compiler plugin for host arch ($host_arch)..."
  (
    cd "$macro_dir"
    run_step "build-sparkling-macro" 900 swift build -c release
  )
  local bin_dir
  bin_dir="$(cd "$macro_dir" && swift build -c release --show-bin-path 2>/dev/null || echo "$macro_dir/.build/release")"
  local built_bin=""
  for cand in \
    "$bin_dir/SparklingMacrosImpl-tool" \
    "$bin_dir/SparklingMacrosImpl" \
    "$macro_dir/.build/release/SparklingMacrosImpl-tool" \
    "$macro_dir/.build/release/SparklingMacrosImpl"
  do
    if [[ -f "$cand" ]] && file "$cand" 2>/dev/null | grep -q "Mach-O.*executable"; then
      built_bin="$cand"
      break
    fi
  done
  if [[ -z "$built_bin" ]]; then
    while IFS= read -r cand; do
      if [[ -f "$cand" ]] && file "$cand" 2>/dev/null | grep -q "Mach-O.*executable"; then
        built_bin="$cand"
        break
      fi
    done < <(find "$macro_dir/.build" -path '*/release/*' -type f -name 'SparklingMacro*' 2>/dev/null || true)
  fi
  if [[ -z "$built_bin" || ! -f "$built_bin" ]]; then
    local listing
    listing="$(ls -la "$bin_dir" 2>&1 | tr -s '[:space:]' ' ' | cut -c1-600 || true)"
    echo "::error::Failed to locate built SparklingMacrosImpl executable for $host_arch in $bin_dir: $listing"
    exit 1
  fi
  mkdir -p "$DERIVED_DATA"
  cp "$built_bin" "$cached_bin"
  chmod +x "$cached_bin"
  cp "$built_bin" "$macro_bin"
  chmod +x "$macro_bin"
  echo "==> [e2e:ios] Built and installed $host_arch SparklingMacro binary from $built_bin ($(lipo -archs "$macro_bin"))"
}

pick_simulator_info() {
  python3 - "${SPARKLING_IOS_SIMULATOR:-}" <<'PY'
import json
import re
import subprocess
import sys

preferred = sys.argv[1].strip() if len(sys.argv) > 1 else ""

sdk_ver = (0, 0)
try:
    sdk_raw = subprocess.check_output(
        ["xcrun", "--sdk", "iphonesimulator", "--show-sdk-version"],
        text=True,
    ).strip()
    m = re.match(r"(\d+)(?:\.(\d+))?", sdk_raw)
    if m:
        sdk_ver = (int(m.group(1)), int(m.group(2) or 0))
except Exception:
    pass

raw = subprocess.check_output(
    ["xcrun", "simctl", "list", "devices", "available", "--json"],
    text=True,
)
data = json.loads(raw)

def runtime_version(runtime_key):
    m = re.search(r"iOS-(\d+)(?:-(\d+))?", runtime_key)
    if not m:
        return (0, 0)
    return (int(m.group(1)), int(m.group(2) or 0))

candidates = []
for runtime, devices in data.get("devices", {}).items():
    if "ios" not in runtime.lower():
        continue
    ver = runtime_version(runtime)
    for dev in devices:
        if not dev.get("isAvailable"):
            continue
        name = dev.get("name", "")
        udid = dev.get("udid", "")
        state = (dev.get("state") or "").lower()
        if preferred and (preferred == udid or preferred == name):
            print(f"{udid}|{name}|{ver[0]}.{ver[1]}")
            sys.exit(0)
        if "iphone" in name.lower():
            candidates.append((state == "booted", ver, name, udid))

if not candidates:
    sys.stderr.write("No available iPhone simulator found.\n")
    sys.exit(1)

preferred_order = [
    "iPhone 16 Pro",
    "iPhone 16",
    "iPhone 17 Pro",
    "iPhone 17",
    "iPhone 15 Pro",
    "iPhone 15",
    "iPhone 14 Pro",
    "iPhone 14",
]

def rank(item):
    is_booted, ver, name, _ = item
    pref_idx = len(preferred_order)
    for idx, label in enumerate(preferred_order):
        if label in name:
            pref_idx = idx
            break
    exact_sdk = 1 if (sdk_ver[0] > 0 and ver == sdk_ver) else 0
    same_major = 1 if (sdk_ver[0] > 0 and ver[0] == sdk_ver[0]) else 0
    compatible = 1 if (sdk_ver[0] == 0 or ver <= sdk_ver) else 0
    return (
        1 if is_booted else 0,
        exact_sdk,
        same_major,
        compatible,
        ver[0],
        ver[1],
        -pref_idx,
        name,
    )

candidates.sort(key=rank, reverse=True)
_, ver, name, udid = candidates[0]
print(f"{udid}|{name}|{ver[0]}.{ver[1]}")
PY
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

build_ios() {
  local sim_udid="$1"
  cd "$ROOT_DIR"
  run_step "build-cli" 300 pnpm --filter sparkling-app-cli build
  run_step "build-playground" 300 pnpm --filter sparkling-playground build

  cd "$PLAYGROUND_DIR"
  run_step "autolink-ios" 120 pnpm exec sparkling-app-cli autolink --platform ios
  run_step "bundle-copy-ios" 300 pnpm exec sparkling-app-cli build --copy

  if [[ ! -f "$IOS_DIR/LynxResources/main.lynx.bundle" ]]; then
    ERROR_EMITTED="1"
    echo "::error::Missing bundled Lynx asset at $IOS_DIR/LynxResources/main.lynx.bundle"
    exit 1
  fi

  CURRENT_STAGE="pod-check"
  cd "$IOS_DIR"
  # Fingerprint everything that requires a fresh `pod install`: the Podfile, every
  # podspec, and the list of tracked files in the local development pods (adding or
  # removing a source file changes the generated Pods project). Podfile.lock is not
  # committed and is restored from cache, so it cannot be trusted on its own.
  local podfile_sha
  podfile_sha="$(
    cd "$ROOT_DIR"
    {
      shasum -a 256 "$IOS_DIR/Podfile" | awk '{print $1}'
      git ls-files -s -- '*.podspec' | awk '{print $2, $4}'
      git ls-files -- \
        'packages/sparkling-sdk/ios' \
        'packages/sparkling-method/ios' \
        'packages/sparkling-debug-tool/ios' \
        'packages/methods/*/ios'
    } | shasum -a 256 | awk '{print $1}'
  )"
  local cached_podfile_sha=""
  if [[ -f "$IOS_DIR/Pods/.e2e-podfile-sha" ]]; then
    cached_podfile_sha="$(cat "$IOS_DIR/Pods/.e2e-podfile-sha" 2>/dev/null || true)"
  fi

  if [[ "${SPARKLING_FORCE_POD_INSTALL:-0}" != "1" \
    && -d "$IOS_DIR/Pods/Target Support Files/Pods-${SCHEME}" \
    && -f "$IOS_DIR/Podfile.lock" \
    && -f "$IOS_DIR/Pods/Manifest.lock" \
    && -f "$IOS_DIR/generated/lynx-library/LynxGeneratedLibraryRegistry.h" \
    && "$cached_podfile_sha" == "$podfile_sha" ]] \
    && cmp -s "$IOS_DIR/Podfile.lock" "$IOS_DIR/Pods/Manifest.lock"; then
    echo "==> [e2e:ios] Reusing cached CocoaPods installation (Podfile, lockfile & generated lynx-library intact)"
    # Reusing Pods skips the Podfile hook that builds this plugin outside the cache.
    run_step "build-sparkling-method-macro" 600 bash "$ROOT_DIR/packages/sparkling-method/ios/Scripts/build_cocoapods_macro.sh"
  else
    CURRENT_STAGE="pod-install"
    if [[ -f "$BUNDLE_GEMFILE" ]] && command -v bundle >/dev/null 2>&1; then
      BUNDLE_GEMFILE="$BUNDLE_GEMFILE" bundle check || run_step "bundle-install" 300 env BUNDLE_GEMFILE="$BUNDLE_GEMFILE" bundle install
      run_step "pod-install" 600 env BUNDLE_GEMFILE="$BUNDLE_GEMFILE" bundle exec pod install
    else
      run_step "pod-install" 600 pod install
    fi
    printf '%s\n' "$podfile_sha" > "$IOS_DIR/Pods/.e2e-podfile-sha"
  fi

  # Reconcile project.pbxproj [CP] filelist references against Pods/Target Support Files
  # so cached static-linkage Pods (where CocoaPods omits *-frameworks-*.xcfilelist and
  # *-frameworks.sh) build cleanly against a fresh git checkout of project.pbxproj.
  CURRENT_STAGE="sync-pbxproj"
  local pbx_path="$IOS_DIR/SparklingGo.xcodeproj/project.pbxproj"
  local pbx_bak
  pbx_bak="$(mktemp)"
  cp "$pbx_path" "$pbx_bak"
  CLEANUP_PBX_BACKUP="$pbx_bak"
  CLEANUP_PBX_ORIG="$pbx_path"
  python3 - "$pbx_path" "$IOS_DIR/Pods" "$SCHEME" <<'PY'
import os, re, sys

pbx_path, pods_root, scheme = sys.argv[1], sys.argv[2], sys.argv[3]
content = open(pbx_path, "r", encoding="utf-8").read()
removed = []

xc_pat = re.compile(r'^[ \t]*"\$\{PODS_ROOT\}/([^"]+\.xcfilelist)",\n', re.M)
def drop_missing_xc(m):
    rel = m.group(1).replace("${CONFIGURATION}", "Debug")
    full = os.path.join(pods_root, rel)
    if not os.path.isfile(full) or os.path.getsize(full) == 0:
        removed.append(rel)
        return ""
    return m.group(0)

updated = xc_pat.sub(drop_missing_xc, content)

fw_rel = f"Target Support Files/Pods-{scheme}/Pods-{scheme}-frameworks.sh"
fw_full = os.path.join(pods_root, fw_rel)
if not os.path.isfile(fw_full):
    needle = f'shellScript = "\\"${{PODS_ROOT}}/{fw_rel}\\"\\n";'
    if needle in updated:
        updated = updated.replace(needle, 'shellScript = "exit 0\\n";')
        removed.append(fw_rel)

if updated != content:
    with open(pbx_path, "w", encoding="utf-8") as f:
        f.write(updated)
    print(f"==> [e2e:ios] Reconciled {len(removed)} absent Pods phase ref(s) in project.pbxproj: {', '.join(removed)}")
else:
    print("==> [e2e:ios] All Pods filelist references in project.pbxproj exist on disk")
PY

  CURRENT_STAGE="ensure-sparkling-macro"
  ensure_sparkling_macro_host_arch

  local xcodebuild_timeout="${XCODEBUILD_TIMEOUT_SECONDS:-3300}"
  run_step "xcodebuild" "$xcodebuild_timeout" xcodebuild \
    -workspace "$IOS_DIR/SparklingGo.xcworkspace" \
    -scheme "$SCHEME" \
    -configuration Debug \
    -sdk iphonesimulator \
    -derivedDataPath "$DERIVED_DATA" \
    -destination "id=$sim_udid" \
    COMPILER_INDEX_STORE_ENABLE=NO \
    DEBUG_INFORMATION_FORMAT=dwarf \
    CODE_SIGN_IDENTITY= \
    CODE_SIGNING_ALLOWED=NO \
    CODE_SIGNING_REQUIRED=NO \
    CODE_SIGN_ENTITLEMENTS= \
    build

  CURRENT_STAGE="verify-app-bundle"
  rm -rf "$DERIVED_DATA/Logs" "$DERIVED_DATA/Index.noindex" || true

  if [[ ! -d "$APP_PATH" ]]; then
    ERROR_EMITTED="1"
    echo "::error::Built .app not found at $APP_PATH"
    exit 1
  fi
  echo "==> [e2e:ios] Built app: $APP_PATH"
}

test_ios() {
  local sim_udid="$1"
  CURRENT_STAGE="test-init"
  mkdir -p "$ARTIFACTS_DIR"
  local maestro_cmd
  maestro_cmd="$(resolve_maestro)"

  if [[ ! -d "$APP_PATH" ]]; then
    ERROR_EMITTED="1"
    echo "::error::Built .app not found at $APP_PATH. Run with --build-only first."
    exit 1
  fi

  echo "==> [e2e:ios] Using simulator UDID: $sim_udid"
  echo "==> [e2e:ios] Using Maestro: $("$maestro_cmd" --version 2>/dev/null || echo "$maestro_cmd")"

  CURRENT_STAGE="fixture-server"
  local marker_file
  marker_file="$(mktemp)"
  CLEANUP_MARKER_FILE="$marker_file"
  local fixture_port="${E2E_FIXTURE_PORT:-18923}"
  python3 -u "$ROOT_DIR/scripts/e2e/fixture-server.py" 127.0.0.1 "$fixture_port" \
    > "$ARTIFACTS_DIR/fixture-server.log" 2>&1 &
  local fixture_pid=$!
  CLEANUP_FIXTURE_PID="$fixture_pid"
  sleep 1
  local download_test_url="${DOWNLOAD_TEST_URL:-http://127.0.0.1:${fixture_port}/sample.png}"
  echo "==> [e2e:ios] Local fixture server running (PID=$fixture_pid, url=$download_test_url)"

  CURRENT_STAGE="simctl-boot"
  echo "==> [e2e:ios] Booting simulator $sim_udid"
  if ! xcrun simctl list devices booted | grep -q "$sim_udid"; then
    run_step "simctl-boot" 240 xcrun simctl boot "$sim_udid"
  fi
  run_step "simctl-bootstatus" 360 xcrun simctl bootstatus "$sim_udid"
  # Give SpringBoard / installd a moment to settle on headless macOS runners
  sleep 5

  echo "==> [e2e:ios] Installing $APP_PATH ($(du -sh "$APP_PATH" 2>/dev/null | awk '{print $1}' || echo '?'))"
  run_step "simctl-install" 480 xcrun simctl install "$sim_udid" "$APP_PATH"

  echo "==> [e2e:ios] Smoke-launching $APP_ID"
  xcrun simctl terminate "$sim_udid" "$APP_ID" 2>/dev/null || true
  run_step "simctl-launch" 180 xcrun simctl launch "$sim_udid" "$APP_ID"
  sleep 8

  xcrun simctl io "$sim_udid" screenshot "$ARTIFACTS_DIR/initial-launch.png" || true

  local rec_pid=""
  local rec_path="$ARTIFACTS_DIR/recordings/e2e-recording.mp4"
  if [[ "${E2E_RECORD_VIDEO:-1}" == "1" ]]; then
    mkdir -p "$ARTIFACTS_DIR/recordings"
    xcrun simctl io "$sim_udid" recordVideo --codec=h264 --force "$rec_path" \
      > "$ARTIFACTS_DIR/simctl-record.log" 2>&1 &
    rec_pid=$!
    CLEANUP_RECORDER_PID="$rec_pid"
    echo "==> [e2e:ios] Started simulator screen recording (PID=$rec_pid -> $rec_path)"
  fi

  CURRENT_STAGE="maestro-test"
  echo "==> [e2e:ios] Running Maestro flows from $FLOW_DIR"
  local test_status=0
  python3 - 1500 "$ARTIFACTS_DIR/maestro-stdout.txt" \
    "$maestro_cmd" --no-ansi --platform ios --device "$sim_udid" test \
    -e "APP_ID=$APP_ID" \
    -e "DOWNLOAD_TEST_URL=$download_test_url" \
    --format junit \
    --output "$ARTIFACTS_DIR/report.xml" \
    --test-output-dir "$ARTIFACTS_DIR/maestro-output" \
    --debug-output "$ARTIFACTS_DIR/maestro-debug" \
    "$FLOW_DIR" <<'PY' || test_status=$?
import os
import signal
import subprocess
import sys
import threading

timeout_sec = int(sys.argv[1])
log_path = sys.argv[2]
cmd = sys.argv[3:]

with open(log_path, "wb") as lf:
    proc = subprocess.Popen(
        cmd,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )

    def pump():
        assert proc.stdout is not None
        for chunk in iter(lambda: proc.stdout.read(4096), b""):
            lf.write(chunk)
            lf.flush()
            sys.stdout.buffer.write(chunk)
            sys.stdout.buffer.flush()

    t = threading.Thread(target=pump, daemon=True)
    t.start()
    try:
        rc = proc.wait(timeout=timeout_sec)
        t.join(timeout=5)
        sys.exit(rc)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except OSError:
            pass
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except OSError:
                pass
        t.join(timeout=5)
        msg = f"\n[e2e:ios] Maestro timed out after {timeout_sec}s\n".encode()
        lf.write(msg)
        lf.flush()
        sys.stdout.buffer.write(msg)
        sys.stdout.buffer.flush()
        sys.exit(124)
PY

  if [[ -n "$rec_pid" ]]; then
    kill -INT "$rec_pid" 2>/dev/null || true
    for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
      kill -0 "$rec_pid" 2>/dev/null || break
      sleep 0.5
    done
    kill -TERM "$rec_pid" 2>/dev/null || true
    wait "$rec_pid" 2>/dev/null || true
    CLEANUP_RECORDER_PID=""
    if [[ -f "$rec_path" && ! -s "$rec_path" ]]; then
      rm -f "$rec_path" 2>/dev/null || true
    fi
    echo "==> [e2e:ios] Recordings captured: $(ls -lh "$ARTIFACTS_DIR/recordings" 2>/dev/null | tr '\n' '; ' || true)"
  fi

  echo "==> [e2e:ios] Collecting post-test artifacts into $ARTIFACTS_DIR"
  xcrun simctl io "$sim_udid" screenshot "$ARTIFACTS_DIR/final-screen.png" || true
  xcrun simctl spawn "$sim_udid" log show --last 10m --style compact \
    --predicate 'process == "SparklingGoInHouse" OR process == "SparklingGo"' \
    > "$ARTIFACTS_DIR/ios-app-log.txt" 2>&1 || true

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
print(f"==> [e2e:ios] Collected {len(collected)} Maestro screenshot(s) into {shots_dir}: {', '.join(sorted(collected))}")
PY

  local crash_dir="$HOME/Library/Logs/DiagnosticReports"
  if [[ -d "$crash_dir" ]]; then
    local crashes
    crashes="$(find "$crash_dir" -maxdepth 2 -newer "$marker_file" \( -name 'SparklingGo*.ips' -o -name 'SparklingGo*.crash' \) 2>/dev/null || true)"
    if [[ -n "$crashes" ]]; then
      echo "::error::Detected iOS crash report(s) during E2E run:"
      echo "$crashes"
      mkdir -p "$ARTIFACTS_DIR/crash-reports"
      while IFS= read -r report; do
        [[ -n "$report" ]] && cp "$report" "$ARTIFACTS_DIR/crash-reports/" || true
      done <<< "$crashes"
      if [[ "$test_status" -eq 0 ]]; then
        test_status=1
      fi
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
      echo "==> [e2e:ios] Re-running first failed flow ($first_failed_flow) to capture exact failure screen state"
      python3 - 240 "$ARTIFACTS_DIR/failed-flow-stdout.txt" \
        "$maestro_cmd" --no-ansi --platform ios --device "$sim_udid" test \
        -e "APP_ID=$APP_ID" \
        -e "DOWNLOAD_TEST_URL=$download_test_url" \
        "$first_failed_flow" <<'PY' || true
import os, signal, subprocess, sys
timeout_sec, out_path, cmd = int(sys.argv[1]), sys.argv[2], sys.argv[3:]
with open(out_path, "wb") as f:
    p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=f, stderr=subprocess.STDOUT, start_new_session=True)
    try:
        p.wait(timeout=timeout_sec)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except OSError:
            pass
PY
      xcrun simctl io "$sim_udid" screenshot "$ARTIFACTS_DIR/failed-flow-screen.png" || true
    fi

    python3 - 120 "$ARTIFACTS_DIR/final-maestro-hierarchy.json" \
      "$maestro_cmd" --no-ansi --platform ios --device "$sim_udid" hierarchy <<'PY' || true
import os, signal, subprocess, sys
timeout_sec, out_path, cmd = int(sys.argv[1]), sys.argv[2], sys.argv[3:]
with open(out_path, "wb") as f:
    p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=f, stderr=subprocess.STDOUT, start_new_session=True)
    try:
        p.wait(timeout=timeout_sec)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except OSError:
            pass
PY

    python3 - "$ARTIFACTS_DIR" "${GITHUB_STEP_SUMMARY:-}" <<'PY' || true
import json
import os
import re
import sys
import xml.etree.ElementTree as ET

artifacts_dir = sys.argv[1]
summary_path = sys.argv[2] if len(sys.argv) > 2 else ""
notes = []

def emit_warn(msg):
    clean = re.sub(r"\s+", " ", re.sub(r"[^\x20-\x7e]+", " ", msg)).strip()
    print(f"::warning::{clean[:950]}")
    notes.append(f"- {clean[:950]}")

fpath = os.path.join(artifacts_dir, "fixture-server.log")
if os.path.isfile(fpath):
    flog = re.sub(r"\s+", " ", open(fpath, "r", encoding="utf-8", errors="replace").read()).strip()
    if flog:
        emit_warn(f"iOS fixture-server.log: {flog[:900]}")

rpath = os.path.join(artifacts_dir, "report.xml")
if os.path.isfile(rpath):
    try:
        rtree = ET.parse(rpath)
        fails = []
        for tc in rtree.iter("testcase"):
            for fl in tc.findall("failure"):
                fails.append(f"{tc.attrib.get('name')}: {(fl.text or fl.attrib.get('message') or '').strip()}")
        if fails:
            emit_warn("iOS JUnit failures: " + " || ".join(fails)[:950])
    except Exception:
        pass

hpath = os.path.join(artifacts_dir, "final-maestro-hierarchy.json")
if os.path.isfile(hpath):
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
        emit_warn(f"iOS maestro hierarchy texts ({len(texts)}): " + " ; ".join(texts[:50])[:900])
    except Exception:
        emit_warn(f"iOS final-maestro-hierarchy ({len(raw)}B): " + re.sub(r"\s+", " ", raw)[:900])

ffpath = os.path.join(artifacts_dir, "failed-flow-stdout.txt")
if os.path.isfile(ffpath):
    fflines = [l.strip() for l in open(ffpath, "r", encoding="utf-8", errors="replace").read().splitlines() if l.strip()]
    if fflines:
        emit_warn("iOS failed-flow rerun tail: " + " | ".join(fflines[-15:])[:900])

lpath = os.path.join(artifacts_dir, "ios-app-log.txt")
if os.path.isfile(lpath):
    hits = []
    pat = re.compile(r"Lynx|Sparkling|Hybrid|Template|lynx\.bundle|error|exception|fail", re.I)
    for line in open(lpath, "r", encoding="utf-8", errors="replace"):
        if pat.search(line):
            hits.append(line.strip())
    if hits:
        emit_warn(f"iOS app log highlights ({len(hits)} hits, last 12): " + " || ".join(hits[-12:])[:950])

if summary_path and notes:
    with open(summary_path, "a", encoding="utf-8") as sf:
        sf.write("\n### iOS Failure Notes\n" + "\n".join(notes) + "\n")
PY
    if [[ -f "$ARTIFACTS_DIR/maestro-stdout.txt" ]]; then
      python3 - "$ARTIFACTS_DIR/maestro-stdout.txt" "$ARTIFACTS_DIR/report.xml" "${GITHUB_STEP_SUMMARY:-}" <<'PY' || true
import os, re, sys, xml.etree.ElementTree as ET
stdout_path, report_path, summary_path = sys.argv[1], sys.argv[2], sys.argv[3]
lines = open(stdout_path, "r", encoding="utf-8", errors="replace").read().splitlines()
tail = re.sub(r"[^\x20-\x7e]+", " ", " ".join(lines[-30:]))
tail = re.sub(r"\s+", " ", tail).strip()
print(f"::error::iOS Maestro output tail: {tail[:900]}")
if summary_path:
    with open(summary_path, "a", encoding="utf-8") as sf:
        sf.write("\n### iOS E2E Diagnostics\n\n```\n" + "\n".join(lines[-40:]) + "\n```\n")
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
    ERROR_EMITTED="1"
    echo "::error::iOS Playground E2E failed (exit $test_status). Artifacts: $ARTIFACTS_DIR"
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
print(f"::notice::[e2e:ios] Visual artifacts — screenshots({len(shots)}): {shot_desc} | recordings({len(recs)}): {rec_desc}")
with open(summary_path, "a", encoding="utf-8") as sf:
    sf.write("\n### iOS E2E Results (Passed)\n")
    for tc in ET.parse(report_path).iter("testcase"):
        sf.write(f"- [PASS] `{tc.attrib.get('name')}` ({tc.attrib.get('time', '?')}s)\n")
    sf.write("\n#### Visual Artifacts (`e2e-playground-ios`)\n")
    if shots:
        sf.write(f"- Per-flow screenshots ({len(shots)}): " + ", ".join(f"`screenshots/{os.path.basename(p)}` ({os.path.getsize(p)//1024} KB)" for p in shots) + "\n")
    if recs:
        sf.write(f"- Screen recordings ({len(recs)}): " + ", ".join(f"`recordings/{os.path.basename(p)}` ({os.path.getsize(p)/(1024*1024):.1f} MB)" for p in recs) + "\n")
    sf.write("- Download the `e2e-playground-ios` artifact at the bottom of this workflow run to inspect all screenshots, recordings, and logs.\n")
PY
  fi

  echo "==> [e2e:ios] iOS Playground E2E passed!"
}

CURRENT_STAGE="pick-simulator"
SIM_INFO="$(pick_simulator_info)"
IFS='|' read -r SIM_UDID SIM_NAME SIM_RUNTIME <<< "$SIM_INFO"
echo "==> [e2e:ios] Selected simulator: $SIM_NAME (iOS $SIM_RUNTIME) [$SIM_UDID]"

case "$MODE" in
  build) build_ios "$SIM_UDID" ;;
  test) test_ios "$SIM_UDID" ;;
  all)
    build_ios "$SIM_UDID"
    test_ios "$SIM_UDID"
    ;;
esac
