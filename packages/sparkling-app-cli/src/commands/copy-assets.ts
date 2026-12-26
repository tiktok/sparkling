// Copyright (c) 2025 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import fs from 'fs-extra';
import path from 'node:path';
import { relativeTo } from '../utils/paths';
import { isVerboseEnabled, verboseLog } from '../utils/verbose';
import { ui } from '../utils/ui';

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
    android: options.androidDest ?? 'android/app/src/main/assets',
    ios: options.iosDest ?? 'ios/LynxResources/Assets',
  };
  if (isVerboseEnabled()) verboseLog(`Copy assets source: ${source}`);

  for (const platform of ['android', 'ios'] as const) {
    if (options.platform && platform !== options.platform) continue;
    const dest = path.resolve(options.cwd, targets[platform]);
    // CLI overrides can create staging directories. A single-platform app's
    // config may still declare paths for both hosts.
    const host = path.resolve(options.cwd, platform);
    if (!options.explicitDestinations?.[platform] && dest.startsWith(host + path.sep) && !fs.existsSync(host)) continue;
    console.log(ui.info(`Copying ${relativeTo(options.cwd, source)} -> ${relativeTo(options.cwd, dest)}`));
    copyDir(source, dest);
  }

  console.log(ui.success('Assets copied successfully.'));
}
