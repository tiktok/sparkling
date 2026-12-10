#!/usr/bin/env bash
# Builds the @SPKGlobalMethod compiler plugin from source for CocoaPods consumers.
# Run by the podspec prepare_command and by the Playground Podfile pre_install hook.
set -euo pipefail

package_dir="$(cd "$(dirname "$0")/.." && pwd)"
# Macro targets are not products, so build the target that depends on the plugin.
swift build --package-path "$package_dir" --configuration release --target SparklingMethodMacros
bin_dir="$(swift build --package-path "$package_dir" --configuration release --show-bin-path)"

# The native build system names the host executable "<target>-tool"; swift-build does not.
plugin=""
for candidate in "$bin_dir/SparklingMethodMacroPlugin-tool" "$bin_dir/SparklingMethodMacroPlugin"; do
  if [ -f "$candidate" ] && [ -x "$candidate" ]; then
    plugin="$candidate"
    break
  fi
done
if [ -z "$plugin" ]; then
  echo "error: SparklingMethodMacroPlugin was not found in $bin_dir" >&2
  exit 1
fi

mkdir -p "$package_dir/Release"
cp "$plugin" "$package_dir/Release/SparklingMethodMacroPlugin"
