// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyAssets } from '../commands/copy-assets';

let cwd: string;

beforeEach(() => {
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sparkling-copy-'));
});

afterEach(() => fs.rmSync(cwd, { recursive: true, force: true }));

function runCli(...args: string[]) {
  // Exercise Commander against the current sources, even when dist is stale.
  execFileSync(process.execPath, [
    '-r', require.resolve('ts-node/register/transpile-only'),
    path.resolve(__dirname, '../index.ts'), ...args,
  ], {
    cwd,
    env: {
      ...process.env,
      TS_NODE_PROJECT: path.resolve(__dirname, '../../tsconfig.json'),
      // The app config loader in the temporary project requires ts-node.
      NODE_PATH: path.resolve(__dirname, '../../node_modules'),
    },
  });
}

describe('build --copy destinations', () => {
  const defaults = { androidAssets: 'android/app/src/main/assets', iosAssets: 'ios/LynxResources' };

  function build(paths: typeof defaults) {
    fs.writeFileSync(path.join(cwd, 'main.js'), 'console.log("build fixture");');
    fs.writeFileSync(path.join(cwd, 'app.config.ts'), `
      export default {
        lynxConfig: {
          source: { entry: { main: './main.js' } },
          output: { filename: { js: '[name].js' }, distPath: { js: '' } },
        },
        paths: ${JSON.stringify(paths)},
      };
    `);
    runCli('build', '--copy');
    const output = fs.readFileSync(path.join(cwd, 'dist/main.js'));
    expect(output.length).toBeGreaterThan(0);
    return output;
  }

  it('creates both configured staging destinations without existing hosts', () => {
    const paths = { androidAssets: 'android/staging', iosAssets: 'ios/staging' };
    const output = build(paths);
    for (const dest of Object.values(paths)) {
      expect(fs.readFileSync(path.join(cwd, dest, 'main.js'))).toEqual(output);
    }
  });

  it.each([
    ['android', defaults.androidAssets, 'ios'],
    ['ios', defaults.iosAssets, 'android'],
  ])('copies template defaults only to the existing %s host', (host, dest, other) => {
    fs.mkdirSync(path.join(cwd, host));
    const output = build(defaults);
    expect(fs.readFileSync(path.join(cwd, dest, 'main.js'))).toEqual(output);
    expect(fs.existsSync(path.join(cwd, other))).toBe(false);
  });

  const itOnWindows = process.platform === 'win32' ? it : it.skip;
  itOnWindows.each([
    {
      host: 'android', other: 'ios', dest: defaults.androidAssets,
      paths: { ...defaults, iosAssets: 'ios/lynxresources' },
    },
    {
      host: 'ios', other: 'android', dest: defaults.iosAssets,
      paths: { ...defaults, androidAssets: 'android/app/src/main/Assets' },
    },
  ])('skips the missing $other default path regardless of case on Windows', ({ host, other, dest, paths }) => {
    fs.mkdirSync(path.join(cwd, host));
    const output = build(paths);
    expect(fs.readFileSync(path.join(cwd, dest, 'main.js'))).toEqual(output);
    expect(fs.existsSync(path.join(cwd, other))).toBe(false);
  });
});

describe('copy-assets destinations', () => {
  const bundle = 'main.lynx.bundle';
  const contents = Buffer.from([0, 1, 255]);

  beforeEach(() => {
    fs.mkdirSync(path.join(cwd, 'dist'));
    fs.writeFileSync(path.join(cwd, 'dist', bundle), contents);
  });

  it('creates both explicitly requested staging destinations without existing hosts', () => {
    runCli('copy-assets', '--android-dest', 'android/staging', '--ios-dest', 'ios/staging');
    for (const host of ['android', 'ios']) {
      expect(fs.readFileSync(path.join(cwd, host, 'staging', bundle))).toEqual(contents);
    }
  });

  it.each([
    ['android', 'android/app/src/main/assets', 'ios'],
    ['ios', 'ios/LynxResources/Assets', 'android'],
  ])('honors an explicit %s path equal to the default without creating the other host', (host, dest, other) => {
    runCli('copy-assets', `--${host}-dest`, dest);
    expect(fs.readFileSync(path.join(cwd, dest, bundle))).toEqual(contents);
    expect(fs.existsSync(path.join(cwd, other))).toBe(false);
  });

  it.each([
    ['android/staging', './ios/LynxResources/', 'android/staging', 'ios'],
    ['./android/app/src/main/assets/', 'ios/staging', 'ios/staging', 'android'],
  ])('copies only the custom path in %s and %s', async (androidDest, iosDest, custom, other) => {
    await copyAssets({ cwd, androidDest, iosDest });
    expect(fs.readFileSync(path.join(cwd, custom, bundle))).toEqual(contents);
    expect(fs.existsSync(path.join(cwd, other))).toBe(false);
  });

  it('does not treat paths from a dual-platform build config as CLI overrides', async () => {
    fs.mkdirSync(path.join(cwd, 'ios'));
    await copyAssets({ cwd, androidDest: 'android/app/src/main/assets', iosDest: 'ios/LynxResources' });
    expect(fs.existsSync(path.join(cwd, 'android'))).toBe(false);
    expect(fs.readFileSync(path.join(cwd, 'ios/LynxResources', bundle))).toEqual(contents);
  });
});
