// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.

import fs from 'node:fs';
import path from 'node:path';

export function validateSdkApi(value) {
  const api = Number(value);
  if (!Number.isInteger(api) || api < 26) throw new Error('This project requires a HarmonyOS SDK with API 26 or later (minimum device API: 22).');
  return api;
}

export function resolveSdkTools(sdk = process.env.DEVECO_SDK_HOME) {
  if (!sdk) throw new Error('Set DEVECO_SDK_HOME to the sdk directory of DevEco Studio or Command Line Tools.');
  const info = JSON.parse(fs.readFileSync(path.join(sdk, 'default/sdk-pkg.json'), 'utf8'));
  validateSdkApi(info.data.apiVersion);
  // Studio groups the tools together. Standalone Command Line Tools ship
  // hvigor and ohpm alongside sdk, with Node under tool/node.
  const home = path.resolve(sdk, '..');
  const studio = fs.existsSync(path.join(home, 'tools/ohpm/bin/pm-cli.js'));
  const tools = studio ? path.join(home, 'tools') : home;
  return {
    sdk,
    node: path.join(tools, studio ? 'node' : 'tool/node', process.platform === 'win32' ? 'node.exe' : 'bin/node'),
    ohpm: path.join(tools, 'ohpm/bin/pm-cli.js'),
    hvigor: path.join(tools, 'hvigor/bin/hvigorw.js'),
  };
}
