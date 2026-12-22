// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { resolveSdkTools } from './template/harmony/sdk.mjs';

// Only extension publishers need OHPM. Offline packing and workspace
// releases must remain independent of HarmonyOS registry availability.
const entry = new URL('./template/harmony/entry/oh-package.json5', import.meta.url);
const version = JSON.parse(fs.readFileSync(entry, 'utf8')).dependencies['@sparkling/runtime'];
if (!/^\d+\.\d+\.\d+(-[\w.-]+)?$/.test(version)) throw new Error('Pin an exact @sparkling/runtime version.');
const { node, ohpm } = resolveSdkTools();
execFileSync(node, [ohpm, 'info', `@sparkling/runtime@${version}`, 'dist'], { stdio: 'inherit' });
