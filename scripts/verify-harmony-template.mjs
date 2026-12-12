// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { values } = parseArgs({ options: { runtime: { type: 'string' } } });
if (!values.runtime) throw new Error('Pass --runtime <built.har> to verify an unpublished runtime package.');
const artifact = path.resolve(values.runtime);
fs.accessSync(artifact);
const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error('Run this check with pnpm verify:harmony-template --runtime <built.har>.');
const { createSparklingApp } = require('../packages/create-sparkling-app/dist/create-app.js');
const outputRoot = path.join(root, '.e2e-artifacts');
fs.mkdirSync(outputRoot, { recursive: true });
const fixture = fs.mkdtempSync(path.join(outputRoot, 'harmony-template-'));
const template = path.join(root, 'template/sparkling-app-template');
for (const [name, platforms] of [['default-app', undefined], ['harmony-app', 'android,ios,harmony']]) {
  await createSparklingApp({
    args: { name }, cwd: fixture,
    flags: { template, platforms, yes: true, git: false, install: false, pm: 'pnpm' },
  });
}
const defaultApp = path.join(fixture, 'default-app');
assert.ok(!fs.existsSync(path.join(defaultApp, 'harmony')));
const defaultScripts = JSON.parse(fs.readFileSync(path.join(defaultApp, 'package.json'), 'utf8')).scripts;
assert.ok(!defaultScripts['build:harmony'] && !defaultScripts['run:harmony']);
const app = path.join(fixture, 'harmony-app');
assert.ok(!fs.existsSync(path.join(app, 'harmony/sparkling')));
const entryFile = path.join(app, 'harmony/entry/oh-package.json5');
const entry = JSON.parse(fs.readFileSync(entryFile, 'utf8'));
const version = JSON.parse(fs.readFileSync(path.join(root, 'packages/sparkling-sdk/harmony/runtime/oh-package.json5'), 'utf8')).version;
assert.equal(entry.dependencies['@sparkling/runtime'], version);
// Only this disposable consumer uses a local archive until its version is published.
fs.copyFileSync(artifact, path.join(app, 'harmony/runtime.har'));
entry.dependencies['@sparkling/runtime'] = 'file:../runtime.har';
fs.writeFileSync(entryFile, JSON.stringify(entry, null, 2) + '\n');
execFileSync(process.execPath, [pnpm, 'install', '--ignore-workspace', '--store-dir', path.join(outputRoot, 'pnpm-store')], { cwd: app, stdio: 'inherit' });
execFileSync(process.execPath, [path.join(app, 'harmony/build.mjs')], { cwd: app, stdio: 'inherit' });
const hap = path.join(app, 'harmony/entry/build/default/outputs/default/entry-default-unsigned.hap');
assert.ok(fs.statSync(hap).size > 0);
console.log(`Verified default scaffolding and standalone HAR consumption. HAP: ${hap}`);
