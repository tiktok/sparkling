// Copyright (c) 2025 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import fs from 'fs-extra';
import path from 'node:path';
import { relativeTo } from '../utils/paths';
import { isVerboseEnabled, verboseLog } from '../utils/verbose';
import { ui } from '../utils/ui';

// The CLI default comes first. The starter also declares ios/LynxResources
// even when only the Android host was generated.
const defaultDestinations = {
  android: ['android/app/src/main/assets'],
  ios: ['ios/LynxResources/Assets', 'ios/LynxResources'],
};

export interface CopyAssetsOptions {
  source?: string;
  platform?: 'android' | 'ios';
  androidDest?: string;
  iosDest?: string;
  explicitDestinations?: Partial<Record<'android' | 'ios', boolean>>;
  cwd: string;
}

function copyDir(src: string, dest: string) {
  if (!fs.existsSync(src)) {
    console.warn(ui.warn(`Skip copy: missing source ${src}`));
    return;
  }
  fs.ensureDirSync(dest);
  fs.cpSync(src, dest, { recursive: true, force: true, dereference: true });
}

export async function copyAssets(options: CopyAssetsOptions): Promise<void> {
  const source = path.resolve(options.cwd, options.source ?? 'dist');
  const targets = {
    android: options.androidDest ?? defaultDestinations.android[0],
    ios: options.iosDest ?? defaultDestinations.ios[0],
  };
  if (isVerboseEnabled()) verboseLog(`Copy assets source: ${source}`);

  for (const platform of ['android', 'ios'] as const) {
    if (options.platform && platform !== options.platform) continue;
    const dest = path.resolve(options.cwd, targets[platform]);
    // Only implicit defaults need an existing host. Custom staging paths can create it.
    const isDefault = defaultDestinations[platform].some(
      dir => path.relative(path.resolve(options.cwd, dir), dest) === '',
    );
    if (!options.explicitDestinations?.[platform] && isDefault && !fs.existsSync(path.resolve(options.cwd, platform))) {
      continue;
    }
    console.log(ui.info(`Copying ${relativeTo(options.cwd, source)} -> ${relativeTo(options.cwd, dest)}`));
    copyDir(source, dest);
  }

  console.log(ui.success('Assets copied successfully.'));
}
