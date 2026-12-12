// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function fixture(t) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sparkling-harmony-version-'));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const runtime = path.join(work, 'packages/sparkling-sdk/harmony/runtime/oh-package.json5');
  const entry = path.join(work, 'template/sparkling-app-template/harmony/entry/oh-package.json5');
  for (const file of [runtime, entry]) fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(path.join(work, 'package.json'), JSON.stringify({ version: '2.1.0-rc.12' }));
  fs.writeFileSync(runtime, JSON.stringify({ name: '@sparkling/runtime', version: '1.0.0' }));
  fs.writeFileSync(entry, JSON.stringify({ dependencies: { '@sparkling/runtime': '1.0.0', other: '3.0.0' } }));
  const script = path.join(work, 'scripts/sync-harmony-version.mjs');
  fs.mkdirSync(path.dirname(script));
  fs.copyFileSync(path.join(root, 'scripts/sync-harmony-version.mjs'), script);
  return { runtime, entry, run: (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' }) };
}

test('version checks reject a mismatched template without modifying it', t => {
  const f = fixture(t);
  const result = f.run('--check');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /expected 2\.1\.0-rc\.12, found 1\.0\.0/);
  assert.equal(JSON.parse(fs.readFileSync(f.entry)).dependencies['@sparkling/runtime'], '1.0.0');
});

test('aligning versions updates the runtime and consumer, preserving other dependencies', t => {
  const f = fixture(t);
  assert.equal(f.run().status, 0);
  assert.equal(f.run('--check').status, 0);
  assert.equal(JSON.parse(fs.readFileSync(f.runtime)).version, '2.1.0-rc.12');
  assert.deepEqual(JSON.parse(fs.readFileSync(f.entry)).dependencies, { '@sparkling/runtime': '2.1.0-rc.12', other: '3.0.0' });
});

test('release previews and invalid versions leave manifests untouched', t => {
  const f = fixture(t);
  assert.equal(f.run('--version', '3.0.0', '--dry-run').status, 0);
  assert.notEqual(f.run('--version', 'invalid').status, 0);
  assert.equal(JSON.parse(fs.readFileSync(f.runtime)).version, '1.0.0');
  assert.equal(JSON.parse(fs.readFileSync(f.entry)).dependencies['@sparkling/runtime'], '1.0.0');
});
