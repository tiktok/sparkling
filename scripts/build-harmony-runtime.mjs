// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { validateSdkApi } from '../template/sparkling-app-template/harmony/sdk.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const project = path.join(root, 'packages/sparkling-sdk/harmony');
const { values } = parseArgs({ options: { 'out-dir': { type: 'string' } } });
const sdk = process.env.DEVECO_SDK_HOME;
if (!sdk) throw new Error('Set DEVECO_SDK_HOME to the sdk directory in DevEco Studio.');
const sdkInfo = JSON.parse(fs.readFileSync(path.join(sdk, 'default/sdk-pkg.json'), 'utf8'));
validateSdkApi(sdkInfo.data.apiVersion);
execFileSync(process.execPath, [path.join(root, 'scripts/sync-harmony-version.mjs'), '--check'], { stdio: 'inherit' });
const tools = path.resolve(sdk, '..', 'tools');
const node = path.join(tools, 'node', process.platform === 'win32' ? 'node.exe' : 'bin/node');
const ohpm = path.join(tools, 'ohpm/bin/pm-cli.js');
const hvigor = path.join(tools, 'hvigor/bin/hvigorw.js');
const options = { cwd: project, stdio: 'inherit', env: { ...process.env,
  PATH: [path.dirname(node), path.dirname(ohpm), process.env.PATH].join(path.delimiter) } };
execFileSync(node, [ohpm, 'install', '--all'], options);
execFileSync(node, [hvigor, '--mode', 'module', '-p', 'module=sparkling@default', 'assembleHar', '--no-daemon'], options);
const version = JSON.parse(fs.readFileSync(path.join(project, 'runtime/oh-package.json5'), 'utf8')).version;
const artifact = path.join(project, 'runtime/build/default/outputs/default/sparkling.har');
const output = path.resolve(values['out-dir'] ?? path.join(root, '.e2e-artifacts/harmony'));
fs.mkdirSync(output, { recursive: true });
const target = path.join(output, `sparkling-runtime-${version}.har`);
fs.copyFileSync(artifact, target);
console.log(`HarmonyOS runtime: ${target}`);
