// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({ options: {
  version: { type: 'string' },
  check: { type: 'boolean' },
  'dry-run': { type: 'boolean' },
} });
const version = values.version ?? JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) throw new Error('Invalid HarmonyOS runtime version');
const manifests = [
  ['packages/sparkling-sdk/harmony/runtime/oh-package.json5', 'version'],
  ['template/sparkling-app-template/harmony/entry/oh-package.json5', 'dependency'],
];
for (const [relative, field] of manifests) {
  const file = path.join(root, relative);
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  const previous = field === 'version' ? manifest.version : manifest.dependencies['@sparkling/runtime'];
  if (previous === version) continue;
  if (values.check) throw new Error(`${relative}: expected ${version}, found ${previous}`);
  console.log(`${relative}: ${previous} -> ${version}`);
  if (values['dry-run']) continue;
  if (field === 'version') manifest.version = version;
  else manifest.dependencies['@sparkling/runtime'] = version;
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');
}
