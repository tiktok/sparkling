// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyAssets } from '../commands/copy-assets';

describe('copy-assets destinations', () => {
  let cwd: string;
  const bundle = 'main.lynx.bundle';
  const contents = Buffer.from([0, 1, 255]);

  beforeEach(() => {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sparkling-copy-'));
    fs.mkdirSync(path.join(cwd, 'dist'));
    fs.writeFileSync(path.join(cwd, 'dist', bundle), contents);
  });

  afterEach(() => fs.rmSync(cwd, { recursive: true, force: true }));

  function runCopy(...args: string[]) {
    // Exercise Commander against the current sources, even when dist is stale.
    execFileSync(process.execPath, [
      '-r', require.resolve('ts-node/register/transpile-only'),
      path.resolve(__dirname, '../index.ts'), 'copy-assets', ...args,
    ], { cwd, env: { ...process.env, TS_NODE_PROJECT: path.resolve(__dirname, '../../tsconfig.json') } });
  }

  it('creates both explicitly requested staging destinations without existing hosts', () => {
    runCopy('--android-dest', 'android/staging', '--ios-dest', 'ios/staging');
    for (const host of ['android', 'ios']) {
      expect(fs.readFileSync(path.join(cwd, host, 'staging', bundle))).toEqual(contents);
    }
  });

  it.each([
    ['android', 'android/app/src/main/assets', 'ios'],
    ['ios', 'ios/LynxResources/Assets', 'android'],
  ])('honors an explicit %s path equal to the default without creating the other host', (host, dest, other) => {
    runCopy(`--${host}-dest`, dest);
    expect(fs.readFileSync(path.join(cwd, dest, bundle))).toEqual(contents);
    expect(fs.existsSync(path.join(cwd, other))).toBe(false);
  });

  it('does not treat paths from a dual-platform build config as CLI overrides', async () => {
    fs.mkdirSync(path.join(cwd, 'ios'));
    await copyAssets({ cwd, androidDest: 'android/app/src/main/assets', iosDest: 'ios/LynxResources' });
    expect(fs.existsSync(path.join(cwd, 'android'))).toBe(false);
    expect(fs.readFileSync(path.join(cwd, 'ios/LynxResources', bundle))).toEqual(contents);
  });
});
