#!/usr/bin/env bash
set -euo pipefail

# SparklingMethod iOS unit tests live in its Swift package
# (packages/sparkling-method/ios/Package.swift). The method packages under
# packages/methods/*/ios are covered by the app-host run in coverage-ios.sh
# and may depend on the Sparkling SDK; SparklingMethod itself must not.

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PACKAGE_DIR="$ROOT_DIR/packages/sparkling-method/ios"
OUT_ROOT="$ROOT_DIR/coverage-reports/ios-methods"

guard_sparkling_method_independent() {
  local import_pattern='(^|[[:space:]])(@testable[[:space:]]+)?import[[:space:]]+Sparkling([[:space:]]|$)|@import[[:space:]]+Sparkling;'
  local podspec_dependency_pattern="dependency[[:space:]]+['\"]Sparkling(['\"]|/)|dependency[[:space:]]+['\"]Sparkling-DebugTool"

  if grep -rnE --include='*.swift' --include='*.h' --include='*.m' --include='*.mm' "$import_pattern" \
    "$PACKAGE_DIR" 2>/dev/null; then
    echo "[coverage:ios-methods] SparklingMethod sources/tests must not import Sparkling SDK directly."
    return 1
  fi

  if grep -nE "$podspec_dependency_pattern" "$PACKAGE_DIR"/*.podspec 2>/dev/null; then
    echo "[coverage:ios-methods] SparklingMethod podspec must not depend on Sparkling SDK."
    return 1
  fi
}

guard_sparkling_method_independent

rm -rf "$OUT_ROOT"
mkdir -p "$OUT_ROOT"

echo "[coverage:ios-methods] Running swift test in $PACKAGE_DIR"
swift test --package-path "$PACKAGE_DIR" --enable-code-coverage 2>&1 | tee "$OUT_ROOT/swift-test.log"

cp "$(swift test --package-path "$PACKAGE_DIR" --show-codecov-path)" "$OUT_ROOT/summary.json"
echo "[coverage:ios-methods] Reports generated at: $OUT_ROOT"
