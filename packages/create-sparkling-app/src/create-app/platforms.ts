// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.

export const PLATFORMS = ['android', 'ios', 'harmony'] as const;
export type Platform = typeof PLATFORMS[number];
export const DEFAULT_PLATFORMS: readonly Platform[] = ['android', 'ios'];

export function parsePlatforms(value: string): Platform[] {
  const requested = value.split(',').map(platform => platform.trim().toLowerCase());
  if (requested.some(platform => !PLATFORMS.includes(platform as Platform))) {
    throw new Error('Choose at least one platform from: android, ios, harmony.');
  }
  return PLATFORMS.filter(platform => requested.includes(platform));
}

export function removeUnselectedPlatformScripts(
  scripts: Record<string, string> | undefined,
  platforms: readonly Platform[],
): void {
  for (const platform of PLATFORMS) {
    if (!platforms.includes(platform) && scripts) {
      delete scripts[`build:${platform}`];
      delete scripts[`run:${platform}`];
    }
  }
}
