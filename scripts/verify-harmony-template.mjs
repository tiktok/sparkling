// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({ options: { runtime: { type: 'string' } } });
const outputRoot = path.join(root, '.e2e-artifacts');
fs.mkdirSync(outputRoot, { recursive: true });
const fixture = fs.mkdtempSync(path.join(outputRoot, 'harmony-template-'));
const current = path.join(root, 'packages/create-sparkling-app/bin/index.js');
const previous = path.join(fixture, 'node_modules/create-sparkling-app/bin/index.js');
const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');

function npm(args) {
  const options = { cwd: fixture, encoding: 'utf8' };
  if (process.platform === 'win32') {
    const cli = path.resolve(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
    return execFileSync(process.execPath, [cli, ...args], options);
  }
  return execFileSync('npm', args, options);
}

function pack(source) {
  const [pkg] = JSON.parse(npm(['pack', path.join(root, source), '--ignore-scripts', '--json']));
  return pkg;
}

function scaffold(label, bin, packages, platforms) {
  const cwd = path.join(fixture, label);
  // Seed the normal npm resolver with the actual tarballs. No extension is
  // available for default projects, so accidental resolution fails the test.
  for (const pkg of packages) {
    const dest = path.join(cwd, '.temp-templates/node_modules', pkg.name);
    fs.mkdirSync(dest, { recursive: true });
    execFileSync('tar', ['-xf', path.join(fixture, pkg.filename), '--strip-components=1', '-C', dest]);
  }
  const args = [bin, 'sample-app', '--yes', '--no-install', '--no-git', '--pm', 'pnpm'];
  if (platforms) args.push('--platforms', platforms);
  execFileSync(process.execPath, args, { cwd, env: { ...process.env, SPK_TEMPLATE_SKIP_INSTALL: '1' } });
  return path.join(cwd, 'sample-app');
}

fs.writeFileSync(path.join(fixture, 'package.json'), '{"private":true}');
npm(['install', '--no-save', '--ignore-scripts', '--no-audit', '--no-fund', 'create-sparkling-app@2.1.0-rc.36']);
const base = pack('template/sparkling-app-template');
assert.ok(!base.files.some(file => file.path.startsWith('harmony/')));
const oldApp = scaffold('previous', previous, [base]);
const defaultApp = scaffold('current', current, [base]);
const files = dir => fs.readdirSync(dir, { recursive: true }).sort();
assert.deepEqual(files(defaultApp), files(oldApp));
for (const file of files(oldApp)) {
  if (fs.statSync(path.join(oldApp, file)).isFile()) {
    assert.ok(fs.readFileSync(path.join(oldApp, file)).equals(fs.readFileSync(path.join(defaultApp, file))), file);
  }
}
for (const file of ['package.json', 'README.md', '.gitignore', 'tsconfig.json', 'src/pages/second/App.tsx']) {
  assert.doesNotMatch(read(defaultApp, file), /harmony/i);
}
assert.match(read(defaultApp, 'src/pages/second/App.tsx'), /close\(\)/);
assert.ok(!fs.existsSync(path.join(defaultApp, 'harmony')));
for (const platform of ['android', 'ios']) assert.ok(fs.existsSync(path.join(defaultApp, platform)));
console.log('Previous and current --yes projects are byte-identical.');

const extension = pack('extensions/harmony');
const app = scaffold('selected', current, [base, extension], 'android,ios,harmony');
const extensionCache = extension.name.replace('/', '_') + '@' + extension.version;
assert.ok(fs.existsSync(path.join(fixture, 'selected/.temp-templates', extensionCache)), 'Scaffolder extension pin must match the packed version');
for (const file of ['README.md', '.gitignore', 'tsconfig.json', 'src/pages/second/App.tsx']) {
  assert.match(read(app, file), /harmony/i);
}
const scripts = JSON.parse(read(app, 'package.json')).scripts;
assert.equal(scripts['build:harmony'], 'node harmony/build.mjs');
assert.equal(scripts['run:harmony'], 'node harmony/build.mjs --run');
assert.equal(JSON.parse(read(app, 'harmony/AppScope/app.json5')).app.bundleName, 'com.sample.app');
assert.ok(!fs.existsSync(path.join(app, 'harmony/sparkling')));
const entryFile = path.join(app, 'harmony/entry/oh-package.json5');
const entry = JSON.parse(fs.readFileSync(entryFile, 'utf8'));
assert.match(entry.dependencies['@sparkling/runtime'], /^\d+\.\d+\.\d+(-[\w.-]+)?$/);
console.log('Verified opt-in extension and exact OHPM dependency.');

if (!values.runtime) process.exit(0);
const artifact = path.resolve(values.runtime);
const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error('Run with pnpm verify:harmony-template --runtime <built.har>.');
// Only this disposable consumer uses a local archive until its version is published.
fs.copyFileSync(artifact, path.join(app, 'harmony/runtime.har'));
entry.dependencies['@sparkling/runtime'] = 'file:../runtime.har';
fs.writeFileSync(entryFile, JSON.stringify(entry, null, 2) + '\n');
execFileSync(process.execPath, [pnpm, 'install', '--ignore-workspace', '--store-dir', path.join(outputRoot, 'pnpm-store')], { cwd: app, stdio: 'inherit' });
execFileSync(process.execPath, [path.join(app, 'harmony/build.mjs')], { cwd: app, stdio: 'inherit' });
const hap = path.join(app, 'harmony/entry/build/default/outputs/default/entry-default-unsigned.hap');
assert.ok(fs.statSync(hap).size > 0);
const { summary } = JSON.parse(read(path.dirname(hap), 'pack.info'));
assert.equal(summary.app.bundleName, 'com.sample.app');
assert.equal(Number(summary.modules[0].apiVersion.compatible), 22);
assert.equal(Number(summary.modules[0].apiVersion.target), 26);
console.log(`Verified default scaffolding and standalone HAR consumption. HAP: ${hap}`);
