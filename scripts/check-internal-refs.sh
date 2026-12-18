#!/usr/bin/env bash
# Copyright (c) 2026 TikTok Pte. Ltd.
# Licensed under the Apache License Version 2.0 that can be found in the
# LICENSE file in the root directory of this source tree.
#
# Fail if any tracked text file mentions internal company names or hosts
# (code, comments, configs, lockfiles, docs). Code synced from the internal
# monorepo is checked on export, but PRs opened directly on GitHub are not,
# so CI runs this on every PR and push.
#
# Usage: scripts/check-internal-refs.sh
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

# Case-insensitive ERE. Built from pieces so this file does not match itself.
co="byte""dance"
PATTERN="${co}|byted\.(org|net)|byteintl"

if matches="$(git grep -nIiE "$PATTERN" -- . ':(exclude)scripts/check-internal-refs.sh')"; then
  echo "error: internal references found (pattern: /$PATTERN/i):" >&2
  echo "$matches" >&2
  while IFS= read -r line; do
    file="${line%%:*}"
    rest="${line#*:}"
    lineno="${rest%%:*}"
    echo "::error file=${file},line=${lineno}::Internal reference found; remove it before merging."
  done <<<"$matches"
  exit 1
fi

echo "No internal references found."
